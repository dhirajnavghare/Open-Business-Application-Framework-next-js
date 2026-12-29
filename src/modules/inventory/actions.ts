"use server";

import nodeCrypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  coreCatalogItems,
  coreParties,
  modInventoryBatches,
  modInventoryGodowns,
  modInventoryHamaliLogs,
  modInventoryMovements,
  tenantModules,
  tenants,
} from "@/db/schema";
import { requireActionContext } from "@/core/security/guard";
import { getNextDocumentNumber } from "@/core/sequences/next-number";
import { appendAuditLog } from "@/core/audit/chain";
import { addQty, compareQty, mulQtyByRate, subQty, toMoneyString, toQtyString } from "@/lib/decimal";
import { isDuplicateKeyError } from "@/lib/db-errors";
import { parseCsvObjects } from "@/lib/csv";
import { isValidIsoDate, todayIsoIst } from "@/lib/date-utils";
import { parseInventoryConfig } from "./config";

const createGodownSchema = z
  .object({
    code: z.string().min(1).max(32),
    name: z.string().min(2).max(140),
    city: z.string().max(100).optional().default(""),
    address: z.string().max(300).optional().default(""),
    capacityPallets: z.coerce.number().int().min(0).max(1_000_000).default(100),
  })
  .strict();

export async function createGodownAction(raw: unknown) {
  const ctx = await requireActionContext({
    moduleKey: "inventory",
    permission: "write",
    rateLimitBucket: "godown:create",
  });
  const input = createGodownSchema.parse(raw);
  const id = nodeCrypto.randomUUID();
  try {
    await db.transaction(async (tx) => {
      await tx.insert(modInventoryGodowns).values({
        id,
        tenantId: ctx.tenantId,
        code: input.code.toUpperCase(),
        name: input.name,
        city: input.city || null,
        address: input.address || null,
        capacityPallets: input.capacityPallets,
        active: true,
      });
      await appendAuditLog(
        {
          tenantId: ctx.tenantId,
          actorUserId: ctx.userId,
          actorRole: ctx.tenantRole,
          action: "inventory.godown_created",
          resourceType: "mod_inventory_godown",
          resourceId: id,
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
          payload: { code: input.code.toUpperCase(), name: input.name },
        },
        tx,
      );
    });
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw new Error(`A godown with code "${input.code.toUpperCase()}" already exists.`);
    }
    throw err;
  }
  revalidatePath("/inventory");
  return { ok: true, id };
}

const grnInwardSchema = z
  .object({
    itemId: z.string().uuid(),
    godownId: z.string().uuid(),
    partyId: z.string().uuid().optional().nullable(),
    batchNumber: z.string().min(1).max(64),
    expiryDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Expiry date must be YYYY-MM-DD")
      .refine(isValidIsoDate, "Expiry date is not a valid calendar date")
      .optional()
      .or(z.literal("")),
    qty: z.coerce.number().min(0.0001).max(1_000_000),
    unitCost: z.coerce.number().min(0).max(100_000_000).optional(),
    mrp: z.coerce.number().min(0).max(100_000_000).optional(),
    notes: z.string().max(400).optional().default(""),
  })
  .strict();

