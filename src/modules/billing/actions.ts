"use server";

import nodeCrypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  coreCatalogItems,
  coreDocumentSignatures,
  coreLedgerEntries,
  coreParties,
  modBillingInvoiceLines,
  modBillingInvoices,
  modBillingMandiSettlements,
  modBillingPayments,
  tenantProfiles,
} from "@/db/schema";
import { requireActionContext } from "@/core/security/guard";
import { getNextDocumentNumber } from "@/core/sequences/next-number";
import { emitHook } from "@/core/hooks/registry";
import {
  encryptFieldForTenant,
  sha3Hex,
  signCheckpointWithPlatform,
} from "@/core/crypto";
import { appendAuditLog, GENESIS_HASH } from "@/core/audit/chain";
import { ensureAllModuleHooksRegistered } from "@/core/hooks/bootstrap";
import {
  addMoney,
  compareMoney,
  mulQtyByRate,
  percentOfMoney,
  subMoney,
  subQty,
  toMoneyString,
  toQtyString,
} from "@/lib/decimal";
import { maskSensitive } from "@/lib/utils";
import { canonicalJson } from "@/lib/canonical-json";

const createPartySchema = z
  .object({
    partyType: z
      .enum(["CUSTOMER", "VENDOR", "PRINCIPAL", "BROKER", "CONSIGNEE", "TRANSPORTER", "STUDENT", "RESIDENT", "FARMER"])
      .default("CUSTOMER"),
    name: z.string().min(2).max(180),
    phone: z.string().max(32).optional().default(""),
    email: z.string().email().optional().or(z.literal("")),
    city: z.string().max(100).optional().default(""),
    state: z.string().max(100).optional().default("Maharashtra"),
    stateCode: z.string().max(4).optional().default("27"),
    address: z.string().max(300).optional().default(""),
    gstin: z.string().max(20).optional().default(""),
    pan: z.string().max(16).optional().default(""),
    creditDays: z.coerce.number().int().min(0).max(365).default(30),
  })
  .strict();

export async function createPartyAction(raw: unknown) {
  const ctx = await requireActionContext({
    moduleKey: "billing",
    permission: "write",
    rateLimitBucket: "party:create",
    rateLimitMax: 60,
  });
  const input = createPartySchema.parse(raw);
  const id = nodeCrypto.randomUUID();

  await db.transaction(async (tx) => {
    const gstinEncrypted = input.gstin
      ? await encryptFieldForTenant(
          input.gstin.toUpperCase(),
          { tenantId: ctx.tenantId, tableName: "core_parties", recordId: id, columnName: "gstin_encrypted" },
          tx,
        )
      : null;
    const panEncrypted = input.pan
      ? await encryptFieldForTenant(
          input.pan.toUpperCase(),
          { tenantId: ctx.tenantId, tableName: "core_parties", recordId: id, columnName: "pan_encrypted" },
          tx,
        )
      : null;

    await tx.insert(coreParties).values({
      id,
      tenantId: ctx.tenantId,
      partyType: input.partyType,
      name: input.name,
      phone: input.phone || null,
      email: input.email || null,
      city: input.city || null,
      state: input.state || null,
      stateCode: input.stateCode || null,
      address: input.address || null,
      gstinEncrypted,
      gstinMasked: input.gstin ? maskSensitive(input.gstin.toUpperCase(), 4) : null,
      panEncrypted,
      creditDays: input.creditDays,
      customFieldsJson: {},
      active: true,
    });

    await appendAuditLog(
      {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        actorRole: ctx.tenantRole,
        action: "party.created",
        resourceType: "core_party",
        resourceId: id,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        payload: { name: input.name, partyType: input.partyType },
      },
      tx,
    );
  });

  revalidatePath("/billing");
  return { ok: true, id };
}

