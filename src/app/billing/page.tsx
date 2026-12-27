import { hasRolePermission, requireModule } from "@/core/security/guard";
import { getBillingWorkspaceData } from "@/modules/billing/queries";
import { parseBillingConfig } from "@/modules/billing/config";
import { BillingWorkspace } from "@/modules/billing/components/billing-workspace";

export default async function BillingPage() {
  const { ctx, blueprint } = await requireModule("billing");
  const cfg = parseBillingConfig(blueprint.moduleConfigs.billing);
  const data = await getBillingWorkspaceData(ctx.tenantId);

  return (
    <BillingWorkspace
      taxMode={blueprint.profile.taxMode}
      enableMandiPatti={cfg.enableMandiPatti}
      enableThermal80mm={cfg.enableThermal80mm}
      canFinalize={hasRolePermission(ctx.tenantRole, "finalize")}
      defaultTemplate={cfg.defaultTemplate}
      invoices={data.invoices}
      parties={data.parties}
      items={data.items}
      payments={data.payments}
    />
  );
}
