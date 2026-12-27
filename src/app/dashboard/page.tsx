import Link from "next/link";
export const instant = false;
import { redirect } from "next/navigation";
import { count, eq } from "drizzle-orm";
import { ArrowRight, Boxes, LayoutGrid, MessageCircleMore, ReceiptIndianRupee, Truck, Globe } from "lucide-react";
import { db } from "@/db";
import { coreParties, coreLedgerEntries, modBillingInvoices } from "@/db/schema";
import { requireAuthenticatedTenant } from "@/core/security/guard";
import { resolveEffectiveLandingPath } from "@/core/config/tenant-blueprint";
import { MODULE_MANIFESTS, type ModuleKey } from "@/core/config/modules";
import { WorkspaceShell } from "@/components/shell/workspace-shell";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const ICONS: Record<ModuleKey, React.ComponentType<{ className?: string }>> = {
  billing: ReceiptIndianRupee,
  inventory: Boxes,
  booking_units: LayoutGrid,
  logistics_lr: Truck,
  whatsapp_recovery: MessageCircleMore,
  client_portal: Globe,
};

export default async function DashboardPage() {
  const { ctx, blueprint } = await requireAuthenticatedTenant();

  if (ctx.tenantRole === "portal_client" && blueprint.enabledModules.includes("client_portal")) {
    redirect("/portal");
  }

  // Focused single-module experience: e.g. billing-only tenant lands automatically on /billing
  const effectiveLanding = resolveEffectiveLandingPath(blueprint);
  if (effectiveLanding !== "/dashboard" && blueprint.enabledModules.length === 1) {
    redirect(effectiveLanding);
  }

  const [partyCountRow] = await db
    .select({ value: count() })
    .from(coreParties)
    .where(eq(coreParties.tenantId, ctx.tenantId));

  const [ledgerCountRow] = await db
    .select({ value: count() })
    .from(coreLedgerEntries)
    .where(eq(coreLedgerEntries.tenantId, ctx.tenantId));

  const [invoiceCountRow] = blueprint.enabledModules.includes("billing")
    ? await db
        .select({ value: count() })
        .from(modBillingInvoices)
        .where(eq(modBillingInvoices.tenantId, ctx.tenantId))
    : [{ value: 0 }];

  const t = (k: string, fb: string) => blueprint.profile.terminology[k] || fb;

  return (
    <WorkspaceShell
      blueprint={blueprint}
      userEmail={ctx.userEmail}
      userName={ctx.userName}
      role={ctx.tenantRole}
      isPlatformAdmin={ctx.isPlatformAdmin}
    >
      <div className="space-y-6">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {blueprint.profile.legalName}
            </h1>
            <p className="text-sm text-slate-500">
              Active preset: <span className="font-medium text-slate-700">{blueprint.presetKey ?? "custom"}</span> •{" "}
              {blueprint.enabledModules.length} enabled capability modules
            </p>
          </div>
          <Badge variant="pqc">{blueprint.profile.taxMode} Mode</Badge>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Enabled Modules</CardDescription>
              <CardTitle className="text-2xl">{blueprint.enabledModules.length}</CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>{t("parties", "Parties")}</CardDescription>
              <CardTitle className="text-2xl">{partyCountRow?.value ?? 0}</CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Ledger Entries</CardDescription>
              <CardTitle className="text-2xl">{ledgerCountRow?.value ?? 0}</CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>{t("invoice", "Invoice")} Count</CardDescription>
              <CardTitle className="text-2xl">{invoiceCountRow?.value ?? 0}</CardTitle>
            </CardHeader>
          </Card>
        </div>

        <div>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">
            Your Active Workspace Modules
          </h2>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {blueprint.enabledModules.map((key) => {
              const m = MODULE_MANIFESTS[key];
              const Icon = ICONS[key];
              return (
                <Link key={key} href={m.routePrefix} className="group">
                  <Card className="h-full transition hover:border-[var(--obaf-primary)] hover:shadow-sm">
                    <CardHeader className="pb-2">
                      <div className="flex items-center justify-between">
                        <div
                          className="flex h-9 w-9 items-center justify-center rounded-lg text-white"
                          style={{ backgroundColor: blueprint.profile.primaryColor }}
                        >
                          <Icon className="h-4 w-4" />
                        </div>
                        <Badge variant="secondary">{m.category}</Badge>
                      </div>
                      <CardTitle className="mt-3 flex items-center justify-between">
                        {m.name}
                        <ArrowRight className="h-4 w-4 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-slate-900" />
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <p className="text-xs text-slate-500">{m.description}</p>
                    </CardContent>
                  </Card>
                </Link>
              );
            })}
          </div>
        </div>
      </div>
    </WorkspaceShell>
  );
}