const createCatalogItemSchema = z
  .object({
    sku: z.string().min(1).max(64),
    name: z.string().min(2).max(180),
    category: z.string().max(80).optional().default("General"),
    unit: z.string().min(1).max(24).default("PCS"),
    hsnSac: z.string().max(16).optional().default(""),
    taxRate: z.coerce.number().min(0).max(50).default(18),
    salePrice: z.coerce.number().min(0).default(0),
    purchasePrice: z.coerce.number().min(0).default(0),
    mrp: z.coerce.number().min(0).default(0),
    trackBatches: z.boolean().default(true),
  })
  .strict();

export async function createCatalogItemAction(raw: unknown) {
  const ctx = await requireActionContext({
    moduleKey: "billing",
    permission: "write",
    rateLimitBucket: "item:create",
  });
  const input = createCatalogItemSchema.parse(raw);
  const id = nodeCrypto.randomUUID();
  await db.insert(coreCatalogItems).values({
    id,
    tenantId: ctx.tenantId,
    sku: input.sku.toUpperCase(),
    name: input.name,
    category: input.category || null,
    unit: input.unit.toUpperCase(),
    hsnSac: input.hsnSac || null,
    taxRate: toMoneyString(input.taxRate),
    salePrice: toMoneyString(input.salePrice),
    purchasePrice: toMoneyString(input.purchasePrice),
    mrp: toMoneyString(input.mrp),
    trackBatches: input.trackBatches,
    customFieldsJson: {},
    active: true,
  });
  revalidatePath("/billing");
  revalidatePath("/inventory");
  return { ok: true, id };
}

const createInvoiceSchema = z
  .object({
    partyId: z.string().uuid(),
    invoiceType: z.enum(["TAX_INVOICE", "BILL_OF_SUPPLY", "PATTI", "FREIGHT_INVOICE"]).default("TAX_INVOICE"),
    printTemplate: z.enum(["a4_gst_invoice", "thermal_80mm", "a5_bilingual_patti", "lr_3copy_bilty"]).default("a4_gst_invoice"),
    isInterState: z.boolean().default(false),
    notes: z.string().max(500).optional().default(""),
    finalizeNow: z.boolean().default(true),
    lines: z
      .array(
        z.object({
          itemId: z.string().uuid().optional().nullable(),
          batchId: z.string().uuid().optional().nullable(),
          godownId: z.string().uuid().optional().nullable(),
          description: z.string().min(1).max(240),
          hsnSac: z.string().max(16).optional().default(""),
          qty: z.coerce.number().positive(),
          unit: z.string().max(24).default("PCS"),
          rate: z.coerce.number().min(0),
          taxRate: z.coerce.number().min(0).max(50).default(0),
        }),
      )
      .min(1),
    mandi: z
      .object({
        commodity: z.string().min(1).max(120),
        bagsCount: z.coerce.number().int().min(0).default(0),
        grossWeightKg: z.coerce.number().positive(),
        tareWeightKg: z.coerce.number().min(0).default(0),
        ratePerQuintal: z.coerce.number().positive(),
        hamaliCharge: z.coerce.number().min(0).default(0),
        tulaiCharge: z.coerce.number().min(0).default(0),
        commissionPct: z.coerce.number().min(0).max(25).default(0),
      })
      .optional(),
  })
  .strict();

