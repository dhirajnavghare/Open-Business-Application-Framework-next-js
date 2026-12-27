import { notFound, redirect } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import Link from "next/link";
import QRCode from "qrcode";
import { z } from "zod";
import { db } from "@/db";
import {
  coreParties,
  modBillingInvoiceLines,
  modBillingInvoices,
  modBillingMandiSettlements,
  modLogisticsLrs,
  tenantModules,
  tenantProfiles,
} from "@/db/schema";
import { requireModule } from "@/core/security/guard";
import { parsePortalConfig } from "@/modules/client_portal/config";
import { PrintTriggerButton } from "@/components/print-trigger-button";
import { formatINR, subMoney } from "@/lib/decimal";
import { formatDateShort } from "@/lib/utils";
import { getEnv } from "@/lib/env";

export const instant = false;

/**
 * Browser-native `@media print` HTML view for OS-level Devanagari shaping
 * and instant 80mm thermal receipt printing.
 * Enforces Gate 3 module enablement AND portal_client party ownership!
 */
export default async function PrintDocumentPage({
  params,
  searchParams,
}: {
  params: Promise<{ type: string; id: string }>;
  searchParams: Promise<{ template?: string }>;
}) {
  const { type, id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const sp = await searchParams;
  const env = getEnv();

  if (type === "invoice") {
    const { ctx } = await requireModule("billing", { allowPortal: true });
    if (ctx.portalScope) {
      const [portalMod] = await db
        .select({ configJson: tenantModules.configJson })
        .from(tenantModules)
        .where(and(eq(tenantModules.tenantId, ctx.tenantId), eq(tenantModules.moduleKey, "client_portal")))
        .limit(1);
      const portalCfg = parsePortalConfig(portalMod?.configJson);
      if (!ctx.portalScope.canViewBilling || !portalCfg.allowInvoicePdfDownload) redirect("/portal");
    }

    const [profile] = await db
      .select()
      .from(tenantProfiles)
      .where(eq(tenantProfiles.tenantId, ctx.tenantId))
      .limit(1);

    const [inv] = await db
      .select()
      .from(modBillingInvoices)
      .where(and(eq(modBillingInvoices.id, id), eq(modBillingInvoices.tenantId, ctx.tenantId)))
      .limit(1);
    if (!inv) notFound();
    if (ctx.portalScope && (inv.partyId !== ctx.portalScope.partyId || inv.status === "DRAFT")) {
      redirect("/portal");
    }

    const [party] = await db
      .select()
      .from(coreParties)
      .where(and(eq(coreParties.id, inv.partyId), eq(coreParties.tenantId, ctx.tenantId)))
      .limit(1);
    const lines = await db
      .select()
      .from(modBillingInvoiceLines)
      .where(and(eq(modBillingInvoiceLines.invoiceId, inv.id), eq(modBillingInvoiceLines.tenantId, ctx.tenantId)))
      .orderBy(asc(modBillingInvoiceLines.sortOrder));
    const [mandi] = await db
      .select()
      .from(modBillingMandiSettlements)
      .where(and(eq(modBillingMandiSettlements.invoiceId, inv.id), eq(modBillingMandiSettlements.tenantId, ctx.tenantId)))
      .limit(1);

    const isThermal = sp.template === "thermal_80mm" || (!sp.template && inv.printTemplate === "thermal_80mm");
    const qrDataUrl = inv.docSignatureId
      ? await QRCode.toDataURL(`${env.APP_URL}/verify/${inv.docSignatureId}`, { width: 120, margin: 1 })
      : null;
    const balanceDue = subMoney(inv.grandTotal, inv.paidAmount);
    const upiQr =
      profile?.upiVpa && Number(balanceDue) > 0
        ? await QRCode.toDataURL(
            `upi://pay?pa=${encodeURIComponent(profile.upiVpa)}&pn=${encodeURIComponent(profile.legalName)}&am=${encodeURIComponent(balanceDue)}&cu=INR&tn=${encodeURIComponent(inv.invoiceNumber)}`,
            { width: 120, margin: 1 },
          )
        : null;

    return (
      <main className="min-h-screen bg-slate-100 p-3 sm:p-6">
        <div className="no-print mx-auto mb-4 flex max-w-3xl flex-wrap items-center justify-between gap-2">
          <Link href={ctx.portalScope ? "/portal" : "/billing"} className="inline-flex min-h-9 items-center text-sm font-medium text-slate-700 hover:text-slate-950">
            ← Back
          </Link>
          <div className="flex flex-wrap gap-2">
            <a
              href={`/api/pdf/invoice/${inv.id}?template=${encodeURIComponent(sp.template ?? inv.printTemplate)}`}
              className="inline-flex min-h-9 items-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
            >
              Download PDF
            </a>
            <PrintTriggerButton />
          </div>
        </div>
        <div
          className={`print-sheet mx-auto border border-slate-200 bg-white shadow-lg ${
            isThermal ? "print-thermal-80mm max-w-[300px] p-4 font-mono text-xs" : "max-w-3xl p-4 sm:p-8"
          }`}
        >
          <div className="flex flex-col gap-3 border-b-2 border-teal-700 pb-4 sm:flex-row sm:justify-between">
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-teal-800 sm:text-xl">{profile?.legalName}</h1>
              <p className="text-xs text-slate-600">
                {[profile?.addressLine, profile?.city, profile?.state].filter(Boolean).join(", ")}
              </p>
              {profile?.gstinMasked && <p className="text-xs font-mono">GSTIN: {profile.gstinMasked}</p>}
            </div>
            <div className="sm:text-right">
              <div className="text-xs font-bold uppercase text-slate-500">
                {inv.invoiceType === "PATTI" ? "विक्री पट्टी / PATTI" : inv.taxMode === "GST" ? "TAX INVOICE" : "BILL OF SUPPLY"}
              </div>
              <div className="font-mono text-sm font-bold">{inv.invoiceNumber}</div>
              <div className="text-xs text-slate-500">{formatDateShort(inv.issueDate)}</div>
            </div>
          </div>

          <div className="my-4 rounded border border-slate-200 p-3 text-xs">
            <div className="font-semibold text-slate-500">BILL TO / प्रति:</div>
            <div className="text-sm font-bold">{party?.name}</div>
            <div className="text-slate-600">{party?.address} {party?.city}</div>
          </div>

          {mandi ? (
            <div className="my-4 space-y-1 rounded border border-slate-200 p-3 text-xs">
              <div><strong>माल / Commodity:</strong> {mandi.commodity}</div>
              <div><strong>पोती / Bags:</strong> {mandi.bagsCount} | Gross: {mandi.grossWeightKg} kg | Tare: {mandi.tareWeightKg} kg | <strong>Net: {mandi.netWeightKg} kg</strong></div>
              <div><strong>Rate/Qtl:</strong> {formatINR(mandi.ratePerQuintal)} | Gross Value: {formatINR(mandi.grossValue)}</div>
              <div>हमाली (Hamali): -{formatINR(mandi.hamaliCharge)} | तुलाई (Tulai): -{formatINR(mandi.tulaiCharge)} | कमिशन ({mandi.commissionPct}%): -{formatINR(mandi.commissionAmount)}</div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[260px] border-collapse text-xs">
                <thead>
                  <tr className="border-y border-slate-300 bg-slate-50">
                    <th className="py-2 pr-2 text-left">Description</th>
                    <th className="py-2 px-1 text-right">Qty</th>
                    <th className="py-2 px-1 text-right">Rate</th>
                    <th className="py-2 pl-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l) => (
                    <tr key={l.id} className="border-b border-slate-200">
                      <td className="py-2 pr-2">{l.description}</td>
                      <td className="py-2 px-1 text-right font-mono">{l.qty}</td>
                      <td className="py-2 px-1 text-right font-mono">{l.rate}</td>
                      <td className="py-2 pl-2 text-right font-mono font-semibold">{formatINR(l.lineTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="mt-4 w-full space-y-1 text-xs sm:ml-auto sm:w-60">
            <div className="flex justify-between"><span>Subtotal</span><span>{formatINR(inv.subtotal)}</span></div>
            {Number(inv.discountTotal) > 0 && <div className="flex justify-between"><span>Discount / Deductions</span><span>-{formatINR(inv.discountTotal)}</span></div>}
            {Number(inv.cgstTotal) > 0 && <div className="flex justify-between"><span>CGST</span><span>{formatINR(inv.cgstTotal)}</span></div>}
            {Number(inv.sgstTotal) > 0 && <div className="flex justify-between"><span>SGST</span><span>{formatINR(inv.sgstTotal)}</span></div>}
            {Number(inv.igstTotal) > 0 && <div className="flex justify-between"><span>IGST</span><span>{formatINR(inv.igstTotal)}</span></div>}
            {Number(inv.roundOff) !== 0 && <div className="flex justify-between"><span>Round Off</span><span>{formatINR(inv.roundOff)}</span></div>}
            <div className="flex justify-between border-t border-slate-900 pt-1.5 text-sm font-bold">
              <span>Grand Total</span><span>{formatINR(inv.grandTotal)}</span>
            </div>
            <div className="flex justify-between text-emerald-700"><span>Paid</span><span>{formatINR(inv.paidAmount)}</span></div>
            <div className="flex justify-between font-semibold"><span>Balance Due</span><span>{formatINR(balanceDue)}</span></div>
          </div>

          {inv.notes && <p className="mt-4 text-xs text-slate-600"><strong>Notes:</strong> {inv.notes}</p>}

          <div className="mt-6 flex flex-col gap-4 border-t border-slate-200 pt-4 text-[10px] text-slate-600 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              {inv.docSignatureId ? (
                <>
                  <div className="font-semibold text-teal-800">Quantum-Safe Verified (Ed25519 + ML-DSA-65)</div>
                  <div className="break-all font-mono">{inv.docSignatureId}</div>
                </>
              ) : (
                <div className="font-semibold text-amber-700">Unsigned Draft — Finalize to generate PQC seal</div>
              )}
            </div>
            <div className="flex shrink-0 gap-3">
              {upiQr && (
                <div className="text-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={upiQr} alt="UPI Pay QR" className="h-20 w-20" />
                  <div>Scan to Pay</div>
                </div>
              )}
              {qrDataUrl && (
                <div className="text-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={qrDataUrl} alt="PQC Verification QR" className="h-20 w-20" />
                  <div>Verify PQC</div>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    );
  }

  if (type === "lr") {
    const { ctx } = await requireModule("logistics_lr", { allowPortal: true });
    if (ctx.portalScope) {
      const [portalMod] = await db
        .select({ configJson: tenantModules.configJson })
        .from(tenantModules)
        .where(and(eq(tenantModules.tenantId, ctx.tenantId), eq(tenantModules.moduleKey, "client_portal")))
        .limit(1);
      const portalCfg = parsePortalConfig(portalMod?.configJson);
      if (!ctx.portalScope.canViewLogistics || !portalCfg.allowPodTrackingView) redirect("/portal");
    }

    const [profile] = await db
      .select()
      .from(tenantProfiles)
      .where(eq(tenantProfiles.tenantId, ctx.tenantId))
      .limit(1);

    const [lr] = await db
      .select()
      .from(modLogisticsLrs)
      .where(and(eq(modLogisticsLrs.id, id), eq(modLogisticsLrs.tenantId, ctx.tenantId)))
      .limit(1);
    if (!lr) notFound();
    if (
      ctx.portalScope &&
      lr.consignorId !== ctx.portalScope.partyId &&
      lr.consigneeId !== ctx.portalScope.partyId
    ) {
      redirect("/portal");
    }

    const [consignor] = await db
      .select()
      .from(coreParties)
      .where(and(eq(coreParties.id, lr.consignorId), eq(coreParties.tenantId, ctx.tenantId)))
      .limit(1);
    const [consignee] = await db
      .select()
      .from(coreParties)
      .where(and(eq(coreParties.id, lr.consigneeId), eq(coreParties.tenantId, ctx.tenantId)))
      .limit(1);
    const qrDataUrl = lr.docSignatureId
      ? await QRCode.toDataURL(`${env.APP_URL}/verify/${lr.docSignatureId}`, { width: 100, margin: 1 })
      : null;

    const copies = ["CONSIGNOR COPY", "CONSIGNEE COPY", "DRIVER / OFFICE COPY"];
    return (
      <main className="min-h-screen space-y-6 bg-slate-100 p-3 sm:p-6">
        <div className="no-print mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2">
          <Link href={ctx.portalScope ? "/portal" : "/logistics"} className="inline-flex min-h-9 items-center text-sm font-medium text-slate-700 hover:text-slate-950">
            ← Back
          </Link>
          <div className="flex flex-wrap gap-2">
            <a
              href={`/api/pdf/lr/${lr.id}`}
              className="inline-flex min-h-9 items-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
            >
              Download 3-Copy PDF
            </a>
            <PrintTriggerButton />
          </div>
        </div>
        {copies.map((copy, idx) => (
          <div key={copy} className={`print-sheet mx-auto max-w-3xl border border-slate-200 bg-white p-4 shadow sm:p-8 ${idx < 2 ? "print-page-break" : ""}`}>
            <div className="flex flex-col gap-2 border-b-2 border-teal-700 pb-3 sm:flex-row sm:justify-between">
              <div>
                <h1 className="text-lg font-bold text-teal-800">{profile?.legalName}</h1>
                <p className="text-xs text-slate-500">{lr.originCity} → {lr.destinationCity}</p>
              </div>
              <div className="sm:text-right">
                <span className="rounded bg-teal-700 px-2 py-0.5 text-[10px] font-bold text-white">{copy}</span>
                <div className="mt-1 font-mono font-bold">{lr.lrNumber}</div>
                <div className="text-xs">{lr.paymentType} • {formatDateShort(lr.lrDate)}</div>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 sm:gap-4">
              <div><strong>Consignor:</strong> {consignor?.name}</div>
              <div><strong>Consignee:</strong> {consignee?.name}</div>
              <div><strong>Goods:</strong> {lr.descriptionOfGoods}</div>
              <div><strong>Packages:</strong> {lr.packagesCount} pkgs | Actual: {lr.actualWeightKg} kg | Charged: {lr.chargedWeightKg} kg</div>
            </div>
            <div className="mt-4 w-full space-y-1 text-xs sm:ml-auto sm:w-56">
              <div className="flex justify-between"><span>Freight</span><span>{formatINR(lr.freightAmount)}</span></div>
              <div className="flex justify-between"><span>Hamali</span><span>{formatINR(lr.hamaliAmount)}</span></div>
              <div className="flex justify-between"><span>Docket Charge</span><span>{formatINR(lr.docketCharge)}</span></div>
              <div className="flex justify-between border-t border-slate-900 pt-1 text-sm font-bold">
                <span>Total Freight</span><span>{formatINR(lr.totalFreight)}</span>
              </div>
            </div>
            {qrDataUrl && (
              <div className="mt-4 flex flex-col gap-3 border-t border-slate-200 pt-3 text-[10px] text-slate-600 sm:flex-row sm:items-center sm:justify-between">
                <span className="break-all font-mono">PQC Seal: {lr.docSignatureId}</span>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qrDataUrl} alt="LR PQC Verification QR" className="h-16 w-16 shrink-0" />
              </div>
            )}
          </div>
        ))}
      </main>
    );
  }

  notFound();
}
