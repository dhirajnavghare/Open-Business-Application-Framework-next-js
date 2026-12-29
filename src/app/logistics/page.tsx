import { hasRolePermission, requireModule } from "@/core/security/guard";
import { parseLogisticsConfig } from "@/modules/logistics_lr/config";
import { getLogisticsWorkspaceData } from "@/modules/logistics_lr/queries";
import { LogisticsWorkspace } from "@/modules/logistics_lr/components/logistics-workspace";

export default async function LogisticsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { ctx, blueprint } = await requireModule("logistics_lr");
  const cfg = parseLogisticsConfig(blueprint.moduleConfigs.logistics_lr);
  const data = await getLogisticsWorkspaceData(ctx.tenantId);
  const sp = await searchParams;
  const allowedTabs = ["lrs", "new", "manifests", "vehicles", "expenses"] as const;
  const initialTab = allowedTabs.includes(sp.tab as (typeof allowedTabs)[number])
    ? (sp.tab as (typeof allowedTabs)[number])
    : "lrs";
  return (
    <LogisticsWorkspace
      initialTab={initialTab}
      tenantId={ctx.tenantId}
      userId={ctx.userId}
      lrs={data.lrs}
      parties={data.parties}
      vehicles={data.vehicles}
      manifests={data.manifests}
      expenses={data.expenses}
      canCancel={hasRolePermission(ctx.tenantRole, "delete")}
      logisticsConfig={cfg}
    />
  );
}
