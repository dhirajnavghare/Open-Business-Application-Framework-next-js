import nodeCrypto from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { db, type DbOrTx } from "@/db";
import {
  coreCatalogItems,
  coreParties,
  modBillingInvoiceLines,
  modBillingInvoices,
  modBillingMandiSettlements,
  modBillingPayments,
} from "@/db/schema";
import { registerHook } from "@/core/hooks/registry";
import { getNextDocumentNumber } from "@/core/sequences/next-number";

export function registerBillingHooks() {
  // When Logistics verifies a POD and Billing is enabled for that tenant,
  // automatically draft a freight invoice inside the exact same InnoDB transaction.
  registerHook("pod.verified", "billing", "billing:draft-freight-invoice-on-pod", async (payload, tx) => {
    const invoiceNumber = await getNextDocumentNumber(payload.tenantId, "INVOICE", tx, {
      prefix: "FRT",
    });
    const invoiceId = nodeCrypto.randomUUID();
    const issueDate = new Date();
    const dueDate = new Date(issueDate.getTime() + 15 * 24 * 60 * 60 * 1000);

    await tx.insert(modBillingInvoices).values({
      id: invoiceId,
      tenantId: payload.tenantId,
      invoiceNumber,
      invoiceType: "FREIGHT_INVOICE",
      partyId: payload.consignorId,
      issueDate,
      dueDate,
      taxMode: "NON_GST",
      subtotal: payload.totalFreight,
      grandTotal: payload.totalFreight,
      status: "DRAFT",
      printTemplate: "a4_gst_invoice",
      customFieldsJson: { lrId: payload.lrId, lrNumber: payload.lrNumber },
      notes: `Auto-drafted from verified POD for ${payload.lrNumber}`,
      createdBy: payload.actorUserId,
    });

    await tx.insert(modBillingInvoiceLines).values({
      id: nodeCrypto.randomUUID(),
      tenantId: payload.tenantId,
      invoiceId,
      description: `Freight Charges — ${payload.lrNumber} (${payload.description})`,
      qty: "1.0000",
      unit: "TRIP",
      rate: payload.totalFreight,
      lineTotal: payload.totalFreight,
      sortOrder: 0,
    });
  });
}

export async function getBillingWorkspaceData(tenantId: string, conn: DbOrTx = db) {
  const invoices = await conn
    .select({
      id: modBillingInvoices.id,
      invoiceNumber: modBillingInvoices.invoiceNumber,
      invoiceType: modBillingInvoices.invoiceType,
      partyId: modBillingInvoices.partyId,
      partyName: coreParties.name,
      issueDate: modBillingInvoices.issueDate,
      dueDate: modBillingInvoices.dueDate,
      subtotal: modBillingInvoices.subtotal,
      cgstTotal: modBillingInvoices.cgstTotal,
      sgstTotal: modBillingInvoices.sgstTotal,
      igstTotal: modBillingInvoices.igstTotal,
      grandTotal: modBillingInvoices.grandTotal,
      paidAmount: modBillingInvoices.paidAmount,
      status: modBillingInvoices.status,
      printTemplate: modBillingInvoices.printTemplate,
      docSignatureId: modBillingInvoices.docSignatureId,
    })
    .from(modBillingInvoices)
    .innerJoin(coreParties, eq(modBillingInvoices.partyId, coreParties.id))
    .where(eq(modBillingInvoices.tenantId, tenantId))
    .orderBy(desc(modBillingInvoices.createdAt))
    .limit(100);

  const parties = await conn
    .select({
      id: coreParties.id,
      name: coreParties.name,
      partyType: coreParties.partyType,
      city: coreParties.city,
      stateCode: coreParties.stateCode,
      phone: coreParties.phone,
      gstinMasked: coreParties.gstinMasked,
    })
    .from(coreParties)
    .where(and(eq(coreParties.tenantId, tenantId), eq(coreParties.active, true)))
    .orderBy(coreParties.name);

  const items = await conn
    .select({
      id: coreCatalogItems.id,
      sku: coreCatalogItems.sku,
      name: coreCatalogItems.name,
      unit: coreCatalogItems.unit,
      hsnSac: coreCatalogItems.hsnSac,
      taxRate: coreCatalogItems.taxRate,
      salePrice: coreCatalogItems.salePrice,
      trackBatches: coreCatalogItems.trackBatches,
    })
    .from(coreCatalogItems)
    .where(and(eq(coreCatalogItems.tenantId, tenantId), eq(coreCatalogItems.active, true)))
    .orderBy(coreCatalogItems.name);

  const payments = await conn
    .select({
      id: modBillingPayments.id,
      paymentNumber: modBillingPayments.paymentNumber,
      invoiceId: modBillingPayments.invoiceId,
      partyName: coreParties.name,
      amount: modBillingPayments.amount,
      mode: modBillingPayments.mode,
      referenceNo: modBillingPayments.referenceNo,
      paymentDate: modBillingPayments.paymentDate,
    })
    .from(modBillingPayments)
    .innerJoin(coreParties, eq(modBillingPayments.partyId, coreParties.id))
    .where(eq(modBillingPayments.tenantId, tenantId))
    .orderBy(desc(modBillingPayments.paymentDate))
    .limit(50);

  const settlements = await conn
    .select({
      id: modBillingMandiSettlements.id,
      invoiceId: modBillingMandiSettlements.invoiceId,
      commodity: modBillingMandiSettlements.commodity,
      bagsCount: modBillingMandiSettlements.bagsCount,
      netWeightKg: modBillingMandiSettlements.netWeightKg,
      ratePerQuintal: modBillingMandiSettlements.ratePerQuintal,
      netPayable: modBillingMandiSettlements.netPayable,
      partyName: coreParties.name,
    })
    .from(modBillingMandiSettlements)
    .innerJoin(coreParties, eq(modBillingMandiSettlements.partyId, coreParties.id))
    .where(eq(modBillingMandiSettlements.tenantId, tenantId))
    .orderBy(desc(modBillingMandiSettlements.createdAt))
    .limit(30);

  return { invoices, parties, items, payments, settlements };
}