export async function createInvoiceAction(raw: unknown) {
  ensureAllModuleHooksRegistered();
  const ctx = await requireActionContext({
    moduleKey: "billing",
    permission: "write",
    rateLimitBucket: "invoice:create",
    rateLimitMax: 60,
  });
  const input = createInvoiceSchema.parse(raw);

  const result = await db.transaction(async (tx) => {
    const [profile] = await tx
      .select()
      .from(tenantProfiles)
      .where(eq(tenantProfiles.tenantId, ctx.tenantId))
      .limit(1);

    const [party] = await tx
      .select()
      .from(coreParties)
      .where(and(eq(coreParties.id, input.partyId), eq(coreParties.tenantId, ctx.tenantId)))
      .limit(1);

    if (!party) throw new Error("Party not found in current tenant.");

    const taxMode = profile?.taxMode ?? "GST";
    const seriesKey = input.invoiceType === "PATTI" ? "PATTI" : "INVOICE";
    const invoiceNumber = await getNextDocumentNumber(ctx.tenantId, seriesKey, tx);
    const invoiceId = nodeCrypto.randomUUID();
    const issueDate = new Date();
    const dueDate = new Date(issueDate.getTime() + (party.creditDays || 30) * 86_400_000);

    let subtotal = "0.00";
    let cgstTotal = "0.00";
    let sgstTotal = "0.00";
    let igstTotal = "0.00";

    const computedLines = input.lines.map((l, idx) => {
      const qtyStr = toQtyString(l.qty);
      const rateStr = toMoneyString(l.rate);
      const base = mulQtyByRate(qtyStr, rateStr);
      const effectiveTaxRate = taxMode === "GST" ? l.taxRate : 0;
      let cgst = "0.00";
      let sgst = "0.00";
      let igst = "0.00";
      if (effectiveTaxRate > 0) {
        if (input.isInterState) {
          igst = percentOfMoney(base, effectiveTaxRate);
        } else {
          const half = effectiveTaxRate / 2;
          cgst = percentOfMoney(base, half);
          sgst = percentOfMoney(base, half);
        }
      }
      const lineTotal = addMoney(addMoney(base, cgst), addMoney(sgst, igst));
      subtotal = addMoney(subtotal, base);
      cgstTotal = addMoney(cgstTotal, cgst);
      sgstTotal = addMoney(sgstTotal, sgst);
      igstTotal = addMoney(igstTotal, igst);

      return {
        id: nodeCrypto.randomUUID(),
        tenantId: ctx.tenantId,
        invoiceId,
        itemId: l.itemId ?? null,
        batchId: l.batchId ?? null,
        godownId: l.godownId ?? null,
        description: l.description,
        hsnSac: l.hsnSac || null,
        qty: qtyStr,
        unit: l.unit,
        rate: rateStr,
        discountAmount: "0.00",
        taxRate: toMoneyString(effectiveTaxRate),
        cgstAmount: cgst,
        sgstAmount: sgst,
        igstAmount: igst,
        lineTotal,
        sortOrder: idx,
      };
    });

    let grandTotal = addMoney(addMoney(subtotal, cgstTotal), addMoney(sgstTotal, igstTotal));
    let mandiRow: typeof modBillingMandiSettlements.$inferInsert | null = null;

    if (input.mandi) {
      const netWeightKg = subQty(input.mandi.grossWeightKg, input.mandi.tareWeightKg);
      const quintals = Number(netWeightKg) / 100;
      const grossValue = mulQtyByRate(toQtyString(quintals), toMoneyString(input.mandi.ratePerQuintal));
      const commissionAmount = percentOfMoney(grossValue, input.mandi.commissionPct);
      const deductions = addMoney(
        addMoney(input.mandi.hamaliCharge, input.mandi.tulaiCharge),
        commissionAmount,
      );
      const netPayable = subMoney(grossValue, deductions);
      subtotal = grossValue;
      grandTotal = netPayable;
      mandiRow = {
        id: nodeCrypto.randomUUID(),
        tenantId: ctx.tenantId,
        invoiceId,
        partyId: party.id,
        commodity: input.mandi.commodity,
        bagsCount: input.mandi.bagsCount,
        grossWeightKg: toQtyString(input.mandi.grossWeightKg),
        tareWeightKg: toQtyString(input.mandi.tareWeightKg),
        netWeightKg,
        ratePerQuintal: toMoneyString(input.mandi.ratePerQuintal),
        grossValue,
        hamaliCharge: toMoneyString(input.mandi.hamaliCharge),
        tulaiCharge: toMoneyString(input.mandi.tulaiCharge),
        commissionPct: toMoneyString(input.mandi.commissionPct),
        commissionAmount,
        netPayable,
      };
    }

    await tx.insert(modBillingInvoices).values({
      id: invoiceId,
      tenantId: ctx.tenantId,
      invoiceNumber,
      invoiceType: input.invoiceType,
      partyId: party.id,
      issueDate,
      dueDate,
      taxMode,
      placeOfSupplyStateCode: party.stateCode ?? profile?.stateCode ?? "27",
      isInterState: input.isInterState ? 1 : 0,
      subtotal,
      discountTotal: "0.00",
      cgstTotal,
      sgstTotal,
      igstTotal,
      roundOff: "0.00",
      grandTotal,
      paidAmount: "0.00",
      status: "DRAFT",
      printTemplate: input.printTemplate,
      customFieldsJson: {},
      notes: input.notes || null,
      createdBy: ctx.userId,
    });

    await tx.insert(modBillingInvoiceLines).values(computedLines);
    if (mandiRow) await tx.insert(modBillingMandiSettlements).values(mandiRow);

    let docSignatureId: string | null = null;
    if (input.finalizeNow) {
      docSignatureId = await finalizeInvoiceInsideTx(
        {
          tenantId: ctx.tenantId,
          invoiceId,
          issuerName: profile?.legalName ?? "OBAF Tenant",
          recipientName: party.name,
          actorUserId: ctx.userId,
          actorRole: ctx.tenantRole,
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
        },
        tx,
      );
    }

    return { ok: true, invoiceId, invoiceNumber, grandTotal, docSignatureId };
  });

  revalidatePath("/billing");
  revalidatePath("/inventory");
  revalidatePath("/dashboard");
  return result;
}

