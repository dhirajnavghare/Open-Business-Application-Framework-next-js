"use server";

import nodeCrypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, count, desc, eq, gte, inArray } from "drizzle-orm";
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
  modInventoryBatches,
  modInventoryGodowns,
  modInventoryMovements,
  modLogisticsLrs,
  tenantModules,
  tenantProfiles,
  tenantQuotas,
  tenants,
} from "@/db/schema";
import { hasRolePermission, requireActionContext } from "@/core/security/guard";
import { logger } from "@/lib/logger";
import { getActiveCustomFields } from "@/core/custom-fields/queries";
import { validateCustomFields } from "@/core/custom-fields/schema";
import { dispatchTenantWebhooks } from "@/core/webhooks/dispatcher";
import { getNextDocumentNumber } from "@/core/sequences/next-number";
import { emitHook } from "@/core/hooks/registry";
import {
  encryptFieldForTenant,
  sha3Hex,
  signCheckpointWithPlatform,
} from "@/core/crypto";
import { appendAuditLog, GENESIS_HASH } from "@/core/audit/chain";
import {
  addMoney,
  addQty,
  compareMoney,
  compareQty,
  formatScaled,
  mulQtyByRate,
  mulWeightKgByQuintalRate,
  parseScaled,
  percentOfMoney,
  splitGstHalf,
  subMoney,
  subQty,
  toMoneyString,
  toQtyString,
} from "@/lib/decimal";
import { isDuplicateKeyError } from "@/lib/db-errors";
import { maskSensitive } from "@/lib/utils";
import { todayIsoIst } from "@/lib/date-utils";
import { canonicalJson } from "@/lib/canonical-json";
import { parseBillingConfig } from "./config";

const uuidSchema = z.string().uuid();

