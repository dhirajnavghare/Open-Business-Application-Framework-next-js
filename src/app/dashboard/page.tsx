import Link from "next/link";
import { redirect } from "next/navigation";
import { count, eq } from "drizzle-orm";
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CalendarDays,
  CheckCircle2,
  Droplets,
  Factory,
  Globe,
  Hammer,
  Handshake,
  Info,
  LayoutGrid,
  MessageCircleMore,
  Plus,
  ReceiptIndianRupee,
  Scale,
  ShieldAlert,
  Stethoscope,
  Sun,
  TrendingUp,
  Truck,
} from "lucide-react";
import { db } from "@/db";
import { coreParties, coreLedgerEntries, modBillingInvoices } from "@/db/schema";
import { requireAuthenticatedTenant } from "@/core/security/guard";
import { INDUSTRY_PRESETS } from "@/core/config/presets";
import { resolveEffectiveLandingPath, translateTerm } from "@/core/config/tenant-blueprint";
import { MODULE_MANIFESTS, type ModuleKey } from "@/core/config/modules";
import { getWorkspacePulseData } from "@/core/insights/pulse";
import { WorkspaceShell } from "@/components/shell/workspace-shell";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { compareMoney, formatINR } from "@/lib/decimal";
import { getContrastForeground } from "@/lib/utils";

export const instant = false;

const ICONS: Record<ModuleKey, React.ComponentType<{ className?: string }>> = {
  billing: ReceiptIndianRupee,
  inventory: Boxes,
  booking_units: LayoutGrid,
  logistics_lr: Truck,
  whatsapp_recovery: MessageCircleMore,
  client_portal: Globe,
  vertical_dalali: Handshake,
  warehouse_gate: ShieldAlert,
  rmc_supply: Hammer,
  clinic_ipd: Stethoscope,
  events_catering: CalendarDays,
  route_deposits: Droplets,
  solar_pipeline: Sun,
  agro_mill: Factory,
  jewellery_ledger: Scale,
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

  const [partyCountRow, ledgerCountRow, invoiceCountRow, pulse] = await Promise.all([
    db.select({ value: count() }).from(coreParties).where(eq(coreParties.tenantId, ctx.tenantId)).then((r) => r[0]),
    db.select({ value: count() }).from(coreLedgerEntries).where(eq(coreLedgerEntries.tenantId, ctx.tenantId)).then((r) => r[0]),
    blueprint.enabledModules.includes("billing")
      ? db.select({ value: count() }).from(modBillingInvoices).where(eq(modBillingInvoices.tenantId, ctx.tenantId)).then((r) => r[0])
      : Promise.resolve({ value: 0 }),
    getWorkspacePulseData(ctx.tenantId, blueprint.enabledModules),
  ]);

  const maxBucketAmount = Math.max(
    1,
    ...pulse.buckets.map((b) => Number(b.amount)),
  );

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

        {blueprint.enabledModules.includes("billing") && (
          <section aria-labelledby="pulse-heading" className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle id="pulse-heading" as="h2" className="flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-teal-700" aria-hidden="true" />
                    30-Day Cashflow &amp; Receivables Aging
                  </CardTitle>
                  <CardDescription>
                    Live BigInt totals from finalized bills (drafts &amp; cancelled excluded)
                  </CardDescription>
                </div>
                <Badge variant={pulse.collectionRatePct >= 75 ? "success" : "warning"}>
                  {pulse.collectionRatePct}% collected
                </Badge>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="text-xs text-slate-600">Billed (30d)</div>
                    <div className="mt-0.5 text-lg font-bold text-slate-900 tabular-nums">{formatINR(pulse.billed30d)}</div>
                  </div>
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3">
                    <div className="text-xs text-emerald-900">Collected (30d)</div>
                    <div className="mt-0.5 text-lg font-bold text-emerald-800 tabular-nums">{formatINR(pulse.collected30d)}</div>
                  </div>
                  <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3">
                    <div className="text-xs text-amber-900">Open Receivables</div>
                    <div className="mt-0.5 text-lg font-bold text-amber-900 tabular-nums">{formatINR(pulse.outstandingTotal)}</div>
                  </div>
                </div>

                <div className="space-y-2" role="img" aria-label={`Receivables aging across 5 buckets totaling ${formatINR(pulse.outstandingTotal)}`}>
                  {pulse.buckets.map((bucket) => {
                    const pct =
                      compareMoney(bucket.amount, "0.00") > 0
                        ? Math.max(4, Math.round((Number(bucket.amount) / maxBucketAmount) * 100))
                        : 0;
                    const barColor =
                      bucket.key === "30_PLUS"
                        ? "bg-red-600"
                        : bucket.key === "16_30" || bucket.key === "8_15"
                          ? "bg-amber-500"
                          : bucket.key === "0_7"
                            ? "bg-sky-600"
                            : "bg-teal-600";
                    return (
                      <div key={bucket.key} className="grid grid-cols-12 items-center gap-2 text-xs">
                        <span className="col-span-4 truncate font-medium text-slate-700 sm:col-span-3">
                          {bucket.label}
                        </span>
                        <div className="col-span-4 h-2.5 overflow-hidden rounded-full bg-slate-100 sm:col-span-6">
                          {pct > 0 && (
                            <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
                          )}
                        </div>
                        <span className="col-span-4 text-right font-mono text-slate-800 tabular-nums sm:col-span-3">
                          {formatINR(bucket.amount)} ({bucket.count})
                        </span>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle as="h2">Needs Attention Today</CardTitle>
                <CardDescription>Actionable checks across your enabled modules</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {pulse.alerts.length === 0 ? (
                  <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-sm text-emerald-900">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                    <span>All caught up — zero overdue bills, expiring batches, or stalled deliveries.</span>
                  </div>
                ) : (
                  pulse.alerts.map((al) => (
                    <Link
                      key={al.id}
                      href={al.href}
                      className={`block rounded-xl border p-3 transition hover:shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--obaf-primary)] ${
                        al.tone === "danger"
                          ? "border-red-200 bg-red-50/70 text-red-950"
                          : al.tone === "warning"
                            ? "border-amber-200 bg-amber-50/70 text-amber-950"
                            : "border-teal-200 bg-teal-50/60 text-teal-950"
                      }`}
                    >
                      <div className="flex items-center gap-2 text-sm font-semibold">
                        {al.tone === "info" ? (
                          <Info className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
                        ) : (
                          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        )}
                        <span>{al.title}</span>
                      </div>
                      <p className="mt-1 text-xs opacity-90">{al.detail}</p>
                      <span className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold underline-offset-2 hover:underline">
                        {al.actionLabel} <ArrowRight className="h-3 w-3" aria-hidden="true" />
                      </span>
                    </Link>
                  ))
                )}
              </CardContent>
            </Card>
          </section>
        )}

        <section aria-labelledby="quick-start-heading">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 id="quick-start-heading" className="text-lg font-bold text-slate-900">
                What would you like to do?
              </h2>
              <p className="text-sm text-slate-600">Pick a section below, or press <kbd className="rounded border border-slate-300 bg-white px-1 font-mono text-xs">⌘K</kbd> to jump anywhere.</p>
            </div>
            {blueprint.enabledModules.includes("billing") && (
              <Link
                href="/billing?tab=new"
                className="hidden min-h-10 items-center gap-1.5 rounded-lg bg-[var(--obaf-primary)] px-4 py-2 text-sm font-medium text-[var(--obaf-primary-foreground)] shadow-xs hover:opacity-90 sm:inline-flex"
              >
                <Plus className="h-4 w-4" aria-hidden="true" /> New {t("invoice", "Invoice")}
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