export async function recordGrnInwardAction(raw: unknown) {
  const ctx = await requireActionContext({
    moduleKey: "inventory",
    permission: "write",
    rateLimitBucket: "inventory:grn",
  });
  const input = grnInwardSchema.parse(raw);

  const result = await db.transaction(async (tx) => {
    // Verify all active foreign keys belong strictly to ctx.tenantId
    const [item] = await tx
      .select({ id: coreCatalogItems.id, active: coreCatalogItems.active })
      .from(coreCatalogItems)
      .where(and(eq(coreCatalogItems.id, input.itemId), eq(coreCatalogItems.tenantId, ctx.tenantId)))
      .limit(1);
    if (!item || !item.active) throw new Error("Active catalog item not found in this tenant.");

    const [godown] = await tx
      .select({ id: modInventoryGodowns.id, active: modInventoryGodowns.active })
      .from(modInventoryGodowns)
      .where(and(eq(modInventoryGodowns.id, input.godownId), eq(modInventoryGodowns.tenantId, ctx.tenantId)))
      .limit(1);
    if (!godown || !godown.active) throw new Error("Active godown not found in this tenant.");

    if (input.partyId) {
      const [party] = await tx
        .select({ id: coreParties.id, active: coreParties.active })
        .from(coreParties)
        .where(and(eq(coreParties.id, input.partyId), eq(coreParties.tenantId, ctx.tenantId)))
        .limit(1);
      if (!party || !party.active) throw new Error("Active party not found in this tenant.");
    }

    const grnNo = await getNextDocumentNumber(ctx.tenantId, "GRN", tx);
    const qtyStr = toQtyString(input.qty);
    const batchNum = input.batchNumber.trim().toUpperCase();
    const expiryDate = input.expiryDate ? new Date(`${input.expiryDate}T00:00:00+05:30`) : null;

    // `getNextDocumentNumber` above already holds the parent `tenants` row lock in this tx,
    // so checking then inserting avoids InnoDB `INSERT IGNORE` S->X deadlocks.
    const [existingBatch] = await tx
      .select()
      .from(modInventoryBatches)
      .where(
        and(
          eq(modInventoryBatches.tenantId, ctx.tenantId),
          eq(modInventoryBatches.itemId, input.itemId),
          eq(modInventoryBatches.godownId, input.godownId),
          eq(modInventoryBatches.batchNumber, batchNum),
        ),
      )
      .limit(1)
      .for("update");

    let batchId: string;
    let newBalance: string;
    if (!existingBatch) {
      batchId = nodeCrypto.randomUUID();
      newBalance = qtyStr;
      await tx.insert(modInventoryBatches).values({
        id: batchId,
        tenantId: ctx.tenantId,
        itemId: input.itemId,
        godownId: input.godownId,
        partyId: input.partyId ?? null,
        batchNumber: batchNum,
        expiryDate,
        qtyAvailable: newBalance,
        qtyReserved: "0.0000",
        unitCost: toMoneyString(input.unitCost ?? 0),
        mrp: toMoneyString(input.mrp ?? 0),
        customFieldsJson: {},
      });
    } else {
      batchId = existingBatch.id;
      newBalance = addQty(existingBatch.qtyAvailable, qtyStr);
      await tx
        .update(modInventoryBatches)
        .set({
          qtyAvailable: newBalance,
          expiryDate: expiryDate ?? existingBatch.expiryDate,
          ...(input.unitCost !== undefined ? { unitCost: toMoneyString(input.unitCost) } : {}),
          ...(input.mrp !== undefined ? { mrp: toMoneyString(input.mrp) } : {}),
          updatedAt: new Date(),
        })
        .where(eq(modInventoryBatches.id, batchId));
    }

    await tx.insert(modInventoryMovements).values({
      id: nodeCrypto.randomUUID(),
      tenantId: ctx.tenantId,
      movementType: "GRN_IN",
      refNumber: grnNo,
      itemId: input.itemId,
      batchId,
      godownId: input.godownId,
      qtyDelta: qtyStr,
      balanceAfter: newBalance,
      refModule: "inventory",
      refId: batchId,
      notes: input.notes || `GRN inward ${batchNum}`,
      createdBy: ctx.userId,
    });

    await appendAuditLog(
      {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        actorRole: ctx.tenantRole,
        action: "inventory.grn_in",
        resourceType: "mod_inventory_batch",
        resourceId: batchId,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        payload: { grnNo, batchNumber: batchNum, qty: qtyStr },
      },
      tx,
    );

    return { ok: true, grnNo, batchId, balanceAfter: newBalance };
  });

  revalidatePath("/inventory");
  return result;
}

const dispatchSchema = z
  .object({
    batchId: z.string().uuid(),
    qty: z.coerce.number().min(0.0001).max(1_000_000),
    notes: z.string().max(400).optional().default(""),
  })
  .strict();

