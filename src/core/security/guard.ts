import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/db";
import { member, modPortalAccessLinks, tenants } from "@/db/schema";
import {
  getCachedTenantBlueprint,
  getTenantEnabledModulesDirect,
  resolveTenantIdByDomain,
  type TenantBlueprint,
} from "@/core/config/tenant-blueprint";
import type { ModuleKey, ModulePermission } from "@/core/config/modules";
import { checkRateLimit } from "./rate-limiter";
import { getTrustedClientIp } from "./client-ip";
import { getEnv } from "@/lib/env";

export type ObafRole =
  | "platform_admin"
  | "owner"
  | "admin"
  | "staff"
  | "accountant"
  | "dispatcher"
  | "portal_client"
  | "member";

const ROLE_PERMISSIONS: Record<string, Set<ModulePermission>> = {
  platform_admin: new Set(["read", "write", "finalize", "delete", "admin", "portal"]),
  owner: new Set(["read", "write", "finalize", "delete", "admin"]),
  admin: new Set(["read", "write", "finalize", "delete", "admin"]),
  accountant: new Set(["read", "write", "finalize"]),
  staff: new Set(["read", "write"]),
  dispatcher: new Set(["read", "write"]),
  member: new Set(["read", "write"]),
  portal_client: new Set(["portal", "read"]),
};

export function hasRolePermission(role: string, permission: ModulePermission): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

export type PortalAccessScope = {
  id: string;
  partyId: string;
  displayName: string;
  canViewBilling: boolean;
  canViewInventory: boolean;
  canViewUnits: boolean;
  canViewLogistics: boolean;
};

export async function getActivePortalLink(
  tenantId: string,
  userId: string,
): Promise<PortalAccessScope | null> {
  const [row] = await db
    .select({
      id: modPortalAccessLinks.id,
      partyId: modPortalAccessLinks.partyId,
      displayName: modPortalAccessLinks.displayName,
      canViewBilling: modPortalAccessLinks.canViewBilling,
      canViewInventory: modPortalAccessLinks.canViewInventory,
      canViewUnits: modPortalAccessLinks.canViewUnits,
      canViewLogistics: modPortalAccessLinks.canViewLogistics,
    })
    .from(modPortalAccessLinks)
    .where(
      and(
        eq(modPortalAccessLinks.tenantId, tenantId),
        eq(modPortalAccessLinks.userId, userId),
        eq(modPortalAccessLinks.active, true),
      ),
    )
    .limit(1);
  return row ?? null;
}

export type ActionContext = {
  userId: string;
  userEmail: string;
  userName: string;
  globalRole: string;
  tenantId: string;
  tenantRole: ObafRole;
  isPlatformAdmin: boolean;
  portalScope: PortalAccessScope | null;
  ipAddress: string | null;
  userAgent: string | null;
};

export class ObafGuardError extends Error {
  constructor(
    public readonly code: "UNAUTHORIZED" | "FORBIDDEN" | "MODULE_DISABLED" | "TENANT_MISSING" | "RATE_LIMITED",
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = "ObafGuardError";
  }
}

export async function getRequestSession() {
  const hdrs = await headers();
  const session = await auth.api.getSession({ headers: hdrs });
  return { session, headers: hdrs };
}

function getClientIp(hdrs: Headers): string | null {
  return getTrustedClientIp(hdrs);
}

export async function resolveActiveTenantId(
  session: Awaited<ReturnType<typeof auth.api.getSession>>,
  hdrs: Headers,
): Promise<string | null> {
  const env = getEnv();
  if (env.DEPLOYMENT_MODE === "single_tenant" && env.LOCKED_TENANT_ID) {
    return env.LOCKED_TENANT_ID;
  }

  // Only accept proxy-injected x-obaf-tenant-id in single_tenant mode (proxy.ts strips it otherwise)
  const host = (env.TRUST_PROXY_HEADERS ? hdrs.get("x-forwarded-host") : null) ?? hdrs.get("host") ?? "";
  const domainTenantId = await resolveTenantIdByDomain(host);
  if (domainTenantId) return domainTenantId;

  const activeOrgId = session?.session?.activeOrganizationId;
  if (activeOrgId) return activeOrgId;

  if (session?.user?.id) {
    const memberships = await db
      .select({ organizationId: member.organizationId })
      .from(member)
      .where(eq(member.userId, session.user.id))
      .limit(1);
    if (memberships[0]?.organizationId) return memberships[0].organizationId;
  }

  return null;
}

function isStrictPlatformAdmin(globalRole: string): boolean {
  // Strictly `platform_admin` — never alias general `admin` to cross-tenant superadmin!
  return globalRole === "platform_admin";
}

/**
 * Gate 4: Mandatory DAL guard at the top of EVERY Server Action and Route Handler.
 */
