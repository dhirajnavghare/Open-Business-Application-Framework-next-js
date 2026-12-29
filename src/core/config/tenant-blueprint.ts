import { cacheLife, cacheTag } from "next/cache";
import { and, eq, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import {
  tenantDomains,
  tenantModules,
  tenantProfiles,
  tenantQuotas,
  tenants,
  type PrintSettings,
  type TerminologyMap,
} from "@/db/schema";
import { isValidModuleKey, MODULE_MANIFESTS, type ModuleKey } from "./modules";

export type TenantBlueprint = {
  id: string;
  slug: string;
  name: string;
  status: string;
  presetKey: string | null;
  profile: {
    legalName: string;
    tradeName: string | null;
    gstinMasked: string | null;
    addressLine: string | null;
    city: string | null;
    state: string | null;
    stateCode: string | null;
    pincode: string | null;
    phone: string | null;
    email: string | null;
    logoUrl: string | null;
    upiVpa: string | null;
    primaryColor: string;
    accentColor: string;
    defaultLandingPath: string;
    taxMode: "GST" | "NON_GST" | "COMPOSITION";
    locale: string;
    terminology: TerminologyMap;
    printSettings: PrintSettings;
  };
  enabledModules: ModuleKey[];
  moduleConfigs: Partial<Record<ModuleKey, Record<string, unknown>>>;
  quotas: {
    maxUsers: number;
    maxBranches: number;
    maxMonthlyInvoices: number;
    maxStorageMb: number;
  };
};

export function tenantConfigTag(tenantId: string): string {
  return `tenant:${tenantId}:config`;
}

/**
 * Pure data-fetching helper decorated with Next.js 16.5 `'use cache'`.
 * NEVER reads `cookies()` or `headers()` — `tenantId` is passed explicitly.
 * Invalidated immediately via `updateTag(\`tenant:${tenantId}:config\`)` in Server Actions
 * or `revalidateTag(tag, 'max')` in Route Handlers.
 */
export async function getCachedTenantBlueprint(tenantId: string): Promise<TenantBlueprint | null> {
  "use cache";
  cacheLife("minutes");
  cacheTag(`tenant:${tenantId}:config`);

  const [tenantRow] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);

  if (!tenantRow) return null;

  const [profileRow] = await db
    .select()
    .from(tenantProfiles)
    .where(eq(tenantProfiles.tenantId, tenantId))
    .limit(1);

  const moduleRows = await db
    .select()
    .from(tenantModules)
    .where(eq(tenantModules.tenantId, tenantId));

  const [quotaRow] = await db
    .select()
    .from(tenantQuotas)
    .where(eq(tenantQuotas.tenantId, tenantId))
    .limit(1);

  const now = new Date();
  const enabledModules: ModuleKey[] = [];
  const moduleConfigs: Partial<Record<ModuleKey, Record<string, unknown>>> = {};

  for (const row of moduleRows) {
    if (!isValidModuleKey(row.moduleKey)) continue;
    const expired = row.expiresAt && new Date(row.expiresAt).getTime() < now.getTime();
    if (row.enabled && !expired) {
      enabledModules.push(row.moduleKey);
    }
    const merged: Record<string, unknown> = {
      ...MODULE_MANIFESTS[row.moduleKey].defaultConfig,
      ...(row.configJson ?? {}),
    };
    // Never leak server-only device key hashes into RSC/client blueprint payloads
    delete merged.integrationTokenHash;
    moduleConfigs[row.moduleKey] = merged;
  }

  return {
    id: tenantRow.id,
    slug: tenantRow.slug,
    name: tenantRow.name,
    status: tenantRow.status,
    presetKey: tenantRow.presetKey,
    profile: {
      legalName: profileRow?.legalName ?? tenantRow.name,
      tradeName: profileRow?.tradeName ?? null,
      gstinMasked: profileRow?.gstinMasked ?? null,
      addressLine: profileRow?.addressLine ?? null,
      city: profileRow?.city ?? null,
      state: profileRow?.state ?? null,
      stateCode: profileRow?.stateCode ?? null,
      pincode: profileRow?.pincode ?? null,
      phone: profileRow?.phone ?? null,
      email: profileRow?.email ?? null,
      logoUrl: profileRow?.logoUrl ?? null,
      upiVpa: profileRow?.upiVpa ?? null,
      primaryColor: profileRow?.primaryColor ?? "#0f766e",
      accentColor: profileRow?.accentColor ?? "#d97706",
      defaultLandingPath: profileRow?.defaultLandingPath ?? "/dashboard",
      taxMode: (profileRow?.taxMode as "GST" | "NON_GST" | "COMPOSITION") ?? "GST",
      locale: profileRow?.locale ?? "en",
      terminology: profileRow?.terminologyJson ?? {},
      printSettings: profileRow?.printSettingsJson ?? { defaultInvoiceTemplate: "a4_gst_invoice" },
    },
    enabledModules: enabledModules.sort(
      (a, b) => MODULE_MANIFESTS[a].navOrder - MODULE_MANIFESTS[b].navOrder,
    ),
    moduleConfigs,
    quotas: {
      maxUsers: quotaRow?.maxUsers ?? 25,
      maxBranches: quotaRow?.maxBranches ?? 5,
      maxMonthlyInvoices: quotaRow?.maxMonthlyInvoices ?? 2000,
      maxStorageMb: quotaRow?.maxStorageMb ?? 1024,
    },
  };
}

