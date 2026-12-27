import { requireModule } from "@/core/security/guard";
import { getInventoryWorkspaceData } from "@/modules/inventory/queries";
import { parseInventoryConfig } from "@/modules/inventory/config";
import { InventoryWorkspace } from "@/modules/inventory/components/inventory-workspace";

export default async function InventoryPage() {
  const { ctx, blueprint } = await requireModule("inventory");
  const cfg = parseInventoryConfig(blueprint.moduleConfigs.inventory);
  const data = await getInventoryWorkspaceData(ctx.tenantId);

  return (
    <InventoryWorkspace
      expiryAlertDays={cfg.expiryAlertDays}
      enableHamaliRentLogs={cfg.enableHamaliRentLogs}
      serverNowMs={new Date().getTime()}
      godowns={data.godowns}
      batches={data.batches}
      movements={data.movements}
      hamaliLogs={data.hamaliLogs}
      items={data.items}
    />
  );
}