export async function requireActionContext(options?: {
  moduleKey?: ModuleKey;
  permission?: ModulePermission;
  rateLimitBucket?: string;
  rateLimitMax?: number;
  rateLimitWindowMs?: number;
  allowPortal?: boolean;
}): Promise<ActionContext> {
  const { session, headers: hdrs } = await getRequestSession();
  if (!session?.user) {
    throw new ObafGuardError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const ipAddress = getClientIp(hdrs);
  const userAgent = hdrs.get("user-agent") ?? null;

  const globalRole = String((session.user as { role?: string }).role ?? "user");
  const isPlatformAdmin = isStrictPlatformAdmin(globalRole);

  const tenantId = await resolveActiveTenantId(session, hdrs);
  if (!tenantId) {
    throw new ObafGuardError("TENANT_MISSING", "Access denied.", 403);
  }

  // Always verify live tenant status (never rely on cached blueprint for suspension)
  const [tenantRow] = await db
    .select({ id: tenants.id, status: tenants.status })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);

  if (!tenantRow || tenantRow.status !== "ACTIVE") {
    throw new ObafGuardError("FORBIDDEN", "Access denied.", 403);
  }

  let tenantRole: ObafRole = isPlatformAdmin ? "platform_admin" : "member";
  if (!isPlatformAdmin) {
    const [m] = await db
      .select({ role: member.role })
      .from(member)
      .where(and(eq(member.organizationId, tenantId), eq(member.userId, session.user.id)))
      .limit(1);
    if (!m) {
      throw new ObafGuardError("FORBIDDEN", "Access denied.", 403);
    }
    tenantRole = (m.role as ObafRole) ?? "member";
  }

  let portalScope: PortalAccessScope | null = null;
  if (tenantRole === "portal_client") {
    if (!options?.allowPortal && options?.moduleKey !== "client_portal") {
      throw new ObafGuardError(
        "FORBIDDEN",
        "Portal users can only access the client portal module.",
        403,
      );
    }
    portalScope = await getActivePortalLink(tenantId, session.user.id);
    if (!portalScope) {
      throw new ObafGuardError(
        "FORBIDDEN",
        "No active portal party link is assigned to this account.",
        403,
      );
    }
  }

  if (options?.permission && !hasRolePermission(tenantRole, options.permission)) {
    throw new ObafGuardError(
      "FORBIDDEN",
      `Role "${tenantRole}" lacks required permission "${options.permission}".`,
      403,
    );
  }

  if (options?.rateLimitBucket) {
    const rl = await checkRateLimit({
      bucketKey: `${tenantId}:${session.user.id}:${options.rateLimitBucket}`,
      limit: options.rateLimitMax ?? 60,
      windowMs: options.rateLimitWindowMs ?? 60_000,
    });
    if (!rl.allowed) {
      throw new ObafGuardError(
        "RATE_LIMITED",
        "Too many requests. Please wait before trying again.",
        429,
      );
    }
  }

  if (options?.moduleKey) {
    const enabled = await getTenantEnabledModulesDirect(tenantId);
    if (tenantRole === "portal_client" && !enabled.has("client_portal")) {
      throw new ObafGuardError(
        "MODULE_DISABLED",
        "Client portal module is not enabled for this tenant.",
        403,
      );
    }
    if (!enabled.has(options.moduleKey)) {
      throw new ObafGuardError(
        "MODULE_DISABLED",
        `Module "${options.moduleKey}" is not enabled for this tenant.`,
        403,
      );
    }
  }

  return {
    userId: session.user.id,
    userEmail: session.user.email,
    userName: session.user.name,
    globalRole,
    tenantId,
    tenantRole,
    isPlatformAdmin,
    portalScope,
    ipAddress,
    userAgent,
  };
}

export async function requirePlatformAdmin(): Promise<{
  userId: string;
  userEmail: string;
  userName: string;
  ipAddress: string | null;
  userAgent: string | null;
}> {
  const { session, headers: hdrs } = await getRequestSession();
  if (!session?.user) {
    redirect("/login");
  }
  const role = String((session.user as { role?: string }).role ?? "user");
  if (!isStrictPlatformAdmin(role)) {
    redirect("/dashboard");
  }
  return {
    userId: session.user.id,
    userEmail: session.user.email,
    userName: session.user.name,
    ipAddress: getClientIp(hdrs),
    userAgent: hdrs.get("user-agent") ?? null,
  };
}

