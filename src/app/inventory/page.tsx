import { requireModule } from "@/core/security/guard";
import { getInventoryWorkspaceData } from "@/modules/inventory/queries";
import { parseInventoryConfig } from "@/modules/inventory/config";
import { InventoryWorkspace } from "@/modules/inventory/components/inventory-workspace";

export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { ctx, blueprint } = await requireModule("inventory");
  const cfg = parseInventoryConfig(blueprint.moduleConfigs.inventory);
  const data = await getInventoryWorkspaceData(ctx.tenantId);
  const sp = await searchParams;
  const allowedTabs = ["stock", "grn", "movements", "hamali", "godowns", "import"] as const;
  const initialTab = allowedTabs.includes(sp.tab as (typeof allowedTabs)[number])
    ? (sp.tab as (typeof allowedTabs)[number])
    : "stock";

  return (
    <InventoryWorkspace
      initialTab={initialTab}
      expiryAlertDays={cfg.expiryAlertDays}
      enableHamaliRentLogs={cfg.enableHamaliRentLogs}
      serverNowMs={new Date().getTime()}
      godowns={data.godowns}
      batches={data.batches}
      movements={data.movements}
      hamaliLogs={data.hamaliLogs}
      items={data.items}
      parties={data.parties}
    />
  );
}
