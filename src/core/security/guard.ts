import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/db";
import { member, tenants } from "@/db/schema";
import {
  getCachedTenantBlueprint,
  getTenantEnabledModulesDirect,
  resolveTenantIdByDomain,
  type TenantBlueprint,
} from "@/core/config/tenant-blueprint";
import type { ModuleKey, ModulePermission } from "@/core/config/modules";
import { checkRateLimit } from "./rate-limiter";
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

export type ActionContext = {
  userId: string;
  userEmail: string;
  userName: string;
  globalRole: string;
  tenantId: string;
  tenantRole: ObafRole;
  isPlatformAdmin: boolean;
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

export async function resolveActiveTenantId(
  session: Awaited<ReturnType<typeof auth.api.getSession>>,
  hdrs: Headers,
): Promise<string | null> {
  const env = getEnv();
  if (env.DEPLOYMENT_MODE === "single_tenant" && env.LOCKED_TENANT_ID) {
    return env.LOCKED_TENANT_ID;
  }

  const proxyTenantId = hdrs.get("x-obaf-tenant-id");
  if (proxyTenantId) return proxyTenantId;

  const host = hdrs.get("x-forwarded-host") ?? hdrs.get("host") ?? "";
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

/**
 * Gate 4: Mandatory DAL guard at the top of EVERY Server Action and Route Handler.
 * Enforces: authentication, tenant membership, RBAC permission, active module enablement,
 * and DB/LRU sliding-window rate limiting.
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

  const ipAddress =
    hdrs.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    hdrs.get("x-real-ip") ??
    null;
  const userAgent = hdrs.get("user-agent") ?? null;

  const globalRole = String((session.user as { role?: string }).role ?? "user");
  const isPlatformAdmin = globalRole === "platform_admin" || globalRole === "admin";

  const tenantId = await resolveActiveTenantId(session, hdrs);
  if (!tenantId) {
    throw new ObafGuardError("TENANT_MISSING", "No active tenant workspace selected.", 403);
  }

  // Verify tenant exists & is ACTIVE
  const [tenantRow] = await db
    .select({ id: tenants.id, status: tenants.status })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);

  if (!tenantRow || tenantRow.status !== "ACTIVE") {
    throw new ObafGuardError("FORBIDDEN", "Tenant workspace is inactive or missing.", 403);
  }

  // Verify tenant membership unless platform admin
  let tenantRole: ObafRole = isPlatformAdmin ? "platform_admin" : "member";
  if (!isPlatformAdmin) {
    const [m] = await db
      .select({ role: member.role })
      .from(member)
      .where(and(eq(member.organizationId, tenantId), eq(member.userId, session.user.id)))
      .limit(1);
    if (!m) {
      throw new ObafGuardError(
        "FORBIDDEN",
        "Cross-tenant access denied: user does not belong to this tenant.",
        403,
      );
    }
    tenantRole = (m.role as ObafRole) ?? "member";
  }

  // Portal client restriction
  if (tenantRole === "portal_client" && !options?.allowPortal && options?.moduleKey !== "client_portal") {
    throw new ObafGuardError(
      "FORBIDDEN",
      "Portal users can only access the client portal module.",
      403,
    );
  }

  // RBAC permission check
  if (options?.permission) {
    const perms = ROLE_PERMISSIONS[tenantRole] ?? new Set<ModulePermission>();
    if (!perms.has(options.permission)) {
      throw new ObafGuardError(
        "FORBIDDEN",
        `Role "${tenantRole}" lacks required permission "${options.permission}".`,
        403,
      );
    }
  }

  // Rate limiting (sliding window, DB + LRU, zero Redis)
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

  // Live DB module check (uncached for immediate enforcement after toggle)
  if (options?.moduleKey) {
    const enabled = await getTenantEnabledModulesDirect(tenantId);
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
  if (role !== "platform_admin" && role !== "admin") {
    throw new ObafGuardError("FORBIDDEN", "Platform Admin privileges required.", 403);
  }
  return {
    userId: session.user.id,
    userEmail: session.user.email,
    userName: session.user.name,
    ipAddress: hdrs.get("x-forwarded-for")?.split(",")[0]?.trim() ?? hdrs.get("x-real-ip") ?? null,
    userAgent: hdrs.get("user-agent") ?? null,
  };
}

export async function requirePlatformAdminAction() {
  const { session, headers: hdrs } = await getRequestSession();
  if (!session?.user) {
    throw new ObafGuardError("UNAUTHORIZED", "Authentication required.", 401);
  }
  const role = String((session.user as { role?: string }).role ?? "user");
  if (role !== "platform_admin" && role !== "admin") {
    throw new ObafGuardError("FORBIDDEN", "Platform Admin privileges required.", 403);
  }
  return {
    userId: session.user.id,
    userEmail: session.user.email,
    userName: session.user.name,
    ipAddress: hdrs.get("x-forwarded-for")?.split(",")[0]?.trim() ?? hdrs.get("x-real-ip") ?? null,
    userAgent: hdrs.get("user-agent") ?? null,
  };
}

/**
 * Gate 3: Module Layout Guard for Next.js App Router layouts & Server Component pages.
 * Redirects unauthenticated users to /login and blocks disabled modules cleanly.
 */
export async function requireModule(moduleKey: ModuleKey): Promise<{
  ctx: ActionContext;
  blueprint: TenantBlueprint;
}> {
  const { session, headers: hdrs } = await getRequestSession();
  if (!session?.user) {
    redirect("/login");
  }
  const tenantId = await resolveActiveTenantId(session, hdrs);
  if (!tenantId) {
    const role = String((session.user as { role?: string }).role ?? "user");
    if (role === "platform_admin" || role === "admin") {
      redirect("/platform-admin");
    }
    redirect("/login");
  }

  const blueprint = await getCachedTenantBlueprint(tenantId);
  if (!blueprint || blueprint.status !== "ACTIVE") {
    redirect("/login");
  }

  const globalRole = String((session.user as { role?: string }).role ?? "user");
  const isPlatformAdmin = globalRole === "platform_admin" || globalRole === "admin";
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

  const enabled = await getTenantEnabledModulesDirect(tenantId);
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
      ipAddress: hdrs.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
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
  const tenantId = await resolveActiveTenantId(session, hdrs);
  if (!tenantId) {
    const role = String((session.user as { role?: string }).role ?? "user");
    if (role === "platform_admin" || role === "admin") redirect("/platform-admin");
    redirect("/login");
  }
  const blueprint = await getCachedTenantBlueprint(tenantId);
  if (!blueprint) redirect("/login");

  const globalRole = String((session.user as { role?: string }).role ?? "user");
  const isPlatformAdmin = globalRole === "platform_admin" || globalRole === "admin";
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

  return {
    ctx: {
      userId: session.user.id,
      userEmail: session.user.email,
      userName: session.user.name,
      globalRole,
      tenantId,
      tenantRole,
      isPlatformAdmin,
      ipAddress: hdrs.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
      userAgent: hdrs.get("user-agent") ?? null,
    },
    blueprint,
  };
}
