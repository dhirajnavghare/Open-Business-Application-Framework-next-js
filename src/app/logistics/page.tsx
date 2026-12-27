import { requireModule } from "@/core/security/guard";
import { getLogisticsWorkspaceData } from "@/modules/logistics_lr/queries";
import { LogisticsWorkspace } from "@/modules/logistics_lr/components/logistics-workspace";

export default async function LogisticsPage() {
  const { ctx } = await requireModule("logistics_lr");
  const data = await getLogisticsWorkspaceData(ctx.tenantId);
  return (
    <LogisticsWorkspace
      lrs={data.lrs}
      parties={data.parties}
      vehicles={data.vehicles}
      manifests={data.manifests}
      expenses={data.expenses}
    />
  );
}