export async function requirePlatformAdminAction(rateLimitBucket = "platform-admin") {
  const { session, headers: hdrs } = await getRequestSession();
  if (!session?.user) {
    throw new ObafGuardError("UNAUTHORIZED", "Authentication required.", 401);
  }
  const role = String((session.user as { role?: string }).role ?? "user");
  if (!isStrictPlatformAdmin(role)) {
    throw new ObafGuardError("FORBIDDEN", "Platform Admin privileges required.", 403);
  }
  const rl = await checkRateLimit({
    bucketKey: `pa:${session.user.id}:${rateLimitBucket}`,
    limit: 60,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    throw new ObafGuardError("RATE_LIMITED", "Too many admin requests.", 429);
  }
  return {
    userId: session.user.id,
    userEmail: session.user.email,
    userName: session.user.name,
    ipAddress: getClientIp(hdrs),
    userAgent: hdrs.get("user-agent") ?? null,
  };
}

/**
 * Gate 3: Module Layout Guard for App Router layouts & Server Component pages.
 * Enforces live tenant ACTIVE status, membership, portal_client restriction, and module enablement.
 */
export async function requireModule(
  moduleKey: ModuleKey,
  options?: { allowPortal?: boolean },
): Promise<{
  ctx: ActionContext;
  blueprint: TenantBlueprint;
}> {
  const { session, headers: hdrs } = await getRequestSession();
  if (!session?.user) {
    redirect("/login");
  }
  const globalRole = String((session.user as { role?: string }).role ?? "user");
  const isPlatformAdmin = isStrictPlatformAdmin(globalRole);

  const tenantId = await resolveActiveTenantId(session, hdrs);
  if (!tenantId) {
    if (isPlatformAdmin) redirect("/platform-admin");
    redirect("/login");
  }

  // Live DB check so suspension takes effect immediately (not delayed by blueprint cache)
  const [liveTenant] = await db
    .select({ status: tenants.status })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);
  if (!liveTenant || liveTenant.status !== "ACTIVE") {
    redirect("/login");
  }

  const blueprint = await getCachedTenantBlueprint(tenantId);
  if (!blueprint) redirect("/login");

  let tenantRole: ObafRole = isPlatformAdmin ? "platform_admin" : "member";
  if (!isPlatformAdmin) {
    const [m] = await db
      .select({ role: member.role })
      .from(member)
      .where(and(eq(member.organizationId, tenantId), eq(member.userId, session.user.id)))
      .limit(1);
    if (!m) redirect("/login");
    tenantRole = (m.role as ObafRole) ?? "member";
  }

  let portalScope: PortalAccessScope | null = null;
  if (tenantRole === "portal_client") {
    if (!options?.allowPortal && moduleKey !== "client_portal") {
      redirect("/portal");
    }
    portalScope = await getActivePortalLink(tenantId, session.user.id);
    if (!portalScope) {
      redirect("/module-disabled?module=client_portal");
    }
  }

  const enabled = await getTenantEnabledModulesDirect(tenantId);
  if (tenantRole === "portal_client" && !enabled.has("client_portal")) {
    redirect("/module-disabled?module=client_portal");
  }
  if (!enabled.has(moduleKey)) {
    redirect(`/module-disabled?module=${encodeURIComponent(moduleKey)}`);
  }

  return {
    ctx: {
      userId: session.user.id,
      userEmail: session.user.email,
      userName: session.user.name,
      globalRole,
      tenantId,
      tenantRole,
      isPlatformAdmin,
      portalScope,
      ipAddress: getClientIp(hdrs),
      userAgent: hdrs.get("user-agent") ?? null,
    },
    blueprint,
  };
}

export async function requireAuthenticatedTenant(): Promise<{
  ctx: ActionContext;
  blueprint: TenantBlueprint;
}> {
  const { session, headers: hdrs } = await getRequestSession();
  if (!session?.user) redirect("/login");

  const globalRole = String((session.user as { role?: string }).role ?? "user");
  const isPlatformAdmin = isStrictPlatformAdmin(globalRole);
  const tenantId = await resolveActiveTenantId(session, hdrs);
  if (!tenantId) {
    if (isPlatformAdmin) redirect("/platform-admin");
    redirect("/login");
  }

  const [liveTenant] = await db
    .select({ status: tenants.status })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);
  if (!liveTenant || liveTenant.status !== "ACTIVE") {
    redirect("/login");
  }

  const blueprint = await getCachedTenantBlueprint(tenantId);
  if (!blueprint) redirect("/login");

  let tenantRole: ObafRole = isPlatformAdmin ? "platform_admin" : "member";
  if (!isPlatformAdmin) {
    const [m] = await db
      .select({ role: member.role })
      .from(member)
      .where(and(eq(member.organizationId, tenantId), eq(member.userId, session.user.id)))
      .limit(1);
    if (!m) redirect("/login");
    tenantRole = (m.role as ObafRole) ?? "member";
  }

  let portalScope: PortalAccessScope | null = null;
  if (tenantRole === "portal_client") {
    portalScope = await getActivePortalLink(tenantId, session.user.id);
    if (!portalScope) {
      redirect("/module-disabled?module=client_portal");
    }
  }

  return {
    ctx: {
      userId: session.user.id,
      userEmail: session.user.email,
      userName: session.user.name,
      globalRole,
      tenantId,
      tenantRole,
      isPlatformAdmin,
      portalScope,
      ipAddress: getClientIp(hdrs),
      userAgent: hdrs.get("user-agent") ?? null,
    },
    blueprint,
  };
}