async function finalizeInvoiceInsideTx(
  params: {
    tenantId: string;
    invoiceId: string;
    issuerName: string;
    recipientName: string;
    actorUserId: string;
    actorRole: string;
    ipAddress: string | null;
    userAgent: string | null;
  },
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
): Promise<string> {
  const [inv] = await tx
    .select()
    .from(modBillingInvoices)
    .where(and(eq(modBillingInvoices.id, params.invoiceId), eq(modBillingInvoices.tenantId, params.tenantId)))
    .limit(1)
    .for("update");

  if (!inv) throw new Error("Invoice not found.");
  if (inv.status !== "DRAFT") {
    throw new Error(`Invoice ${inv.invoiceNumber} is already ${inv.status}.`);
  }

  const lines = await tx
    .select()
    .from(modBillingInvoiceLines)
    .where(and(eq(modBillingInvoiceLines.invoiceId, inv.id), eq(modBillingInvoiceLines.tenantId, params.tenantId)));

  // 1. Atomic transactional hook bus: if `inventory` is enabled for this tenant,
  //    stock batch deduction executes inside THIS exact InnoDB transaction!
  await emitHook(
    "invoice.finalized",
    {
      tenantId: params.tenantId,
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      partyId: inv.partyId,
      grandTotal: inv.grandTotal,
      lines: lines.map((l) => ({
        itemId: l.itemId,
        batchId: l.batchId,
        godownId: l.godownId,
        qty: l.qty,
        description: l.description,
      })),
      actorUserId: params.actorUserId,
    },
    tx,
  );

  // 2. Append SHA3-256 hash-chained ledger entry
  const [lastLedger] = await tx
    .select({ entryHash: coreLedgerEntries.entryHash, balanceAfter: coreLedgerEntries.balanceAfter })
    .from(coreLedgerEntries)
    .where(and(eq(coreLedgerEntries.tenantId, params.tenantId), eq(coreLedgerEntries.partyId, inv.partyId)))
    .orderBy(desc(coreLedgerEntries.createdAt))
    .limit(1)
    .for("update");

  const prevHash = lastLedger?.entryHash ?? GENESIS_HASH;
  const newBalance = addMoney(lastLedger?.balanceAfter ?? "0.00", inv.grandTotal);
  const now = new Date();
  const ledgerHash = sha3Hex(
    `${prevHash}||${params.tenantId}||${canonicalJson({ refNumber: inv.invoiceNumber, debit: inv.grandTotal, partyId: inv.partyId })}||${now.toISOString()}`,
  );

  await tx.insert(coreLedgerEntries).values({
    id: nodeCrypto.randomUUID(),
    tenantId: params.tenantId,
    partyId: inv.partyId,
    entryType: "INVOICE",
    refModule: "billing",
    refId: inv.id,
    refNumber: inv.invoiceNumber,
    debit: inv.grandTotal,
    credit: "0.00",
    balanceAfter: newBalance,
    entryDate: now,
    notes: `${inv.invoiceType} finalized`,
    prevHash,
    entryHash: ledgerHash,
    createdBy: params.actorUserId,
  });

  // 3. Sign document verification record with Hybrid Ed25519 + ML-DSA-65 + SLH-DSA anchor
  const docId = `DOC-${nodeCrypto.randomBytes(8).toString("hex").toUpperCase()}`;
  const sigPayload = {
    currency: "INR",
    docId,
    docType: inv.invoiceType,
    issuerName: params.issuerName,
    recipientName: params.recipientName,
    refId: inv.id,
    refNumber: inv.invoiceNumber,
    tenantId: params.tenantId,
    totalAmount: inv.grandTotal,
  };
  const { payloadHash, signatureHybrid, anchorSlh } = signCheckpointWithPlatform(sigPayload);

  await tx.insert(coreDocumentSignatures).values({
    id: nodeCrypto.randomUUID(),
    tenantId: params.tenantId,
    docId,
    docType: inv.invoiceType,
    refNumber: inv.invoiceNumber,
    refId: inv.id,
    issuerName: params.issuerName,
    recipientName: params.recipientName,
    totalAmount: inv.grandTotal,
    currency: "INR",
    issuedAt: now,
    canonicalPayloadHash: payloadHash,
    signatureHybridJson: signatureHybrid as unknown as Record<string, unknown>,
    anchorSlhJson: anchorSlh as unknown as Record<string, unknown>,
    keyId: signatureHybrid.kid,
  });

  await tx
    .update(modBillingInvoices)
    .set({
      status: "FINALIZED",
      docSignatureId: docId,
      finalizedAt: now,
      updatedAt: now,
    })
    .where(eq(modBillingInvoices.id, inv.id));

  await appendAuditLog(
    {
      tenantId: params.tenantId,
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      action: "invoice.finalized",
      resourceType: "mod_billing_invoice",
      resourceId: inv.id,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      payload: { invoiceNumber: inv.invoiceNumber, grandTotal: inv.grandTotal, docId },
    },
    tx,
  );

  return docId;
}

