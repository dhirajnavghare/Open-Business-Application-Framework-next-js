import { NextResponse, type NextRequest } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  coreDocumentSignatures,
  coreParties,
  modBillingInvoiceLines,
  modBillingInvoices,
  modBillingMandiSettlements,
  modLogisticsLrs,
  tenantModules,
  tenantProfiles,
} from "@/db/schema";
import { decryptFieldForTenant } from "@/core/crypto";
import { ObafGuardError, requireActionContext } from "@/core/security/guard";
import {
  renderInvoicePdfBuffer,
  renderLr3CopyPdfBuffer,
  type PdfTemplateType,
} from "@/core/pdf/templates";
import { parsePortalConfig } from "@/modules/client_portal/config";
import { formatDateShort } from "@/lib/utils";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";

const templateSchema = z.enum([
  "a4_gst_invoice",
  "thermal_80mm",
  "a5_bilingual_patti",
  "lr_3copy_bilty",
]);

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ type: string; id: string }> },
) {
  try {
    const { type, id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json({ error: "Invalid document ID" }, { status: 400 });
    }
    const env = getEnv();
    const appOrigin = env.APP_URL.replace(/\/+$/, "");
    const rawTpl = request.nextUrl.searchParams.get("template");
    const parsedTpl = rawTpl ? templateSchema.safeParse(rawTpl) : null;
    if (rawTpl && !parsedTpl?.success) {
      return NextResponse.json({ error: "Invalid PDF template" }, { status: 400 });
    }

    if (type === "invoice") {
      const ctx = await requireActionContext({
        moduleKey: "billing",
        permission: "read",
        allowPortal: true,
        rateLimitBucket: "pdf:invoice",
        rateLimitMax: 40,
      });

      if (ctx.portalScope) {
        const [portalMod] = await db
          .select({ configJson: tenantModules.configJson })
          .from(tenantModules)
          .where(and(eq(tenantModules.tenantId, ctx.tenantId), eq(tenantModules.moduleKey, "client_portal")))
          .limit(1);
        const portalCfg = parsePortalConfig(portalMod?.configJson);
        if (!ctx.portalScope.canViewBilling || !portalCfg.allowInvoicePdfDownload) {
          return NextResponse.json({ error: "PDF download disabled for portal account" }, { status: 403 });
        }
      }

      const [inv] = await db
        .select()
        .from(modBillingInvoices)
        .where(and(eq(modBillingInvoices.id, id), eq(modBillingInvoices.tenantId, ctx.tenantId)))
        .limit(1);
      if (!inv) return NextResponse.json({ error: "Invoice not found" }, { status: 404 });

      // Portal client ownership check: strictly their own finalized/non-cancelled invoices
      if (
        ctx.portalScope &&
        (inv.partyId !== ctx.portalScope.partyId || inv.status === "DRAFT" || inv.status === "CANCELLED")
      ) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }

      const [profile] = await db
        .select()
        .from(tenantProfiles)
        .where(eq(tenantProfiles.tenantId, ctx.tenantId))
        .limit(1);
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
      const [sig] = inv.docSignatureId
        ? await db
            .select()
            .from(coreDocumentSignatures)
            .where(
              and(
                eq(coreDocumentSignatures.docId, inv.docSignatureId),
                eq(coreDocumentSignatures.tenantId, ctx.tenantId),
              ),
            )
            .limit(1)
        : [];

      const docId = inv.docSignatureId ?? "DRAFT";
      const effectiveTemplate: PdfTemplateType =
        parsedTpl?.success && parsedTpl.data
          ? parsedTpl.data
          : templateSchema.safeParse(inv.printTemplate).success
            ? (inv.printTemplate as PdfTemplateType)
            : "a4_gst_invoice";

      if (effectiveTemplate === "thermal_80mm") {
        const [billingMod] = await db
          .select({ configJson: tenantModules.configJson })
          .from(tenantModules)
          .where(and(eq(tenantModules.tenantId, ctx.tenantId), eq(tenantModules.moduleKey, "billing")))
          .limit(1);
        const billingCfg = billingMod?.configJson as { enableThermal80mm?: boolean } | null;
        if (billingCfg?.enableThermal80mm === false) {
          return NextResponse.json({ error: "Thermal 80mm template is disabled for this workspace" }, { status: 403 });
        }
      }

      const isCancelled = inv.status === "CANCELLED" || Boolean(sig?.revokedAt);
      const isSigned = !isCancelled && Boolean(inv.docSignatureId && sig);

      // GST Rule 46 compliance: print full decrypted GSTINs on finalized tax invoices (masked on unsigned drafts)
      const printFullGstin = !isCancelled && inv.status !== "DRAFT";
      let tenantGstinDisplay = profile?.gstinMasked ?? null;
      let partyGstinDisplay = party?.gstinMasked ?? null;
      if (printFullGstin && profile?.gstinEncrypted) {
        tenantGstinDisplay =
          (await decryptFieldForTenant(profile.gstinEncrypted, {
            tenantId: ctx.tenantId,
            tableName: "tenant_profiles",
            recordId: ctx.tenantId,
            columnName: "gstin_encrypted",
          })) ?? tenantGstinDisplay;
      }
      if (printFullGstin && party?.gstinEncrypted) {
        partyGstinDisplay =
          (await decryptFieldForTenant(party.gstinEncrypted, {
            tenantId: ctx.tenantId,
            tableName: "core_parties",
            recordId: party.id,
            columnName: "gstin_encrypted",
          })) ?? partyGstinDisplay;
      }

      const pdf = await renderInvoicePdfBuffer({
        docId,
        verifyUrl: inv.docSignatureId ? `${appOrigin}/verify/${inv.docSignatureId}` : `${appOrigin}/billing`,
        template: effectiveTemplate,
        status: isCancelled ? "CANCELLED" : inv.status,
        isSigned,
        tenantName: profile?.tradeName ?? profile?.legalName ?? "OBAF Tenant",
        tenantLegalName: profile?.legalName ?? "OBAF Tenant",
        tenantAddress: [profile?.addressLine, profile?.city, profile?.state, profile?.pincode].filter(Boolean).join(", "),
        tenantGstin: tenantGstinDisplay,
        tenantPhone: profile?.phone ?? null,
        upiVpa: profile?.upiVpa ?? null,
        invoiceNumber: inv.invoiceNumber,
        invoiceType: inv.invoiceType,
        taxMode: inv.taxMode,
        issueDate: formatDateShort(inv.issueDate),
        dueDate: inv.dueDate ? formatDateShort(inv.dueDate) : null,
        partyName: party?.name ?? "Customer",
        partyAddress: [party?.address, party?.city, party?.state].filter(Boolean).join(", "),
        partyGstin: partyGstinDisplay,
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
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "no-store, private",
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

      if (ctx.portalScope) {
        const [portalMod] = await db
          .select({ configJson: tenantModules.configJson })
          .from(tenantModules)
          .where(and(eq(tenantModules.tenantId, ctx.tenantId), eq(tenantModules.moduleKey, "client_portal")))
          .limit(1);
        const portalCfg = parsePortalConfig(portalMod?.configJson);
        if (!ctx.portalScope.canViewLogistics || !portalCfg.allowPodTrackingView) {
          return NextResponse.json({ error: "LR access disabled for portal account" }, { status: 403 });
        }
      }

      const [lr] = await db
        .select()
        .from(modLogisticsLrs)
        .where(and(eq(modLogisticsLrs.id, id), eq(modLogisticsLrs.tenantId, ctx.tenantId)))
        .limit(1);
      if (!lr) return NextResponse.json({ error: "LR not found" }, { status: 404 });

      if (
        ctx.portalScope &&
        ((lr.consignorId !== ctx.portalScope.partyId && lr.consigneeId !== ctx.portalScope.partyId) ||
          lr.status === "CANCELLED")
      ) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }

      const [profile] = await db.select().from(tenantProfiles).where(eq(tenantProfiles.tenantId, ctx.tenantId)).limit(1);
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
      const [sig] = lr.docSignatureId
        ? await db
            .select()
            .from(coreDocumentSignatures)
            .where(
              and(
                eq(coreDocumentSignatures.docId, lr.docSignatureId),
                eq(coreDocumentSignatures.tenantId, ctx.tenantId),
              ),
            )
            .limit(1)
        : [];
      const docId = lr.docSignatureId ?? "DRAFT";

      const isCancelled = lr.status === "CANCELLED" || Boolean(sig?.revokedAt);
      const isSigned = !isCancelled && Boolean(lr.docSignatureId && sig);

      const pdf = await renderLr3CopyPdfBuffer({
        docId,
        verifyUrl: lr.docSignatureId ? `${appOrigin}/verify/${lr.docSignatureId}` : `${appOrigin}/logistics`,
        status: isCancelled ? "CANCELLED" : lr.status,
        isSigned,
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
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "no-store, private",
        },
      });
    }

    return NextResponse.json({ error: "Unsupported PDF type" }, { status: 400 });
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof ObafGuardError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    logger.error({ err }, "PDF generation failed");
    return NextResponse.json({ error: "Failed to generate PDF document" }, { status: 500 });
  }
}
