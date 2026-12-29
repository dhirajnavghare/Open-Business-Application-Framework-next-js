import { hasRolePermission, requireModule } from "@/core/security/guard";
import { getBillingWorkspaceData } from "@/modules/billing/queries";
import { parseBillingConfig } from "@/modules/billing/config";
import { todayIsoIst } from "@/lib/date-utils";
import { BillingWorkspace } from "@/modules/billing/components/billing-workspace";

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { ctx, blueprint } = await requireModule("billing");
  const cfg = parseBillingConfig(blueprint.moduleConfigs.billing);
  const data = await getBillingWorkspaceData(ctx.tenantId);
  const sp = await searchParams;
  const allowedTabs = ["invoices", "new", "parties", "items", "payments"] as const;
  const initialTab = allowedTabs.includes(sp.tab as (typeof allowedTabs)[number])
    ? (sp.tab as (typeof allowedTabs)[number])
    : "invoices";

  return (
    <BillingWorkspace
      initialTab={initialTab}
      defaultMonth={todayIsoIst().slice(0, 7)}
      taxMode={blueprint.profile.taxMode}
      enableMandiPatti={cfg.enableMandiPatti}
      enableThermal80mm={cfg.enableThermal80mm}
      canFinalize={hasRolePermission(ctx.tenantRole, "finalize")}
      canCancel={hasRolePermission(ctx.tenantRole, "delete")}
      defaultTemplate={cfg.defaultTemplate}
      invoices={data.invoices}
      parties={data.parties}
      items={data.items}
      payments={data.payments}
    />
  );
}