export async function finalizeInvoiceAction(invoiceId: string) {
  ensureAllModuleHooksRegistered();
  const ctx = await requireActionContext({
    moduleKey: "billing",
    permission: "finalize",
    rateLimitBucket: "invoice:finalize",
  });

  const docId = await db.transaction(async (tx) => {
    const [inv] = await tx
      .select({ partyId: modBillingInvoices.partyId })
      .from(modBillingInvoices)
      .where(and(eq(modBillingInvoices.id, invoiceId), eq(modBillingInvoices.tenantId, ctx.tenantId)))
      .limit(1);
    if (!inv) throw new Error("Invoice not found.");
    const [profile] = await tx
      .select({ legalName: tenantProfiles.legalName })
      .from(tenantProfiles)
      .where(eq(tenantProfiles.tenantId, ctx.tenantId))
      .limit(1);
    const [party] = await tx
      .select({ name: coreParties.name })
      .from(coreParties)
      .where(eq(coreParties.id, inv.partyId))
      .limit(1);

    return finalizeInvoiceInsideTx(
      {
        tenantId: ctx.tenantId,
        invoiceId,
        issuerName: profile?.legalName ?? "OBAF Tenant",
        recipientName: party?.name ?? "Customer",
        actorUserId: ctx.userId,
        actorRole: ctx.tenantRole,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });

  revalidatePath("/billing");
  revalidatePath("/inventory");
  return { ok: true, docSignatureId: docId };
}

const recordPaymentSchema = z
  .object({
    invoiceId: z.string().uuid(),
    amount: z.coerce.number().positive(),
    mode: z.enum(["CASH", "UPI", "NEFT", "RTGS", "CHEQUE", "CARD"]).default("UPI"),
    referenceNo: z.string().max(120).optional().default(""),
    notes: z.string().max(400).optional().default(""),
  })
  .strict();

export async function recordPaymentAction(raw: unknown) {
  ensureAllModuleHooksRegistered();
  const ctx = await requireActionContext({
    moduleKey: "billing",
    permission: "write",
    rateLimitBucket: "payment:record",
  });
  const input = recordPaymentSchema.parse(raw);

  const res = await db.transaction(async (tx) => {
    const [inv] = await tx
      .select()
      .from(modBillingInvoices)
      .where(and(eq(modBillingInvoices.id, input.invoiceId), eq(modBillingInvoices.tenantId, ctx.tenantId)))
      .limit(1)
      .for("update");
    if (!inv) throw new Error("Invoice not found.");

    const amt = toMoneyString(input.amount);
    const newPaid = addMoney(inv.paidAmount, amt);
    if (compareMoney(newPaid, inv.grandTotal) > 0) {
      throw new Error(`Payment exceeds remaining balance on ${inv.invoiceNumber}.`);
    }

    const paymentNumber = await getNextDocumentNumber(ctx.tenantId, "PAYMENT", tx);
    const paymentId = nodeCrypto.randomUUID();
    const now = new Date();

    await tx.insert(modBillingPayments).values({
      id: paymentId,
      tenantId: ctx.tenantId,
      paymentNumber,
      invoiceId: inv.id,
      partyId: inv.partyId,
      amount: amt,
      mode: input.mode,
      referenceNo: input.referenceNo || null,
      paymentDate: now,
      notes: input.notes || null,
      createdBy: ctx.userId,
    });

    const newStatus = compareMoney(newPaid, inv.grandTotal) >= 0 ? "PAID" : "PARTIAL";
    await tx
      .update(modBillingInvoices)
      .set({ paidAmount: newPaid, status: newStatus, updatedAt: now })
      .where(eq(modBillingInvoices.id, inv.id));

    const [lastLedger] = await tx
      .select({ entryHash: coreLedgerEntries.entryHash, balanceAfter: coreLedgerEntries.balanceAfter })
      .from(coreLedgerEntries)
      .where(and(eq(coreLedgerEntries.tenantId, ctx.tenantId), eq(coreLedgerEntries.partyId, inv.partyId)))
      .orderBy(desc(coreLedgerEntries.createdAt))
      .limit(1)
      .for("update");

    const prevHash = lastLedger?.entryHash ?? GENESIS_HASH;
    const balanceAfter = subMoney(lastLedger?.balanceAfter ?? "0.00", amt);
    await tx.insert(coreLedgerEntries).values({
      id: nodeCrypto.randomUUID(),
      tenantId: ctx.tenantId,
      partyId: inv.partyId,
      entryType: "PAYMENT",
      refModule: "billing",
      refId: paymentId,
      refNumber: paymentNumber,
      debit: "0.00",
      credit: amt,
      balanceAfter,
      entryDate: now,
      notes: `${input.mode} payment against ${inv.invoiceNumber}`,
      prevHash,
      entryHash: sha3Hex(`${prevHash}||${ctx.tenantId}||${paymentNumber}||${amt}||${now.toISOString()}`),
      createdBy: ctx.userId,
    });

    await emitHook(
      "payment.recorded",
      {
        tenantId: ctx.tenantId,
        paymentId,
        paymentNumber,
        invoiceId: inv.id,
        partyId: inv.partyId,
        amount: amt,
        actorUserId: ctx.userId,
      },
      tx,
    );

    await appendAuditLog(
      {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        actorRole: ctx.tenantRole,
        action: "payment.recorded",
        resourceType: "mod_billing_payment",
        resourceId: paymentId,
        payload: { paymentNumber, invoiceNumber: inv.invoiceNumber, amount: amt, mode: input.mode },
      },
      tx,
    );

    return { ok: true, paymentId, paymentNumber, newStatus };
  });

  revalidatePath("/billing");
  revalidatePath("/recovery");
  return res;
}
