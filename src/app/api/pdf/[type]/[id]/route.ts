import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  coreDocumentSignatures,
  coreParties,
  modBillingInvoiceLines,
  modBillingInvoices,
  modBillingMandiSettlements,
  modLogisticsLrs,
  tenantProfiles,
} from "@/db/schema";
import { requireActionContext } from "@/core/security/guard";
import {
  renderInvoicePdfBuffer,
  renderLr3CopyPdfBuffer,
  type PdfTemplateType,
} from "@/core/pdf/templates";
import { formatDateShort } from "@/lib/utils";
import { getEnv } from "@/lib/env";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ type: string; id: string }> },
) {
  try {
    const { type, id } = await context.params;
    const env = getEnv();
    const templateParam = (request.nextUrl.searchParams.get("template") ?? "a4_gst_invoice") as PdfTemplateType;

    if (type === "invoice") {
      const ctx = await requireActionContext({
        moduleKey: "billing",
        permission: "read",
        allowPortal: true,
        rateLimitBucket: "pdf:invoice",
        rateLimitMax: 40,
      });
      const [inv] = await db
        .select()
        .from(modBillingInvoices)
        .where(and(eq(modBillingInvoices.id, id), eq(modBillingInvoices.tenantId, ctx.tenantId)))
        .limit(1);
      if (!inv) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });

      const [profile] = await db
        .select()
        .from(tenantProfiles)
        .where(eq(tenantProfiles.tenantId, ctx.tenantId))
        .limit(1);
      const [party] = await db
        .select()
        .from(coreParties)
        .where(eq(coreParties.id, inv.partyId))
        .limit(1);
      const lines = await db
        .select()
        .from(modBillingInvoiceLines)
        .where(eq(modBillingInvoiceLines.invoiceId, inv.id));
      const [mandi] = await db
        .select()
        .from(modBillingMandiSettlements)
        .where(eq(modBillingMandiSettlements.invoiceId, inv.id))
        .limit(1);
      const [sig] = inv.docSignatureId
        ? await db
            .select()
            .from(coreDocumentSignatures)
            .where(eq(coreDocumentSignatures.docId, inv.docSignatureId))
            .limit(1)
        : [];

      const docId = inv.docSignatureId ?? "DRAFT";
      const pdf = await renderInvoicePdfBuffer({
        docId,
        verifyUrl: `${env.APP_URL}/verify/${docId}`,
        template: templateParam || (inv.printTemplate as PdfTemplateType),
        tenantName: profile?.tradeName ?? profile?.legalName ?? "OBAF Tenant",
        tenantLegalName: profile?.legalName ?? "OBAF Tenant",
        tenantAddress: [profile?.addressLine, profile?.city, profile?.state, profile?.pincode].filter(Boolean).join(", "),
        tenantGstin: profile?.gstinMasked ?? null,
        tenantPhone: profile?.phone ?? null,
        upiVpa: profile?.upiVpa ?? null,
        invoiceNumber: inv.invoiceNumber,
        invoiceType: inv.invoiceType,
        taxMode: inv.taxMode,
        issueDate: formatDateShort(inv.issueDate),
        dueDate: inv.dueDate ? formatDateShort(inv.dueDate) : null,
        partyName: party?.name ?? "Customer",
        partyAddress: [party?.address, party?.city, party?.state].filter(Boolean).join(", "),
        partyGstin: party?.gstinMasked ?? null,
        partyPhone: party?.phone ?? null,
        subtotal: inv.subtotal,
        discountTotal: inv.discountTotal,
        cgstTotal: inv.cgstTotal,
        sgstTotal: inv.sgstTotal,
        igstTotal: inv.igstTotal,
        roundOff: inv.roundOff,
        grandTotal: inv.grandTotal,
        paidAmount: inv.paidAmount,
        notes: inv.notes,
        lines: lines.map((l) => ({
          description: l.description,
          hsnSac: l.hsnSac,
          qty: l.qty,
          unit: l.unit,
          rate: l.rate,
          taxRate: l.taxRate,
          lineTotal: l.lineTotal,
        })),
        mandi: mandi
          ? {
              commodity: mandi.commodity,
              bagsCount: mandi.bagsCount,
              grossWeightKg: mandi.grossWeightKg,
              tareWeightKg: mandi.tareWeightKg,
              netWeightKg: mandi.netWeightKg,
              ratePerQuintal: mandi.ratePerQuintal,
              grossValue: mandi.grossValue,
              hamaliCharge: mandi.hamaliCharge,
              tulaiCharge: mandi.tulaiCharge,
              commissionPct: mandi.commissionPct,
              commissionAmount: mandi.commissionAmount,
              netPayable: mandi.netPayable,
            }
          : null,
        sigFingerprint: sig?.canonicalPayloadHash.slice(0, 16) ?? "unsigned-draft",
      });

      return new NextResponse(new Uint8Array(pdf), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `inline; filename="${inv.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf"`,
          "Cache-Control": "no-store",
        },
      });
    }

    if (type === "lr") {
      const ctx = await requireActionContext({
        moduleKey: "logistics_lr",
        permission: "read",
        allowPortal: true,
        rateLimitBucket: "pdf:lr",
        rateLimitMax: 40,
      });
      const [lr] = await db
        .select()
        .from(modLogisticsLrs)
        .where(and(eq(modLogisticsLrs.id, id), eq(modLogisticsLrs.tenantId, ctx.tenantId)))
        .limit(1);
      if (!lr) return NextResponse.json({ error: "LR not found" }, { status: 404 });

      const [profile] = await db.select().from(tenantProfiles).where(eq(tenantProfiles.tenantId, ctx.tenantId)).limit(1);
      const [consignor] = await db.select().from(coreParties).where(eq(coreParties.id, lr.consignorId)).limit(1);
      const [consignee] = await db.select().from(coreParties).where(eq(coreParties.id, lr.consigneeId)).limit(1);
      const [sig] = lr.docSignatureId
        ? await db.select().from(coreDocumentSignatures).where(eq(coreDocumentSignatures.docId, lr.docSignatureId)).limit(1)
        : [];
      const docId = lr.docSignatureId ?? "DRAFT";

      const pdf = await renderLr3CopyPdfBuffer({
        docId,
        verifyUrl: `${env.APP_URL}/verify/${docId}`,
        tenantName: profile?.legalName ?? "OBAF Transport",
        tenantAddress: [profile?.addressLine, profile?.city, profile?.state].filter(Boolean).join(", "),
        tenantPhone: profile?.phone ?? null,
        lrNumber: lr.lrNumber,
        lrDate: formatDateShort(lr.lrDate),
        originCity: lr.originCity,
        destinationCity: lr.destinationCity,
        paymentType: lr.paymentType,
        consignorName: consignor?.name ?? "Consignor",
        consigneeName: consignee?.name ?? "Consignee",
        descriptionOfGoods: lr.descriptionOfGoods,
        packagesCount: lr.packagesCount,
        actualWeightKg: lr.actualWeightKg,
        chargedWeightKg: lr.chargedWeightKg,
        freightAmount: lr.freightAmount,
        hamaliAmount: lr.hamaliAmount,
        docketCharge: lr.docketCharge,
        totalFreight: lr.totalFreight,
        sigFingerprint: sig?.canonicalPayloadHash.slice(0, 16) ?? "unsigned",
      });

      return new NextResponse(new Uint8Array(pdf), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `inline; filename="${lr.lrNumber.replace(/[^a-zA-Z0-9_-]/g, "_")}-3copy.pdf"`,
          "Cache-Control": "no-store",
        },
      });
    }

    return NextResponse.json({ error: "Unsupported PDF type" }, { status: 400 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to generate PDF";
    const status = typeof (err as { statusCode?: number }).statusCode === "number"
      ? (err as { statusCode: number }).statusCode
      : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}