export async function recordOutwardDispatchAction(raw: unknown) {
  const ctx = await requireActionContext({
    moduleKey: "inventory",
    permission: "write",
    rateLimitBucket: "inventory:dispatch",
  });
  const input = dispatchSchema.parse(raw);

  const result = await db.transaction(async (tx) => {
    // Canonical lock order: tenants row first before locking modInventoryBatches (avoids AB-BA deadlocks)
    await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1).for("update");
    const [batch] = await tx
      .select()
      .from(modInventoryBatches)
      .where(and(eq(modInventoryBatches.id, input.batchId), eq(modInventoryBatches.tenantId, ctx.tenantId)))
      .limit(1)
      .for("update");
    if (!batch) throw new Error("Batch not found.");

    const [modRow] = await tx
      .select({ configJson: tenantModules.configJson })
      .from(tenantModules)
      .where(and(eq(tenantModules.tenantId, ctx.tenantId), eq(tenantModules.moduleKey, "inventory")))
      .limit(1);
    const invCfg = parseInventoryConfig(modRow?.configJson);
    if (invCfg.enforceBatchExpiry && batch.expiryDate) {
      const expIso = todayIsoIst(new Date(batch.expiryDate));
      if (expIso < todayIsoIst()) {
        throw new Error(`Batch ${batch.batchNumber} has expired (${expIso}) and cannot be dispatched.`);
      }
    }

    const qtyStr = toQtyString(input.qty);
    const freeQty = subQty(batch.qtyAvailable, batch.qtyReserved);
    if (compareQty(subQty(freeQty, qtyStr), "0.0000") < 0) {
      throw new Error(`Insufficient unreserved stock in batch ${batch.batchNumber} (free: ${freeQty}).`);
    }
    const remaining = subQty(batch.qtyAvailable, qtyStr);

    await tx
      .update(modInventoryBatches)
      .set({ qtyAvailable: remaining, updatedAt: new Date() })
      .where(eq(modInventoryBatches.id, batch.id));

    const refNo = await getNextDocumentNumber(ctx.tenantId, "DSP", tx);
    await tx.insert(modInventoryMovements).values({
      id: nodeCrypto.randomUUID(),
      tenantId: ctx.tenantId,
      movementType: "DISPATCH_OUT",
      refNumber: refNo,
      itemId: batch.itemId,
      batchId: batch.id,
      godownId: batch.godownId,
      qtyDelta: `-${qtyStr}`,
      balanceAfter: remaining,
      refModule: "inventory",
      refId: batch.id,
      notes: input.notes || "Manual outward dispatch",
      createdBy: ctx.userId,
    });

    await appendAuditLog(
      {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        actorRole: ctx.tenantRole,
        action: "inventory.dispatch_out",
        resourceType: "mod_inventory_batch",
        resourceId: batch.id,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        payload: { refNo, batchNumber: batch.batchNumber, qty: qtyStr },
      },
      tx,
    );

    return { ok: true, refNo, balanceAfter: remaining };
  });

  revalidatePath("/inventory");
  return result;
}

const hamaliSchema = z
  .object({
    godownId: z.string().uuid(),
    workType: z.enum(["LOADING", "UNLOADING", "STACKING", "PALLET_RENT"]),
    bagsOrPallets: z.coerce.number().positive().max(1_000_000),
    rate: z.coerce.number().min(0).max(1_000_000),
    notes: z.string().max(300).optional().default(""),
  })
  .strict()
  .refine((h) => h.bagsOrPallets * h.rate <= 9_999_999_999.99, {
    message: "Hamali total exceeds supported maximum.",
  });

export async function logHamaliAction(raw: unknown) {
  const ctx = await requireActionContext({
    moduleKey: "inventory",
    permission: "write",
    rateLimitBucket: "inventory:hamali",
  });
  const input = hamaliSchema.parse(raw);

  const [modRow] = await db
    .select({ configJson: tenantModules.configJson })
    .from(tenantModules)
    .where(and(eq(tenantModules.tenantId, ctx.tenantId), eq(tenantModules.moduleKey, "inventory")))
    .limit(1);
  if (!parseInventoryConfig(modRow?.configJson).enableHamaliRentLogs) {
    throw new Error("Hamali & pallet rent logging is disabled for this tenant.");
  }

  const [godown] = await db
    .select({ id: modInventoryGodowns.id })
    .from(modInventoryGodowns)
    .where(and(eq(modInventoryGodowns.id, input.godownId), eq(modInventoryGodowns.tenantId, ctx.tenantId)))
    .limit(1);
  if (!godown) throw new Error("Godown not found in this tenant.");

  const amount = mulQtyByRate(toQtyString(input.bagsOrPallets), toMoneyString(input.rate));
  const id = nodeCrypto.randomUUID();
  await db.transaction(async (tx) => {
    await tx.insert(modInventoryHamaliLogs).values({
      id,
      tenantId: ctx.tenantId,
      godownId: input.godownId,
      workType: input.workType,
      bagsOrPallets: toQtyString(input.bagsOrPallets),
      rate: toMoneyString(input.rate),
      amount,
      notes: input.notes || null,
      createdBy: ctx.userId,
    });
    await appendAuditLog(
      {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        actorRole: ctx.tenantRole,
        action: "inventory.hamali_logged",
        resourceType: "mod_inventory_hamali_log",
        resourceId: id,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        payload: { workType: input.workType, amount },
      },
      tx,
    );
  });
  revalidatePath("/inventory");
  return { ok: true, id, amount };
}