const createPartySchema = z
  .object({
    partyType: z
      .enum(["CUSTOMER", "VENDOR", "PRINCIPAL", "BROKER", "CONSIGNEE", "TRANSPORTER", "STUDENT", "RESIDENT", "FARMER"])
      .default("CUSTOMER"),
    name: z.string().trim().min(2).max(180),
    phone: z.string().trim().max(32).optional().default(""),
    email: z.string().email().optional().or(z.literal("")),
    city: z.string().trim().max(100).optional().default(""),
    state: z.string().trim().max(100).optional().default("Maharashtra"),
    stateCode: z.string().trim().max(4).optional().default(""),
    address: z.string().trim().max(300).optional().default(""),
    gstin: z.string().trim().max(20).optional().default(""),
    pan: z.string().trim().max(16).optional().default(""),
    creditDays: z.coerce.number().int().min(0).max(365).default(30),
    customFields: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

const GSTIN_PREFIX_RE = /^([0-9]{2})[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export async function createPartyAction(raw: unknown) {
  const ctx = await requireActionContext({
    moduleKey: "billing",
    permission: "write",
    rateLimitBucket: "party:create",
    rateLimitMax: 60,
  });
  const input = createPartySchema.parse(raw);
  const cleanGstin = input.gstin.toUpperCase();
  const gstinMatch = GSTIN_PREFIX_RE.exec(cleanGstin);
  if (cleanGstin && !gstinMatch) {
    throw new Error("Invalid GSTIN format. Expected 15-character GSTIN.");
  }
  const derivedStateCode = gstinMatch?.[1] ?? (input.stateCode || "27");
  if (gstinMatch && input.stateCode && input.stateCode !== gstinMatch[1]) {
    throw new Error(`State code (${input.stateCode}) does not match GSTIN state prefix (${gstinMatch[1]}).`);
  }
  const id = nodeCrypto.randomUUID();

  await db.transaction(async (tx) => {
    const gstinEncrypted = cleanGstin
      ? await encryptFieldForTenant(
          cleanGstin,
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

    const customDefs = await getActiveCustomFields(ctx.tenantId, "party", tx);
    const customFieldsJson = validateCustomFields(customDefs, input.customFields);

    await tx.insert(coreParties).values({
      id,
      tenantId: ctx.tenantId,
      partyType: input.partyType,
      name: input.name,
      phone: input.phone || null,
      email: input.email || null,
      city: input.city || null,
      state: input.state || null,
      stateCode: derivedStateCode,
      address: input.address || null,
      gstinEncrypted,
      gstinMasked: cleanGstin ? maskSensitive(cleanGstin, 4) : null,
      panEncrypted,
      creditDays: input.creditDays,
      customFieldsJson,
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
    salePrice: z.coerce.number().min(0).max(100_000_000).default(0),
    purchasePrice: z.coerce.number().min(0).max(100_000_000).default(0),
    mrp: z.coerce.number().min(0).max(100_000_000).default(0),
    trackBatches: z.boolean().default(true),
    customFields: z.record(z.string(), z.unknown()).optional(),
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
  try {
    await db.transaction(async (tx) => {
      const customDefs = await getActiveCustomFields(ctx.tenantId, "catalog_item", tx);
      const customFieldsJson = validateCustomFields(customDefs, input.customFields);

      await tx.insert(coreCatalogItems).values({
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
        customFieldsJson,
        active: true,
      });
      await appendAuditLog(
        {
          tenantId: ctx.tenantId,
          actorUserId: ctx.userId,
          actorRole: ctx.tenantRole,
          action: "catalog.item_created",
          resourceType: "core_catalog_item",
          resourceId: id,
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
          payload: { sku: input.sku.toUpperCase(), name: input.name },
        },
        tx,
      );
    });
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw new Error(`An item with SKU "${input.sku.toUpperCase()}" already exists.`);
    }
    throw err;
  }
  revalidatePath("/billing");
  revalidatePath("/inventory");
  return { ok: true, id };
}

const invoiceLineSchema = z
  .object({
    itemId: z.string().uuid().optional().nullable(),
    batchId: z.string().uuid().optional().nullable(),
    godownId: z.string().uuid().optional().nullable(),
    description: z.string().min(1).max(240),
    hsnSac: z.string().max(16).optional().default(""),
    qty: z.coerce.number().min(0.0001).max(1_000_000),
    unit: z.string().max(24).default("PCS"),
    rate: z.coerce.number().min(0).max(100_000_000),
    taxRate: z.coerce.number().min(0).max(50).default(0),
  })
  .strict()
  .refine((l) => l.qty * l.rate <= 9_999_999_999.99, {
    message: "Line amount exceeds supported maximum.",
  });

const mandiSchema = z
  .object({
    commodity: z.string().min(1).max(120),
    bagsCount: z.coerce.number().int().min(0).max(100_000).default(0),
    grossWeightKg: z.coerce.number().positive().max(10_000_000),
    tareWeightKg: z.coerce.number().min(0).max(10_000_000).default(0),
    ratePerQuintal: z.coerce.number().positive().max(10_000_000),
    hamaliCharge: z.coerce.number().min(0).max(10_000_000).default(0),
    tulaiCharge: z.coerce.number().min(0).max(10_000_000).default(0),
    commissionPct: z.coerce.number().min(0).max(25).default(0),
  })
  .strict()
  .refine((m) => m.grossWeightKg > m.tareWeightKg, {
    message: "Gross weight must be strictly greater than tare weight.",
  })
  .refine((m) => ((m.grossWeightKg - m.tareWeightKg) / 100) * m.ratePerQuintal <= 9_999_999_999.99, {
    message: "Mandi settlement amount exceeds supported maximum.",
  });

const createInvoiceSchema = z
  .object({
    partyId: z.string().uuid(),
    invoiceType: z.enum(["TAX_INVOICE", "BILL_OF_SUPPLY", "PATTI", "FREIGHT_INVOICE"]).default("TAX_INVOICE"),
    printTemplate: z.enum(["a4_gst_invoice", "thermal_80mm", "a5_bilingual_patti", "lr_3copy_bilty"]).default("a4_gst_invoice"),
    isInterState: z.boolean().default(false),
    notes: z.string().max(500).optional().default(""),
    finalizeNow: z.boolean().default(false),
    idempotencyKey: z.string().min(8).max(128).optional(),
    lines: z.array(invoiceLineSchema).min(1).max(200),
    mandi: mandiSchema.optional(),
  })
  .strict()
  .refine(
    (inv) => (inv.invoiceType === "PATTI") === Boolean(inv.mandi),
    { message: "Mandi settlement details are required for PATTI invoices and only allowed for PATTI." },
  );

export async function createInvoiceAction(raw: unknown) {
  const ctx = await requireActionContext({
    moduleKey: "billing",
    permission: "write",
    rateLimitBucket: "invoice:create",
    rateLimitMax: 60,
  });
  const input = createInvoiceSchema.parse(raw);

  // Enforce strict RBAC: roles without `finalize` cannot bypass via `finalizeNow: true`
  if (input.finalizeNow && !hasRolePermission(ctx.tenantRole, "finalize")) {
    throw new Error(
      `Role "${ctx.tenantRole}" lacks permission to finalize invoices. Save as draft instead.`,
    );
  }

  const result = await db.transaction(async (tx) => {
    // Lock tenant row FIRST to serialize monthly invoice quota checks
    await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1).for("update");
    // Enforce monthly invoice quota from tenant_quotas
    const [quota] = await tx
      .select({ maxMonthlyInvoices: tenantQuotas.maxMonthlyInvoices })
      .from(tenantQuotas)
      .where(eq(tenantQuotas.tenantId, ctx.tenantId))
      .limit(1);
    const istToday = todayIsoIst();
    const monthStart = new Date(`${istToday.slice(0, 7)}-01T00:00:00+05:30`);
    const [monthCount] = await tx
      .select({ value: count() })
      .from(modBillingInvoices)
      .where(
        and(
          eq(modBillingInvoices.tenantId, ctx.tenantId),
          gte(modBillingInvoices.createdAt, monthStart),
        ),
      );
    const maxMonthly = quota?.maxMonthlyInvoices ?? 2000;
    if (Number(monthCount?.value ?? 0) >= maxMonthly) {
      throw new Error(`Monthly invoice limit (${maxMonthly}) reached for this workspace.`);
    }

    const [profile] = await tx
      .select()
      .from(tenantProfiles)
      .where(eq(tenantProfiles.tenantId, ctx.tenantId))
      .limit(1);

    const [billingMod] = await tx
      .select({ configJson: tenantModules.configJson })
      .from(tenantModules)
      .where(and(eq(tenantModules.tenantId, ctx.tenantId), eq(tenantModules.moduleKey, "billing")))
      .limit(1);
    const billingCfg = parseBillingConfig(billingMod?.configJson);

    if (input.mandi && !billingCfg.enableMandiPatti) {
      throw new Error("Mandi Patti sub-mode is disabled for this tenant.");
    }
    if (input.printTemplate === "thermal_80mm" && !billingCfg.enableThermal80mm) {
      throw new Error("80mm thermal receipts are disabled for this tenant.");
    }

    const [party] = await tx
      .select()
      .from(coreParties)
      .where(and(eq(coreParties.id, input.partyId), eq(coreParties.tenantId, ctx.tenantId)))
      .limit(1);
    if (!party || !party.active) throw new Error("Active party not found in current tenant.");

    const uniqueItemIds = Array.from(new Set(input.lines.map((l) => l.itemId).filter((v): v is string => Boolean(v))));
    const uniqueGodownIds = Array.from(new Set(input.lines.map((l) => l.godownId).filter((v): v is string => Boolean(v))));
    const uniqueBatchIds = Array.from(new Set(input.lines.map((l) => l.batchId).filter((v): v is string => Boolean(v))));

    // Idempotency replay protection (safe retries on flaky networks)
    if (input.idempotencyKey) {
      const [existingInv] = await tx
        .select({
          id: modBillingInvoices.id,
          invoiceNumber: modBillingInvoices.invoiceNumber,
          grandTotal: modBillingInvoices.grandTotal,
          docSignatureId: modBillingInvoices.docSignatureId,
        })
        .from(modBillingInvoices)
        .where(
          and(
            eq(modBillingInvoices.tenantId, ctx.tenantId),
            eq(modBillingInvoices.idempotencyKey, input.idempotencyKey),
          ),
        )
        .limit(1);
      if (existingInv) {
        return {
          ok: true,
          duplicate: true,
          invoiceId: existingInv.id,
          invoiceNumber: existingInv.invoiceNumber,
          grandTotal: existingInv.grandTotal,
          docSignatureId: existingInv.docSignatureId,
        };
      }
    }

    const itemHsnMap = new Map<string, string | null>();
    if (uniqueItemIds.length > 0) {
      const foundItems = await tx
        .select({ id: coreCatalogItems.id, active: coreCatalogItems.active, hsnSac: coreCatalogItems.hsnSac })
        .from(coreCatalogItems)
        .where(and(eq(coreCatalogItems.tenantId, ctx.tenantId), inArray(coreCatalogItems.id, uniqueItemIds)));
      if (foundItems.length !== uniqueItemIds.length || foundItems.some((i) => !i.active)) {
        throw new Error("One or more referenced catalog items are missing, inactive, or belong to another tenant.");
      }
      for (const fi of foundItems) {
        itemHsnMap.set(fi.id, fi.hsnSac);
      }
    }
    if (uniqueGodownIds.length > 0) {
      const foundGodowns = await tx
        .select({ id: modInventoryGodowns.id })
        .from(modInventoryGodowns)
        .where(and(eq(modInventoryGodowns.tenantId, ctx.tenantId), inArray(modInventoryGodowns.id, uniqueGodownIds)));
      if (foundGodowns.length !== uniqueGodownIds.length) {
        throw new Error("One or more referenced godowns do not belong to this tenant.");
      }
    }
    if (uniqueBatchIds.length > 0) {
      const foundBatches = await tx
        .select({ id: modInventoryBatches.id, itemId: modInventoryBatches.itemId })
        .from(modInventoryBatches)
        .where(and(eq(modInventoryBatches.tenantId, ctx.tenantId), inArray(modInventoryBatches.id, uniqueBatchIds)));
      if (foundBatches.length !== uniqueBatchIds.length) {
        throw new Error("One or more referenced batches do not belong to this tenant.");
      }
      const batchItemMap = new Map(foundBatches.map((b) => [b.id, b.itemId]));
      for (const l of input.lines) {
        if (l.batchId && l.itemId && batchItemMap.get(l.batchId) !== l.itemId) {
          throw new Error("Selected batch does not match the line item.");
        }
      }
    }

    const taxMode = profile?.taxMode ?? "GST";
    const seriesKey =
      input.invoiceType === "PATTI"
        ? "PATTI"
        : input.invoiceType === "FREIGHT_INVOICE"
          ? "FREIGHT_INVOICE"
          : "INVOICE";
    const invoiceNumber = await getNextDocumentNumber(ctx.tenantId, seriesKey, tx);
    const invoiceId = nodeCrypto.randomUUID();
    const issueDate = new Date();
    const creditDays = party.creditDays ?? billingCfg.defaultDueDays ?? 30;
    const dueDate = new Date(issueDate.getTime() + creditDays * 86_400_000);
    const useInterState = Boolean(input.isInterState && billingCfg.enableInterStateIgst);

    let subtotal = "0.00";
    let discountTotal = "0.00";
    let cgstTotal = "0.00";
    let sgstTotal = "0.00";
    let igstTotal = "0.00";
    let grandTotal = "0.00";
    let computedLines: Array<typeof modBillingInvoiceLines.$inferInsert> = [];
    let mandiRow: typeof modBillingMandiSettlements.$inferInsert | null = null;

    if (input.mandi) {
      // Exact BigInt Mandi Patti computation — zero phantom lines, zero bogus GST!
      const netWeightKg = subQty(input.mandi.grossWeightKg, input.mandi.tareWeightKg);
      if (compareQty(netWeightKg, "0.0000") <= 0) {
        throw new Error("Net weight must be greater than zero.");
      }
      const grossValue = mulWeightKgByQuintalRate(netWeightKg, input.mandi.ratePerQuintal);
      const commissionAmount = percentOfMoney(grossValue, input.mandi.commissionPct);
      const deductions = addMoney(
        addMoney(input.mandi.hamaliCharge, input.mandi.tulaiCharge),
        commissionAmount,
      );
      const netPayable = subMoney(grossValue, deductions);
      if (compareMoney(netPayable, "0.00") < 0) {
        throw new Error("Mandi deductions exceed gross commodity value.");
      }
      subtotal = grossValue;
      discountTotal = deductions;
      grandTotal = netPayable;
      const netWeightQtl = formatScaled((parseScaled(netWeightKg, 4) + 50n) / 100n, 4);
      computedLines = [
        {
          id: nodeCrypto.randomUUID(),
          tenantId: ctx.tenantId,
          invoiceId,
          itemId: null,
          batchId: null,
          godownId: null,
          description: `${input.mandi.commodity} (Net ${netWeightKg} kg @ ₹${toMoneyString(input.mandi.ratePerQuintal)}/qtl)`,
          hsnSac: null,
          qty: netWeightQtl,
          unit: "QTL",
          rate: toMoneyString(input.mandi.ratePerQuintal),
          discountAmount: deductions,
          taxRate: "0.00",
          cgstAmount: "0.00",
          sgstAmount: "0.00",
          igstAmount: "0.00",
          lineTotal: netPayable,
          sortOrder: 0,
        },
      ];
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
    } else {
      computedLines = input.lines.map((l, idx) => {
        const qtyStr = toQtyString(l.qty);
        const rateStr = toMoneyString(l.rate);
        const base = mulQtyByRate(qtyStr, rateStr);
        const effectiveTaxRate =
          taxMode === "GST" && input.invoiceType !== "BILL_OF_SUPPLY" ? l.taxRate : 0;
        let cgst = "0.00";
        let sgst = "0.00";
        let igst = "0.00";
        if (effectiveTaxRate > 0) {
          const totalTax = percentOfMoney(base, effectiveTaxRate);
          if (useInterState) {
            igst = totalTax;
          } else {
            const split = splitGstHalf(totalTax);
            cgst = split.cgst;
            sgst = split.sgst;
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
          hsnSac: l.hsnSac.trim() || (l.itemId ? itemHsnMap.get(l.itemId) ?? null : null),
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
      grandTotal = addMoney(addMoney(subtotal, cgstTotal), addMoney(sgstTotal, igstTotal));
    }

    await tx.insert(modBillingInvoices).values({
      id: invoiceId,
      tenantId: ctx.tenantId,
      invoiceNumber,
      invoiceType: input.invoiceType,
      partyId: party.id,
      issueDate,
      dueDate,
      taxMode: input.mandi ? "NON_GST" : taxMode,
      placeOfSupplyStateCode: party.stateCode ?? profile?.stateCode ?? "27",
      isInterState: useInterState ? 1 : 0,
      subtotal,
      discountTotal,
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
      idempotencyKey: input.idempotencyKey ?? null,
      createdBy: ctx.userId,
    });

    await tx.insert(modBillingInvoiceLines).values(computedLines);
    if (mandiRow) await tx.insert(modBillingMandiSettlements).values(mandiRow);

    await appendAuditLog(
      {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        actorRole: ctx.tenantRole,
        action: "invoice.created",
        resourceType: "mod_billing_invoice",
        resourceId: invoiceId,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        payload: { invoiceNumber, invoiceType: input.invoiceType, grandTotal },
      },
      tx,
    );

    let docSignatureId: string | null = null;
    if (input.finalizeNow) {
      docSignatureId = await finalizeInvoiceInsideTx(
        {
          tenantId: ctx.tenantId,
          invoiceId,
          issuerName: profile?.legalName ?? "OBAF Tenant",
          recipientName: party.name,
          autoDeductInventory: billingCfg.autoDeductInventoryOnFinalize,
          autoSignPqcQr: billingCfg.autoSignPqcQr,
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

  if (input.finalizeNow && !("duplicate" in result && result.duplicate)) {
    await dispatchTenantWebhooks({
      tenantId: ctx.tenantId,
      eventType: "invoice.finalized",
      payload: {
        invoiceId: result.invoiceId,
        invoiceNumber: result.invoiceNumber,
        grandTotal: result.grandTotal,
        docSignatureId: result.docSignatureId,
      },
    }).catch((err) => {
      logger.error({ err, tenantId: ctx.tenantId, invoiceId: result.invoiceId }, "Webhook dispatch failed after invoice.finalized");
    });
  }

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
    autoDeductInventory: boolean;
    autoSignPqcQr: boolean;
    actorUserId: string;
    actorRole: string;
    ipAddress: string | null;
    userAgent: string | null;
  },
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
): Promise<string | null> {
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

  // 1. Atomic transactional hook bus: respect tenant policy `autoDeductInventoryOnFinalize`
  if (params.autoDeductInventory) {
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
  }

  // 2. Lock parent party row before reading last ledger entry (eliminates createdAt tie/race!)
  await tx
    .select({ id: coreParties.id })
    .from(coreParties)
    .where(and(eq(coreParties.id, inv.partyId), eq(coreParties.tenantId, params.tenantId)))
    .limit(1)
    .for("update");

  const [lastLedger] = await tx
    .select({
      entryHash: coreLedgerEntries.entryHash,
      balanceAfter: coreLedgerEntries.balanceAfter,
      seqNo: coreLedgerEntries.seqNo,
    })
    .from(coreLedgerEntries)
    .where(and(eq(coreLedgerEntries.tenantId, params.tenantId), eq(coreLedgerEntries.partyId, inv.partyId)))
    .orderBy(desc(coreLedgerEntries.seqNo), desc(coreLedgerEntries.createdAt), desc(coreLedgerEntries.id))
    .limit(1);

  const prevHash = lastLedger?.entryHash ?? GENESIS_HASH;
  const nextSeqNo = (lastLedger?.seqNo ?? 0) + 1;
  // Mandi PATTI represents net payable TO the farmer (credit), whereas sales invoices are receivable (debit)
  const isPatti = inv.invoiceType === "PATTI";
  const debit = isPatti ? "0.00" : inv.grandTotal;
  const credit = isPatti ? inv.grandTotal : "0.00";
  const newBalance = isPatti
    ? subMoney(lastLedger?.balanceAfter ?? "0.00", inv.grandTotal)
    : addMoney(lastLedger?.balanceAfter ?? "0.00", inv.grandTotal);
  const now = new Date(Math.floor(Date.now()));
  const ledgerHash = sha3Hex(
    `${prevHash}||${params.tenantId}||${canonicalJson({
      credit,
      debit,
      entryType: "INVOICE",
      partyId: inv.partyId,
      refNumber: inv.invoiceNumber,
    })}||${now.toISOString()}`,
  );

  await tx.insert(coreLedgerEntries).values({
    id: nodeCrypto.randomUUID(),
    tenantId: params.tenantId,
    partyId: inv.partyId,
    entryType: "INVOICE",
    refModule: "billing",
    refId: inv.id,
    refNumber: inv.invoiceNumber,
    debit,
    credit,
    balanceAfter: newBalance,
    seqNo: nextSeqNo,
    entryDate: now,
    notes: `${inv.invoiceType} finalized`,
    prevHash,
    entryHash: ledgerHash,
    createdBy: params.actorUserId,
    createdAt: now,
  });

  // 3. Sign full document snapshot + issuedAt with Hybrid Ed25519 + ML-DSA-65 + SLH-DSA anchor
  let docId: string | null = null;
  if (params.autoSignPqcQr) {
    docId = `DOC-${nodeCrypto.randomBytes(8).toString("hex").toUpperCase()}`;
    const issuedAtIso = now.toISOString();
    const sigPayload = {
      currency: "INR",
      docId,
      docType: inv.invoiceType,
      issuedAt: issuedAtIso,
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
  }

  await tx
    .update(modBillingInvoices)
    .set({
      status: "FINALIZED",
      docSignatureId: docId,
      finalizedAt: now,
      updatedAt: now,
    })
    .where(eq(modBillingInvoices.id, inv.id));

  if (inv.invoiceType === "FREIGHT_INVOICE") {
    const cf = inv.customFieldsJson as Record<string, unknown> | null;
    const lrId = typeof cf?.lrId === "string" ? cf.lrId : null;
    if (lrId) {
      await tx
        .update(modLogisticsLrs)
        .set({ status: "BILLED", updatedAt: now })
        .where(
          and(
            eq(modLogisticsLrs.id, lrId),
            eq(modLogisticsLrs.tenantId, params.tenantId),
            eq(modLogisticsLrs.invoiceId, inv.id),
          ),
        );
    }
  }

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

export async function finalizeInvoiceAction(rawInvoiceId: string) {
  const ctx = await requireActionContext({
    moduleKey: "billing",
    permission: "finalize",
    rateLimitBucket: "invoice:finalize",
  });
  const invoiceId = uuidSchema.parse(rawInvoiceId);

  const finalized = await db.transaction(async (tx) => {
    await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1).for("update");
    const [inv] = await tx
      .select({
        partyId: modBillingInvoices.partyId,
        invoiceNumber: modBillingInvoices.invoiceNumber,
        grandTotal: modBillingInvoices.grandTotal,
      })
      .from(modBillingInvoices)
      .where(and(eq(modBillingInvoices.id, invoiceId), eq(modBillingInvoices.tenantId, ctx.tenantId)))
      .limit(1);
    if (!inv) throw new Error("Invoice not found.");

    const [billingMod] = await tx
      .select({ configJson: tenantModules.configJson })
      .from(tenantModules)
      .where(and(eq(tenantModules.tenantId, ctx.tenantId), eq(tenantModules.moduleKey, "billing")))
      .limit(1);
    const billingCfg = parseBillingConfig(billingMod?.configJson);

    const [profile] = await tx
      .select({ legalName: tenantProfiles.legalName })
      .from(tenantProfiles)
      .where(eq(tenantProfiles.tenantId, ctx.tenantId))
      .limit(1);
    const [party] = await tx
      .select({ name: coreParties.name })
      .from(coreParties)
      .where(and(eq(coreParties.id, inv.partyId), eq(coreParties.tenantId, ctx.tenantId)))
      .limit(1);

    const docSignatureId = await finalizeInvoiceInsideTx(
      {
        tenantId: ctx.tenantId,
        invoiceId,
        issuerName: profile?.legalName ?? "OBAF Tenant",
        recipientName: party?.name ?? "Customer",
        autoDeductInventory: billingCfg.autoDeductInventoryOnFinalize,
        autoSignPqcQr: billingCfg.autoSignPqcQr,
        actorUserId: ctx.userId,
        actorRole: ctx.tenantRole,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
    return { invoiceNumber: inv.invoiceNumber, grandTotal: inv.grandTotal, docSignatureId };
  });

  await dispatchTenantWebhooks({
    tenantId: ctx.tenantId,
    eventType: "invoice.finalized",
    payload: {
      invoiceId,
      invoiceNumber: finalized.invoiceNumber,
      grandTotal: finalized.grandTotal,
      docSignatureId: finalized.docSignatureId,
    },
  }).catch((err) => {
    logger.error({ err, tenantId: ctx.tenantId, invoiceId }, "Webhook dispatch failed after draft finalize");
  });

  revalidatePath("/billing");
  revalidatePath("/inventory");
  revalidatePath("/logistics");
  return { ok: true, docSignatureId: finalized.docSignatureId };
}

const recordPaymentSchema = z
  .object({
    invoiceId: z.string().uuid(),
    amount: z.coerce.number().min(0.01).max(100_000_000),
    mode: z.enum(["CASH", "UPI", "NEFT", "RTGS", "CHEQUE", "CARD"]).default("UPI"),
    referenceNo: z.string().max(120).optional().default(""),
    notes: z.string().max(400).optional().default(""),
    idempotencyKey: z.string().min(8).max(128).optional(),
  })
  .strict();

export async function recordPaymentAction(raw: unknown) {
  const ctx = await requireActionContext({
    moduleKey: "billing",
    permission: "write",
    rateLimitBucket: "payment:record",
  });
  const input = recordPaymentSchema.parse(raw);

  const res = await db.transaction(async (tx) => {
    await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1).for("update");
    const [inv] = await tx
      .select()
      .from(modBillingInvoices)
      .where(and(eq(modBillingInvoices.id, input.invoiceId), eq(modBillingInvoices.tenantId, ctx.tenantId)))
      .limit(1)
      .for("update");
    if (!inv) throw new Error("Invoice not found.");

    // Enforce state machine: never allow payment against DRAFT, CANCELLED, or already PAID invoices!
    if (inv.status === "DRAFT" || inv.status === "CANCELLED" || inv.status === "PAID") {
      throw new Error(`Cannot record payment against a ${inv.status} invoice.`);
    }

    const amt = toMoneyString(input.amount);
    if (compareMoney(amt, "0.00") <= 0) {
      throw new Error("Payment amount must be at least ₹0.01.");
    }
    if (input.idempotencyKey) {
      const [dupPay] = await tx
        .select({ id: modBillingPayments.id, paymentNumber: modBillingPayments.paymentNumber })
        .from(modBillingPayments)
        .where(
          and(
            eq(modBillingPayments.tenantId, ctx.tenantId),
            eq(modBillingPayments.idempotencyKey, input.idempotencyKey),
          ),
        )
        .limit(1);
      if (dupPay) {
        return { ok: true, duplicate: true, paymentId: dupPay.id, paymentNumber: dupPay.paymentNumber, status: inv.status };
      }
    }
    const newPaid = addMoney(inv.paidAmount, amt);
    if (compareMoney(newPaid, inv.grandTotal) > 0) {
      throw new Error(`Payment exceeds remaining balance on ${inv.invoiceNumber}.`);
    }

    const paymentNumber = await getNextDocumentNumber(ctx.tenantId, "PAYMENT", tx);
    const paymentId = nodeCrypto.randomUUID();
    const now = new Date(Math.floor(Date.now()));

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
      idempotencyKey: input.idempotencyKey ?? null,
      createdBy: ctx.userId,
    });

    const newStatus = compareMoney(newPaid, inv.grandTotal) >= 0 ? "PAID" : "PARTIAL";
    await tx
      .update(modBillingInvoices)
      .set({ paidAmount: newPaid, status: newStatus, updatedAt: now })
      .where(eq(modBillingInvoices.id, inv.id));

    await tx
      .select({ id: coreParties.id })
      .from(coreParties)
      .where(and(eq(coreParties.id, inv.partyId), eq(coreParties.tenantId, ctx.tenantId)))
      .limit(1)
      .for("update");

    const [lastLedger] = await tx
      .select({
        entryHash: coreLedgerEntries.entryHash,
        balanceAfter: coreLedgerEntries.balanceAfter,
        seqNo: coreLedgerEntries.seqNo,
      })
      .from(coreLedgerEntries)
      .where(and(eq(coreLedgerEntries.tenantId, ctx.tenantId), eq(coreLedgerEntries.partyId, inv.partyId)))
      .orderBy(desc(coreLedgerEntries.seqNo), desc(coreLedgerEntries.createdAt), desc(coreLedgerEntries.id))
      .limit(1);

    const prevHash = lastLedger?.entryHash ?? GENESIS_HASH;
    const nextSeqNo = (lastLedger?.seqNo ?? 0) + 1;
    // Payout against Mandi PATTI debits farmer payable; receipt against sales invoice credits receivable
    const isPatti = inv.invoiceType === "PATTI";
    const payDebit = isPatti ? amt : "0.00";
    const payCredit = isPatti ? "0.00" : amt;
    const balanceAfter = isPatti
      ? addMoney(lastLedger?.balanceAfter ?? "0.00", amt)
      : subMoney(lastLedger?.balanceAfter ?? "0.00", amt);
    const ledgerHash = sha3Hex(
      `${prevHash}||${ctx.tenantId}||${canonicalJson({
        credit: payCredit,
        debit: payDebit,
        entryType: "PAYMENT",
        partyId: inv.partyId,
        refNumber: paymentNumber,
      })}||${now.toISOString()}`,
    );

    await tx.insert(coreLedgerEntries).values({
      id: nodeCrypto.randomUUID(),
      tenantId: ctx.tenantId,
      partyId: inv.partyId,
      entryType: "PAYMENT",
      refModule: "billing",
      refId: paymentId,
      refNumber: paymentNumber,
      debit: payDebit,
      credit: payCredit,
      balanceAfter,
      seqNo: nextSeqNo,
      entryDate: now,
      notes: `${input.mode} payment against ${inv.invoiceNumber}`,
      prevHash,
      entryHash: ledgerHash,
      createdBy: ctx.userId,
      createdAt: now,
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
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        payload: { paymentNumber, invoiceNumber: inv.invoiceNumber, amount: amt, mode: input.mode },
      },
      tx,
    );

    return { ok: true, paymentId, paymentNumber, newStatus };
  });

  await dispatchTenantWebhooks({
    tenantId: ctx.tenantId,
    eventType: "payment.recorded",
    payload: {
      paymentId: res.paymentId,
      paymentNumber: res.paymentNumber,
      invoiceId: input.invoiceId,
      amount: toMoneyString(input.amount),
      mode: input.mode,
      newStatus: res.newStatus,
    },
  }).catch((err) => {
    logger.error({ err, tenantId: ctx.tenantId, paymentId: res.paymentId }, "Webhook dispatch failed after payment.recorded");
  });

  revalidatePath("/billing");
  revalidatePath("/recovery");
  return res;
}

const cancelInvoiceSchema = z
  .object({
    invoiceId: z.string().uuid(),
    reason: z.string().min(3).max(240).default("Cancelled by administrator"),
  })
  .strict();

export async function cancelInvoiceAction(raw: unknown) {
  const ctx = await requireActionContext({
    moduleKey: "billing",
    permission: "delete",
    rateLimitBucket: "invoice:cancel",
    rateLimitMax: 30,
  });
  const input = cancelInvoiceSchema.parse(raw);

  const res = await db.transaction(async (tx) => {
    await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1).for("update");
    const [inv] = await tx
      .select()
      .from(modBillingInvoices)
      .where(and(eq(modBillingInvoices.id, input.invoiceId), eq(modBillingInvoices.tenantId, ctx.tenantId)))
      .limit(1)
      .for("update");

    if (!inv) throw new Error("Invoice not found.");
    if (inv.status !== "DRAFT" && inv.status !== "FINALIZED") {
      throw new Error(`Only DRAFT or unpaid FINALIZED invoices can be cancelled (current status: "${inv.status}").`);
    }
    if (compareMoney(inv.paidAmount, "0.00") > 0) {
      throw new Error(
        `Cannot cancel ${inv.invoiceNumber} because payments (${inv.paidAmount}) have already been recorded.`,
      );
    }

    const now = new Date(Math.floor(Date.now()));
    const wasFinalized = inv.status === "FINALIZED";

    await tx
      .update(modBillingInvoices)
      .set({
        status: "CANCELLED",
        notes: [inv.notes, `CANCELLED: ${input.reason}`].filter(Boolean).join(" | ").slice(0, 500),
        updatedAt: now,
      })
      .where(and(eq(modBillingInvoices.id, inv.id), eq(modBillingInvoices.tenantId, ctx.tenantId)));

    // Restore any inventory stock deducted when this invoice was finalized
    let restoredMovements = 0;
    if (wasFinalized) {
      const deducted = await tx
        .select()
        .from(modInventoryMovements)
        .where(
          and(
            eq(modInventoryMovements.tenantId, ctx.tenantId),
            eq(modInventoryMovements.refModule, "billing"),
            eq(modInventoryMovements.refId, inv.id),
            eq(modInventoryMovements.movementType, "INVOICE_DEDUCT"),
          ),
        );
      for (const mv of deducted) {
        if (!mv.batchId) continue;
        const absQty = mv.qtyDelta.startsWith("-") ? mv.qtyDelta.slice(1) : mv.qtyDelta;
        if (compareQty(absQty, "0.0000") <= 0) continue;
        const [batch] = await tx
          .select()
          .from(modInventoryBatches)
          .where(and(eq(modInventoryBatches.id, mv.batchId), eq(modInventoryBatches.tenantId, ctx.tenantId)))
          .limit(1)
          .for("update");
        if (!batch) continue;
        const restoredBalance = addQty(batch.qtyAvailable, absQty);
        await tx
          .update(modInventoryBatches)
          .set({ qtyAvailable: restoredBalance, updatedAt: now })
          .where(eq(modInventoryBatches.id, batch.id));
        await tx.insert(modInventoryMovements).values({
          id: nodeCrypto.randomUUID(),
          tenantId: ctx.tenantId,
          movementType: "ADJUSTMENT",
          refNumber: inv.invoiceNumber,
          itemId: mv.itemId,
          batchId: mv.batchId,
          godownId: mv.godownId,
          qtyDelta: absQty,
          balanceAfter: restoredBalance,
          refModule: "billing",
          refId: inv.id,
          notes: `Stock restored on cancelling ${inv.invoiceNumber}`,
          createdBy: ctx.userId,
        });
        restoredMovements++;
      }
    }

    // Detach any LR linked to this invoice and revert BILLED -> POD_VERIFIED
    await tx
      .update(modLogisticsLrs)
      .set({ invoiceId: null, status: "POD_VERIFIED", updatedAt: now })
      .where(
        and(
          eq(modLogisticsLrs.tenantId, ctx.tenantId),
          eq(modLogisticsLrs.invoiceId, inv.id),
          eq(modLogisticsLrs.status, "BILLED"),
        ),
      );
    await tx
      .update(modLogisticsLrs)
      .set({ invoiceId: null, updatedAt: now })
      .where(and(eq(modLogisticsLrs.tenantId, ctx.tenantId), eq(modLogisticsLrs.invoiceId, inv.id)));

    if (inv.docSignatureId) {
      await tx
        .update(coreDocumentSignatures)
        .set({ revokedAt: now })
        .where(
          and(
            eq(coreDocumentSignatures.docId, inv.docSignatureId),
            eq(coreDocumentSignatures.tenantId, ctx.tenantId),
          ),
        );
    }

    if (wasFinalized) {
      await tx
        .select({ id: coreParties.id })
        .from(coreParties)
        .where(and(eq(coreParties.id, inv.partyId), eq(coreParties.tenantId, ctx.tenantId)))
        .limit(1)
        .for("update");

      const [lastLedger] = await tx
        .select({
          entryHash: coreLedgerEntries.entryHash,
          balanceAfter: coreLedgerEntries.balanceAfter,
          seqNo: coreLedgerEntries.seqNo,
        })
        .from(coreLedgerEntries)
        .where(and(eq(coreLedgerEntries.tenantId, ctx.tenantId), eq(coreLedgerEntries.partyId, inv.partyId)))
        .orderBy(desc(coreLedgerEntries.seqNo), desc(coreLedgerEntries.createdAt), desc(coreLedgerEntries.id))
        .limit(1);

      const prevHash = lastLedger?.entryHash ?? GENESIS_HASH;
      const nextSeqNo = (lastLedger?.seqNo ?? 0) + 1;
      const isPatti = inv.invoiceType === "PATTI";
      const revDebit = isPatti ? inv.grandTotal : "0.00";
      const revCredit = isPatti ? "0.00" : inv.grandTotal;
      const balanceAfter = isPatti
        ? addMoney(lastLedger?.balanceAfter ?? "0.00", inv.grandTotal)
        : subMoney(lastLedger?.balanceAfter ?? "0.00", inv.grandTotal);
      const ledgerHash = sha3Hex(
        `${prevHash}||${ctx.tenantId}||${canonicalJson({
          credit: revCredit,
          debit: revDebit,
          entryType: "ADJUSTMENT",
          partyId: inv.partyId,
          refNumber: inv.invoiceNumber,
        })}||${now.toISOString()}`,
      );

      await tx.insert(coreLedgerEntries).values({
        id: nodeCrypto.randomUUID(),
        tenantId: ctx.tenantId,
        partyId: inv.partyId,
        entryType: "ADJUSTMENT",
        refModule: "billing",
        refId: inv.id,
        refNumber: inv.invoiceNumber,
        debit: revDebit,
        credit: revCredit,
        balanceAfter,
        seqNo: nextSeqNo,
        entryDate: now,
        notes: `Reversal for cancelled invoice: ${input.reason}`.slice(0, 240),
        prevHash,
        entryHash: ledgerHash,
        createdBy: ctx.userId,
        createdAt: now,
      });
    }

    await appendAuditLog(
      {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        actorRole: ctx.tenantRole,
        action: "invoice.cancelled",
        resourceType: "mod_billing_invoice",
        resourceId: inv.id,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        payload: {
          invoiceNumber: inv.invoiceNumber,
          previousStatus: inv.status,
          docSignatureRevoked: Boolean(inv.docSignatureId),
          restoredMovements,
          reason: input.reason,
        },
      },
      tx,
    );

    return { ok: true, invoiceNumber: inv.invoiceNumber, wasFinalized, restoredMovements };
  });

  revalidatePath("/billing");
  revalidatePath("/inventory");
  revalidatePath("/logistics");
  revalidatePath("/recovery");
  revalidatePath("/dashboard");
  return res;
}

const updateDraftInvoiceSchema = z
  .object({
    invoiceId: z.string().uuid(),
    taxMode: z.enum(["GST", "NON_GST", "COMPOSITION"]).optional(),
    isInterState: z.boolean().optional(),
    notes: z.string().max(500).optional(),
    taxRate: z.coerce.number().min(0).max(50).optional(),
    hsnSac: z.string().trim().max(16).optional(),
  })
  .strict();

/**
 * Updates tax mode, inter-state flag, default line tax rate/HSN, or notes on a DRAFT invoice
 * (e.g. reviewing auto-drafted TBB freight invoices before finalizing).
 */
export async function updateDraftInvoiceAction(raw: unknown) {
  const ctx = await requireActionContext({
    moduleKey: "billing",
    permission: "write",
    rateLimitBucket: "invoice:update-draft",
  });
  const input = updateDraftInvoiceSchema.parse(raw);

  await db.transaction(async (tx) => {
    await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1).for("update");
    const [inv] = await tx
      .select()
      .from(modBillingInvoices)
      .where(and(eq(modBillingInvoices.id, input.invoiceId), eq(modBillingInvoices.tenantId, ctx.tenantId)))
      .limit(1)
      .for("update");
    if (!inv) throw new Error("Invoice not found.");
    if (inv.status !== "DRAFT") {
      throw new Error(`Only DRAFT invoices can be edited (current status: ${inv.status}).`);
    }

    const nextTaxMode = input.taxMode ?? (inv.taxMode as "GST" | "NON_GST" | "COMPOSITION");
    const nextInterState = input.isInterState !== undefined ? input.isInterState : Boolean(inv.isInterState);
    const lines = await tx
      .select()
      .from(modBillingInvoiceLines)
      .where(and(eq(modBillingInvoiceLines.invoiceId, inv.id), eq(modBillingInvoiceLines.tenantId, ctx.tenantId)));

    let subtotal = "0.00";
    let cgstTotal = "0.00";
    let sgstTotal = "0.00";
    let igstTotal = "0.00";
    const now = new Date();

    for (const l of lines) {
      const base = mulQtyByRate(l.qty, l.rate);
      const effectiveRate =
        nextTaxMode === "GST" && inv.invoiceType !== "BILL_OF_SUPPLY" && inv.invoiceType !== "PATTI"
          ? (input.taxRate ?? Number(l.taxRate))
          : 0;
      let cgst = "0.00";
      let sgst = "0.00";
      let igst = "0.00";
      if (effectiveRate > 0) {
        const totalTax = percentOfMoney(base, effectiveRate);
        if (nextInterState) {
          igst = totalTax;
        } else {
          const split = splitGstHalf(totalTax);
          cgst = split.cgst;
          sgst = split.sgst;
        }
      }
      const lineTotal = addMoney(addMoney(base, cgst), addMoney(sgst, igst));
      subtotal = addMoney(subtotal, base);
      cgstTotal = addMoney(cgstTotal, cgst);
      sgstTotal = addMoney(sgstTotal, sgst);
      igstTotal = addMoney(igstTotal, igst);

      await tx
        .update(modBillingInvoiceLines)
        .set({
          hsnSac: input.hsnSac !== undefined ? input.hsnSac || null : l.hsnSac,
          taxRate: toMoneyString(effectiveRate),
          cgstAmount: cgst,
          sgstAmount: sgst,
          igstAmount: igst,
          lineTotal,
        })
        .where(eq(modBillingInvoiceLines.id, l.id));
    }

    const grandTotal =
      inv.invoiceType === "PATTI"
        ? inv.grandTotal
        : addMoney(addMoney(subtotal, cgstTotal), addMoney(sgstTotal, igstTotal));

    await tx
      .update(modBillingInvoices)
      .set({
        taxMode: nextTaxMode,
        isInterState: nextInterState ? 1 : 0,
        ...(inv.invoiceType !== "PATTI"
          ? { subtotal, cgstTotal, sgstTotal, igstTotal, grandTotal }
          : {}),
        ...(input.notes !== undefined ? { notes: input.notes || null } : {}),
        updatedAt: now,
      })
      .where(eq(modBillingInvoices.id, inv.id));

    await appendAuditLog(
      {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        actorRole: ctx.tenantRole,
        action: "invoice.draft_updated",
        resourceType: "mod_billing_invoice",
        resourceId: inv.id,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        payload: { invoiceNumber: inv.invoiceNumber, taxMode: nextTaxMode, isInterState: nextInterState, grandTotal },
      },
      tx,
    );
  });

  revalidatePath("/billing");
  return { ok: true };
}

/**
 * Creates a fresh draft FREIGHT_INVOICE for a POD_VERIFIED TBB LR whose previous draft was cancelled.
 */
export async function createFreightInvoiceFromLrAction(rawLrId: string) {
  const ctx = await requireActionContext({
    moduleKey: "billing",
    permission: "write",
    rateLimitBucket: "invoice:from-lr",
  });
  const lrId = uuidSchema.parse(rawLrId);

  const res = await db.transaction(async (tx) => {
    await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1).for("update");
    const [lr] = await tx
      .select()
      .from(modLogisticsLrs)
      .where(and(eq(modLogisticsLrs.id, lrId), eq(modLogisticsLrs.tenantId, ctx.tenantId)))
      .limit(1)
      .for("update");
    if (!lr) throw new Error("LR not found.");
    if (lr.paymentType !== "TBB") throw new Error("Only TBB consignments generate freight invoices.");
    if (lr.status !== "POD_VERIFIED") throw new Error(`LR must be POD_VERIFIED (current: ${lr.status}).`);
    if (lr.invoiceId) throw new Error("LR is already linked to an invoice.");

    const invoiceNumber = await getNextDocumentNumber(ctx.tenantId, "FREIGHT_INVOICE", tx);
    const invoiceId = nodeCrypto.randomUUID();
    const issueDate = new Date();
    const dueDate = new Date(issueDate.getTime() + 15 * 86_400_000);

    await tx.insert(modBillingInvoices).values({
      id: invoiceId,
      tenantId: ctx.tenantId,
      invoiceNumber,
      invoiceType: "FREIGHT_INVOICE",
      partyId: lr.consignorId,
      issueDate,
      dueDate,
      taxMode: "NON_GST",
      subtotal: lr.totalFreight,
      grandTotal: lr.totalFreight,
      status: "DRAFT",
      printTemplate: "a4_gst_invoice",
      customFieldsJson: { lrId: lr.id, lrNumber: lr.lrNumber },
      notes: `Freight invoice drafted from ${lr.lrNumber} (review GST/RCM before finalizing)`,
      createdBy: ctx.userId,
    });

    await tx.insert(modBillingInvoiceLines).values({
      id: nodeCrypto.randomUUID(),
      tenantId: ctx.tenantId,
      invoiceId,
      description: `Freight Charges — ${lr.lrNumber} (${lr.descriptionOfGoods})`,
      hsnSac: "996511",
      qty: "1.0000",
      unit: "TRIP",
      rate: lr.totalFreight,
      lineTotal: lr.totalFreight,
      sortOrder: 0,
    });

    await tx
      .update(modLogisticsLrs)
      .set({ invoiceId, updatedAt: issueDate })
      .where(and(eq(modLogisticsLrs.id, lr.id), eq(modLogisticsLrs.tenantId, ctx.tenantId)));

    await appendAuditLog(
      {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        actorRole: ctx.tenantRole,
        action: "invoice.created",
        resourceType: "mod_billing_invoice",
        resourceId: invoiceId,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        payload: { invoiceNumber, invoiceType: "FREIGHT_INVOICE", lrNumber: lr.lrNumber, grandTotal: lr.totalFreight },
      },
      tx,
    );

    return { ok: true, invoiceId, invoiceNumber };
  });

  revalidatePath("/billing");
  revalidatePath("/logistics");
  return res;
}
