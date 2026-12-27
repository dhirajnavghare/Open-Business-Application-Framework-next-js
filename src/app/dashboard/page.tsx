import Link from "next/link";
import { redirect } from "next/navigation";
import { count, eq } from "drizzle-orm";
import {
  ArrowRight,
  Boxes,
  Globe,
  LayoutGrid,
  MessageCircleMore,
  Plus,
  ReceiptIndianRupee,
  Truck,
} from "lucide-react";
import { db } from "@/db";
import { coreParties, coreLedgerEntries, modBillingInvoices } from "@/db/schema";
import { requireAuthenticatedTenant } from "@/core/security/guard";
import { INDUSTRY_PRESETS } from "@/core/config/presets";
import { resolveEffectiveLandingPath, translateTerm } from "@/core/config/tenant-blueprint";
import { MODULE_MANIFESTS, type ModuleKey } from "@/core/config/modules";
import { WorkspaceShell } from "@/components/shell/workspace-shell";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getContrastForeground } from "@/lib/utils";

export const instant = false;

const ICONS: Record<ModuleKey, React.ComponentType<{ className?: string }>> = {
  billing: ReceiptIndianRupee,
  inventory: Boxes,
  booking_units: LayoutGrid,
  logistics_lr: Truck,
  whatsapp_recovery: MessageCircleMore,
  client_portal: Globe,
  vertical_dalali: Truck,
  warehouse_gate: Boxes,
  rmc_supply: Truck,
  clinic_ipd: Globe,
  events_catering: LayoutGrid,
  route_deposits: Boxes,
  solar_pipeline: LayoutGrid,
  agro_mill: Boxes,
  jewellery_ledger: ReceiptIndianRupee,
};

const FRIENDLY_MODULE_SUB: Record<ModuleKey, string> = {
  billing: "Create bills, record payments, and print receipts",
  inventory: "Track godown stock, expiry dates, and inward GRNs",
  booking_units: "Check open seats, beds, or plots and place bookings",
  logistics_lr: "Book LRs, loading manifests, and delivery proofs",
  whatsapp_recovery: "Follow up on pending payments in EN, MR, or HI",
  client_portal: "Preview what your external customers can see",
  vertical_dalali: "Market-truck hire slips, dalali commission & route P&L",
  warehouse_gate: "Gate-In/Out timestamps, dock TAT & detention charges",
  rmc_supply: "Concrete mix chalans, trucks & site delivery totals",
  clinic_ipd: "IPD beds, TPA pre-auth, referrals & lab report ingest",
  events_catering: "Event bookings, issued vs returned & damage fees",
  route_deposits: "Daily 20L jar deliveries, empties balance & deposits",
  solar_pipeline: "Solar lead-to-commissioning & MSEDCL net-metering",
  agro_mill: "Input/output yield %, losses & weighbridge tickets",
  jewellery_ledger: "Fine-gold karigar weights & monthly gold schemes",
};

const TAX_MODE_LABEL: Record<string, string> = {
  GST: "GST Billing",
  NON_GST: "Non-GST Billing",
  COMPOSITION: "Composition GST",
};

export default async function DashboardPage() {
  const { ctx, blueprint } = await requireAuthenticatedTenant();

  if (ctx.tenantRole === "portal_client") {
    redirect(
      blueprint.enabledModules.includes("client_portal")
        ? "/portal"
        : "/module-disabled?module=client_portal",
    );
  }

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

  const t = (k: string, fb: string) => translateTerm(blueprint.profile.terminology, k, fb);
  const presetName =
    INDUSTRY_PRESETS.find((p) => p.key === blueprint.presetKey)?.name ?? "Custom Setup";
  const iconBg = blueprint.profile.primaryColor || "#0f766e";
  const iconFg = getContrastForeground(iconBg);
  const firstName = ctx.userName?.split(" ")[0] || "there";

  return (
    <WorkspaceShell
      blueprint={blueprint}
      userEmail={ctx.userEmail}
      userName={ctx.userName}
      role={ctx.tenantRole}
      isPlatformAdmin={ctx.isPlatformAdmin}
    >
      <div className="space-y-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Welcome back, {firstName}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              You are working in{" "}
              <span className="font-semibold text-slate-900">{blueprint.profile.legalName}</span>{" "}
              • {presetName}
            </p>
          </div>
          <Badge variant="pqc" className="self-start text-xs px-3 py-1 sm:self-auto">
            {TAX_MODE_LABEL[blueprint.profile.taxMode] ?? blueprint.profile.taxMode}
          </Badge>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="pb-4">
              <CardDescription>Tools Turned On</CardDescription>
              <CardTitle className="text-3xl">{blueprint.enabledModules.length}</CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-4">
              <CardDescription>{t("parties", "Customers & Parties")}</CardDescription>
              <CardTitle className="text-3xl">{partyCountRow?.value ?? 0}</CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-4">
              <CardDescription>Account Entries</CardDescription>
              <CardTitle className="text-3xl">{ledgerCountRow?.value ?? 0}</CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-4">
              <CardDescription>Total {t("invoice", "Invoice")} Records</CardDescription>
              <CardTitle className="text-3xl">{invoiceCountRow?.value ?? 0}</CardTitle>
            </CardHeader>
          </Card>
        </div>

        <section aria-labelledby="quick-start-heading">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 id="quick-start-heading" className="text-lg font-bold text-slate-900">
                What would you like to do?
              </h2>
              <p className="text-sm text-slate-600">Pick a section below to start your daily work.</p>
            </div>
            {blueprint.enabledModules.includes("billing") && (
              <Link
                href="/billing"
                className="hidden min-h-10 items-center gap-1.5 rounded-lg bg-[var(--obaf-primary)] px-4 py-2 text-sm font-medium text-[var(--obaf-primary-foreground)] shadow-xs hover:opacity-90 sm:inline-flex"
              >
                <Plus className="h-4 w-4" aria-hidden="true" /> Open Billing
              </Link>
            )}
          </div>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {blueprint.enabledModules.map((key) => {
              const m = MODULE_MANIFESTS[key];
              const Icon = ICONS[key];
              return (
                <Link key={key} href={m.routePrefix} className="group focus-visible:outline-none">
                  <Card className="h-full transition hover:border-[var(--obaf-primary)] hover:shadow-sm group-focus-visible:ring-2 group-focus-visible:ring-[var(--obaf-primary)]">
                    <CardHeader className="pb-2">
                      <div className="flex items-center justify-between">
                        <div
                          className="flex h-11 w-11 items-center justify-center rounded-xl shadow-xs"
                          style={{ backgroundColor: iconBg, color: iconFg }}
                        >
                          <Icon className="h-5 w-5" aria-hidden="true" />
                        </div>
                        <ArrowRight className="h-5 w-5 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-slate-900" />
                      </div>
                      <CardTitle className="mt-3 text-base">{m.shortName}</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <p className="text-sm leading-relaxed text-slate-600">
                        {FRIENDLY_MODULE_SUB[key] ?? m.description}
                      </p>
                    </CardContent>
                  </Card>
                </Link>
              );
            })}
          </div>
        </section>
      </div>
    </WorkspaceShell>
  );
}