/**
 * Uncached direct loader for use inside Server Actions and transactional contexts
 * where immediate post-write consistency is mandatory.
 */
export async function getTenantEnabledModulesDirect(tenantId: string): Promise<Set<ModuleKey>> {
  const rows = await db
    .select()
    .from(tenantModules)
    .where(and(eq(tenantModules.tenantId, tenantId), eq(tenantModules.enabled, true)));
  const now = Date.now();
  const active = new Set<ModuleKey>();
  for (const r of rows) {
    if (!isValidModuleKey(r.moduleKey)) continue;
    if (r.expiresAt && new Date(r.expiresAt).getTime() < now) continue;
    active.add(r.moduleKey);
  }
  return active;
}

export async function resolveTenantIdByDomain(hostname: string): Promise<string | null> {
  const firstHost = hostname.split(",")[0] ?? "";
  const cleanHost = firstHost.split(":")[0]?.toLowerCase().trim().replace(/\.+$/, "") ?? "";
  if (!cleanHost || cleanHost === "localhost" || cleanHost === "127.0.0.1") {
    return null;
  }
  const rows = await db
    .select({ tenantId: tenantDomains.tenantId })
    .from(tenantDomains)
    .where(and(eq(tenantDomains.domain, cleanHost), isNotNull(tenantDomains.verifiedAt)))
    .limit(1);
  return rows[0]?.tenantId ?? null;
}

export function resolveEffectiveLandingPath(blueprint: TenantBlueprint): string {
  const configured = blueprint.profile.defaultLandingPath;
  if (configured && configured !== "/dashboard") {
    const matchingMod = blueprint.enabledModules.find((k) => {
      const prefix = MODULE_MANIFESTS[k].routePrefix;
      return configured === prefix || configured.startsWith(`${prefix}/`) || configured.startsWith(`${prefix}?`);
    });
    if (matchingMod) return configured;
  }
  if (blueprint.enabledModules.length === 1) {
    return MODULE_MANIFESTS[blueprint.enabledModules[0]!].defaultLandingPath;
  }
  return "/dashboard";
}

export function translateTerm(
  terminology: TerminologyMap | undefined,
  key: string,
  fallback: string,
): string {
  if (!terminology || !Object.hasOwn(terminology, key)) return fallback;
  const value = terminology[key];
  return typeof value === "string" && value.trim().length > 0 ? value : fallback;
}
