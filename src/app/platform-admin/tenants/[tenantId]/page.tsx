import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { tenantModules, tenantProfiles, tenants } from "@/db/schema";
import { MODULE_KEYS, MODULE_MANIFESTS, type ModuleKey } from "@/core/config/modules";
import { requirePlatformAdmin } from "@/core/security/guard";
import { listTenantGovernanceData } from "@/core/admin/governance-queries";
import { TenantModuleMatrix } from "@/components/admin/tenant-module-matrix";
import { TenantGovernancePanel } from "@/components/admin/tenant-governance-panel";
import { Badge } from "@/components/ui/card";

export default async function TenantDetailAdminPage({
  params,
}: {
  params: Promise<{ tenantId: string }>;
}) {
  await requirePlatformAdmin();
  const { tenantId } = await params;

  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  if (!tenant) notFound();

  const [profile] = await db
    .select()
    .from(tenantProfiles)
    .where(eq(tenantProfiles.tenantId, tenantId))
    .limit(1);

  const modRows = await db
    .select()
    .from(tenantModules)
    .where(eq(tenantModules.tenantId, tenantId));

  const gov = await listTenantGovernanceData(tenantId);

  const initialModules = MODULE_KEYS.map((key: ModuleKey) => {
    const found = modRows.find((r) => r.moduleKey === key);
    return {
      moduleKey: key,
      enabled: Boolean(found?.enabled),
      configJson: {
        ...MODULE_MANIFESTS[key].defaultConfig,
        ...(found?.configJson ?? {}),
      },
    };
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">{tenant.name}</h1>
            <Badge variant="success">{tenant.status}</Badge>
          </div>
          <p className="text-xs font-mono text-slate-500">
            ID: {tenant.id} • slug: {tenant.slug} • preset: {tenant.presetKey ?? "custom"}
          </p>
        </div>
      </div>

      <TenantModuleMatrix
        tenantId={tenant.id}
        initialModules={initialModules}
        profile={{
          primaryColor: profile?.primaryColor ?? "#0f766e",
          accentColor: profile?.accentColor ?? "#d97706",
          taxMode: (profile?.taxMode as "GST" | "NON_GST" | "COMPOSITION") ?? "GST",
          defaultLandingPath: profile?.defaultLandingPath ?? "/dashboard",
          terminology: profile?.terminologyJson ?? {},
        }}
      />

      <TenantGovernancePanel
        tenantId={tenant.id}
        customFields={gov.customFields}
        webhooks={gov.webhooks}
        deliveries={gov.deliveries}
        domains={gov.domains}
        quotas={gov.quotas}
        parties={gov.parties}
        portalLinks={gov.portalLinks}
      />
    </div>
  );
}
