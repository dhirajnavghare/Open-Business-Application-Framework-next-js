import { notFound } from "next/navigation";
export const instant = false;
import { and, eq } from "drizzle-orm";
import Link from "next/link";
import QRCode from "qrcode";
import { db } from "@/db";
import {
  coreParties,
  modBillingInvoiceLines,
  modBillingInvoices,
  modLogisticsLrs,
  tenantProfiles,
} from "@/db/schema";
import { requireAuthenticatedTenant } from "@/core/security/guard";
import { PrintTriggerButton } from "@/components/print-trigger-button";
import { formatINR } from "@/lib/decimal";
import { formatDateShort } from "@/lib/utils";
import { getEnv } from "@/lib/env";

/**
 * Browser-native `@media print` HTML view for OS-level Devanagari shaping
 * and instant 80mm thermal receipt printing.
 */
export default async function PrintDocumentPage({
  params,
  searchParams,
}: {
  params: Promise<{ type: string; id: string }>;
  searchParams: Promise<{ template?: string }>;
}) {
  const { type, id } = await params;
  const sp = await searchParams;
  const { ctx } = await requireAuthenticatedTenant();
  const env = getEnv();

  const [profile] = await db
    .select()
    .from(tenantProfiles)
    .where(eq(tenantProfiles.tenantId, ctx.tenantId))
    .limit(1);

  if (type === "invoice") {
    const [inv] = await db
      .select()
      .from(modBillingInvoices)
      .where(and(eq(modBillingInvoices.id, id), eq(modBillingInvoices.tenantId, ctx.tenantId)))
      .limit(1);
    if (!inv) notFound();
    const [party] = await db.select().from(coreParties).where(eq(coreParties.id, inv.partyId)).limit(1);
    const lines = await db.select().from(modBillingInvoiceLines).where(eq(modBillingInvoiceLines.invoiceId, inv.id));
    const isThermal = sp.template === "thermal_80mm" || inv.printTemplate === "thermal_80mm";
    const verifyUrl = `${env.APP_URL}/verify/${inv.docSignatureId ?? "DRAFT"}`;
    const qrDataUrl = await QRCode.toDataURL(verifyUrl, { width: 120, margin: 1 });

    return (
      <div className="min-h-screen bg-slate-100 p-6">
        <div className="no-print mx-auto mb-4 flex max-w-3xl items-center justify-between">
          <Link href="/billing" className="text-xs font-medium text-slate-600 hover:text-slate-900">
            ← Back to Billing
          </Link>
          <div className="flex gap-2">
            <a
              href={`/api/pdf/invoice/${inv.id}?template=${sp.template ?? inv.printTemplate}`}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium"
            >
              Download PDF
            </a>
            <PrintTriggerButton />
          </div>
        </div>
        <div
          className={`print-sheet mx-auto bg-white p-8 shadow-lg border border-slate-200 ${
            isThermal ? "print-thermal-80mm max-w-[300px] p-4 font-mono text-xs" : "max-w-3xl"
          }`}
        >
          <div className="flex justify-between border-b-2 border-teal-700 pb-4">
            <div>
              <h1 className="text-xl font-bold text-teal-800">{profile?.legalName}</h1>
              <p className="text-xs text-slate-600">
                {[profile?.addressLine, profile?.city, profile?.state].filter(Boolean).join(", ")}
              </p>
              {profile?.gstinMasked && <p className="text-xs font-mono">GSTIN: {profile.gstinMasked}</p>}
            </div>
            <div className="text-right">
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

          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-y border-slate-300 bg-slate-50">
                <th className="py-2 text-left">Description</th>
                <th className="py-2 text-right">Qty</th>
                <th className="py-2 text-right">Rate</th>
                <th className="py-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.id} className="border-b border-slate-200">
                  <td className="py-2">{l.description}</td>
                  <td className="py-2 text-right font-mono">{l.qty}</td>
                  <td className="py-2 text-right font-mono">{l.rate}</td>
                  <td className="py-2 text-right font-mono font-semibold">{formatINR(l.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="mt-4 ml-auto w-56 space-y-1 text-xs">
            <div className="flex justify-between"><span>Subtotal</span><span>{formatINR(inv.subtotal)}</span></div>
            {Number(inv.cgstTotal) > 0 && <div className="flex justify-between"><span>CGST</span><span>{formatINR(inv.cgstTotal)}</span></div>}
            {Number(inv.sgstTotal) > 0 && <div className="flex justify-between"><span>SGST</span><span>{formatINR(inv.sgstTotal)}</span></div>}
            {Number(inv.igstTotal) > 0 && <div className="flex justify-between"><span>IGST</span><span>{formatINR(inv.igstTotal)}</span></div>}
            <div className="flex justify-between border-t border-slate-900 pt-1.5 text-sm font-bold">
              <span>Grand Total</span><span>{formatINR(inv.grandTotal)}</span>
            </div>
          </div>

          <div className="mt-6 flex items-center justify-between border-t border-slate-200 pt-4 text-[10px] text-slate-600">
            <div>
              <div className="font-semibold text-teal-800">Quantum-Safe Verified (Ed25519 + ML-DSA-65)</div>
              <div className="font-mono">{inv.docSignatureId ?? "DRAFT"}</div>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qrDataUrl} alt="Verify QR" className="h-20 w-20" />
          </div>
        </div>
      </div>
    );
  }

  if (type === "lr") {
    const [lr] = await db
      .select()
      .from(modLogisticsLrs)
      .where(and(eq(modLogisticsLrs.id, id), eq(modLogisticsLrs.tenantId, ctx.tenantId)))
      .limit(1);
    if (!lr) notFound();
    const [consignor] = await db.select().from(coreParties).where(eq(coreParties.id, lr.consignorId)).limit(1);
    const [consignee] = await db.select().from(coreParties).where(eq(coreParties.id, lr.consigneeId)).limit(1);
    const copies = ["CONSIGNOR COPY", "CONSIGNEE COPY", "DRIVER / OFFICE COPY"];
    return (
      <div className="min-h-screen bg-slate-100 p-6 space-y-6">
        <div className="no-print mx-auto flex max-w-3xl justify-between">
          <Link href="/logistics" className="text-xs font-medium text-slate-600">← Back to Logistics</Link>
          <PrintTriggerButton />
        </div>
        {copies.map((copy, idx) => (
          <div key={copy} className={`print-sheet mx-auto max-w-3xl bg-white p-8 border border-slate-200 shadow ${idx < 2 ? "print-page-break" : ""}`}>
            <div className="flex justify-between border-b-2 border-teal-700 pb-3">
              <div>
                <h2 className="text-lg font-bold text-teal-800">{profile?.legalName}</h2>
                <p className="text-xs text-slate-500">{lr.originCity} → {lr.destinationCity}</p>
              </div>
              <div className="text-right">
                <span className="rounded bg-teal-700 px-2 py-0.5 text-[10px] font-bold text-white">{copy}</span>
                <div className="mt-1 font-mono font-bold">{lr.lrNumber}</div>
                <div className="text-xs">{lr.paymentType} • {formatDateShort(lr.lrDate)}</div>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-4 text-xs">
              <div><strong>Consignor:</strong> {consignor?.name}</div>
              <div><strong>Consignee:</strong> {consignee?.name}</div>
              <div><strong>Goods:</strong> {lr.descriptionOfGoods}</div>
              <div><strong>Packages / Wt:</strong> {lr.packagesCount} pkgs / {lr.chargedWeightKg} kg</div>
            </div>
            <div className="mt-4 text-right text-sm font-bold">Total Freight: {formatINR(lr.totalFreight)}</div>
          </div>
        ))}
      </div>
    );
  }

  notFound();
}