const csvImportRowSchema = z
  .object({
    sku: z.string().min(1).max(64).regex(/^[A-Za-z0-9._-]+$/, "SKU may only contain letters, digits, ., _, -"),
    name: z.string().min(2).max(180),
    unit: z.string().min(1).max(24).default("PCS"),
    hsn: z.string().max(16).optional().default(""),
    salePrice: z.coerce.number().min(0).max(100_000_000).default(0),
    taxRate: z.coerce.number().min(0).max(50).default(0),
  })
  .strict();

const csvImportInputSchema = z.string().min(1).max(512_000);

/**
 * Zero-CVE RFC-4180 CSV catalog import (replaced vulnerable npm `xlsx@0.18.5`).
 * Validates every row strictly with Zod inside one atomic InnoDB transaction.
 */
export async function importCatalogCsvAction(rawCsvText: unknown) {
  const ctx = await requireActionContext({
    moduleKey: "inventory",
    permission: "write",
    rateLimitBucket: "inventory:import",
    rateLimitMax: 10,
  });
  const csvText = csvImportInputSchema.parse(rawCsvText);
  const rawRows = parseCsvObjects(csvText, 200);
  if (rawRows.length === 0) {
    throw new Error("No data rows found in CSV (include header row + at least 1 row).");
  }

  let imported = 0;
  let skipped = 0;
  const errors: string[] = [];
  await db.transaction(async (tx) => {
    for (let i = 0; i < rawRows.length; i++) {
      const r = rawRows[i]!;
      const candidate = csvImportRowSchema.safeParse({
        sku: (r.sku ?? "").trim().toUpperCase(),
        name: (r.name ?? "").trim(),
        unit: ((r.unit ?? "PCS").trim().toUpperCase()) || "PCS",
        hsn: (r.hsn ?? r.hsnsac ?? r.hsn_sac ?? "").trim(),
        salePrice: r.saleprice ?? r.sale_price ?? r.price ?? "0",
        taxRate: r.taxrate ?? r.tax_rate ?? r.gst ?? "0",
      });
      if (!candidate.success) {
        skipped++;
        if (errors.length < 5) {
          errors.push(`Row ${i + 2}: ${candidate.error.issues[0]?.message ?? "invalid row"}`);
        }
        continue;
      }
      const v = candidate.data;

      await tx
        .insert(coreCatalogItems)
        .values({
          id: nodeCrypto.randomUUID(),
          tenantId: ctx.tenantId,
          sku: v.sku,
          name: v.name,
          unit: v.unit,
          hsnSac: v.hsn || null,
          taxRate: toMoneyString(v.taxRate),
          salePrice: toMoneyString(v.salePrice),
          trackBatches: true,
          customFieldsJson: {},
          active: true,
        })
        .onDuplicateKeyUpdate({
          set: {
            name: v.name,
            unit: v.unit,
            hsnSac: v.hsn || null,
            taxRate: toMoneyString(v.taxRate),
            salePrice: toMoneyString(v.salePrice),
          },
        });
      imported++;
    }
    if (imported === 0) {
      throw new Error("Zero valid rows matched schema (expected columns: sku,name,unit,hsn,salePrice,taxRate).");
    }
    await appendAuditLog(
      {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        actorRole: ctx.tenantRole,
        action: "inventory.csv_imported",
        resourceType: "core_catalog_item",
        resourceId: ctx.tenantId,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        payload: { imported, totalRows: rawRows.length },
      },
      tx,
    );
  });

  revalidatePath("/inventory");
  revalidatePath("/billing");
  return { ok: true, imported, skipped, errors };
}
