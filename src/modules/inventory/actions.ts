"use server";

import nodeCrypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import * as XLSX from "xlsx";
import { db } from "@/db";
import {
  coreCatalogItems,
  modInventoryBatches,
  modInventoryGodowns,
  modInventoryHamaliLogs,
  modInventoryMovements,
} from "@/db/schema";
import { requireActionContext } from "@/core/security/guard";
import { getNextDocumentNumber } from "@/core/sequences/next-number";
import { appendAuditLog } from "@/core/audit/chain";
import { addQty, compareQty, mulQtyByRate, subQty, toMoneyString, toQtyString } from "@/lib/decimal";

const createGodownSchema = z
  .object({
    code: z.string().min(1).max(32),
    name: z.string().min(2).max(140),
    city: z.string().max(100).optional().default(""),
    address: z.string().max(300).optional().default(""),
    capacityPallets: z.coerce.number().int().min(0).default(100),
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
  await db.insert(modInventoryGodowns).values({
    id,
    tenantId: ctx.tenantId,
    code: input.code.toUpperCase(),
    name: input.name,
    city: input.city || null,
    address: input.address || null,
    capacityPallets: input.capacityPallets,
    active: true,
  });
  revalidatePath("/inventory");
  return { ok: true, id };
}

const grnInwardSchema = z
  .object({
    itemId: z.string().uuid(),
    godownId: z.string().uuid(),
    partyId: z.string().uuid().optional().nullable(),
    batchNumber: z.string().min(1).max(64),
    expiryDate: z.string().optional().default(""),
    qty: z.coerce.number().positive(),
    unitCost: z.coerce.number().min(0).default(0),
    mrp: z.coerce.number().min(0).default(0),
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
    const grnNo = await getNextDocumentNumber(ctx.tenantId, "GRN", tx);
    const qtyStr = toQtyString(input.qty);

    const existing = await tx
      .select()
      .from(modInventoryBatches)
      .where(
        and(
          eq(modInventoryBatches.tenantId, ctx.tenantId),
          eq(modInventoryBatches.itemId, input.itemId),
          eq(modInventoryBatches.godownId, input.godownId),
          eq(modInventoryBatches.batchNumber, input.batchNumber.toUpperCase()),
        ),
      )
      .limit(1)
      .for("update");

    let batchId: string;
    let newBalance: string;
    if (existing[0]) {
      batchId = existing[0].id;
      newBalance = addQty(existing[0].qtyAvailable, qtyStr);
      await tx
        .update(modInventoryBatches)
        .set({ qtyAvailable: newBalance, updatedAt: new Date() })
        .where(eq(modInventoryBatches.id, batchId));
    } else {
      batchId = nodeCrypto.randomUUID();
      newBalance = qtyStr;
      await tx.insert(modInventoryBatches).values({
        id: batchId,
        tenantId: ctx.tenantId,
        itemId: input.itemId,
        godownId: input.godownId,
        partyId: input.partyId ?? null,
        batchNumber: input.batchNumber.toUpperCase(),
        expiryDate: input.expiryDate ? new Date(input.expiryDate) : null,
        qtyAvailable: newBalance,
        qtyReserved: "0.0000",
        unitCost: toMoneyString(input.unitCost),
        mrp: toMoneyString(input.mrp),
        customFieldsJson: {},
      });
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
      notes: input.notes || `GRN inward ${input.batchNumber}`,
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
        payload: { grnNo, batchNumber: input.batchNumber, qty: qtyStr },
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
    qty: z.coerce.number().positive(),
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
    const [batch] = await tx
      .select()
      .from(modInventoryBatches)
      .where(and(eq(modInventoryBatches.id, input.batchId), eq(modInventoryBatches.tenantId, ctx.tenantId)))
      .limit(1)
      .for("update");
    if (!batch) throw new Error("Batch not found.");

    const qtyStr = toQtyString(input.qty);
    const remaining = subQty(batch.qtyAvailable, qtyStr);
    if (compareQty(remaining, "0.0000") < 0) {
      throw new Error(`Insufficient stock in batch ${batch.batchNumber}.`);
    }

    await tx
      .update(modInventoryBatches)
      .set({ qtyAvailable: remaining, updatedAt: new Date() })
      .where(eq(modInventoryBatches.id, batch.id));

    const refNo = `DSP-${Date.now().toString().slice(-6)}`;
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
    return { ok: true, balanceAfter: remaining };
  });

  revalidatePath("/inventory");
  return result;
}

const hamaliSchema = z
  .object({
    godownId: z.string().uuid(),
    workType: z.enum(["LOADING", "UNLOADING", "STACKING", "PALLET_RENT"]),
    bagsOrPallets: z.coerce.number().positive(),
    rate: z.coerce.number().min(0),
    notes: z.string().max(300).optional().default(""),
  })
  .strict();

export async function logHamaliAction(raw: unknown) {
  const ctx = await requireActionContext({
    moduleKey: "inventory",
    permission: "write",
    rateLimitBucket: "inventory:hamali",
  });
  const input = hamaliSchema.parse(raw);
  const amount = mulQtyByRate(toQtyString(input.bagsOrPallets), toMoneyString(input.rate));
  const id = nodeCrypto.randomUUID();
  await db.insert(modInventoryHamaliLogs).values({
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
  revalidatePath("/inventory");
  return { ok: true, id, amount };
}

/**
 * Safe SheetJS CSV/Excel catalog import (caps row count & ignores prototype keys).
 */
export async function importCatalogCsvAction(csvText: string) {
  const ctx = await requireActionContext({
    moduleKey: "inventory",
    permission: "write",
    rateLimitBucket: "inventory:import",
    rateLimitMax: 10,
  });
  if (csvText.length > 512_000) throw new Error("Import file exceeds 512 KB limit.");

  const wb = XLSX.read(csvText, { type: "string", raw: false });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) throw new Error("Empty workbook.");
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName]!, {
    defval: "",
  }).slice(0, 200);

  let imported = 0;
  for (const r of rows) {
    const sku = String(r.sku ?? r.SKU ?? "").trim().toUpperCase().slice(0, 64);
    const name = String(r.name ?? r.Name ?? "").trim().slice(0, 180);
    if (!sku || !name) continue;
    const salePrice = Number(r.salePrice ?? r.price ?? 0) || 0;
    const taxRate = Number(r.taxRate ?? r.gst ?? 0) || 0;
    const unit = String(r.unit ?? "PCS").trim().toUpperCase().slice(0, 24) || "PCS";
    const hsnSac = String(r.hsn ?? r.hsnSac ?? "").trim().slice(0, 16) || null;

    await db
      .insert(coreCatalogItems)
      .values({
        id: nodeCrypto.randomUUID(),
        tenantId: ctx.tenantId,
        sku,
        name,
        unit,
        hsnSac,
        taxRate: toMoneyString(taxRate),
        salePrice: toMoneyString(salePrice),
        trackBatches: true,
        customFieldsJson: {},
        active: true,
      })
      .onDuplicateKeyUpdate({ set: { name, salePrice: toMoneyString(salePrice) } });
    imported++;
  }

  revalidatePath("/inventory");
  revalidatePath("/billing");
  return { ok: true, imported };
}
