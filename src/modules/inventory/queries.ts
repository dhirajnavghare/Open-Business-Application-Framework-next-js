import nodeCrypto from "node:crypto";
import { and, asc, desc, eq, gt, isNull, or, sql } from "drizzle-orm";
import { db, type DbOrTx } from "@/db";
import {
  coreCatalogItems,
  coreParties,
  modInventoryBatches,
  modInventoryGodowns,
  modInventoryHamaliLogs,
  modInventoryMovements,
  tenantModules,
} from "@/db/schema";
import { registerHook } from "@/core/hooks/registry";
import { compareQty, subQty } from "@/lib/decimal";
import { todayIsoIst } from "@/lib/date-utils";
import { parseInventoryConfig } from "./config";

/**
 * Registers the atomic `invoice.finalized` stock deduction hook.
 * - Verifies `batch.itemId === line.itemId`
 * - Uses NULL-last FEFO ordering (`expiry_date IS NULL ASC, expiry_date ASC`)
 * - Excludes expired batches when `enforceBatchExpiry` is enabled
 * - Allocates across multiple batches when qty exceeds first batch
 * - Fails closed when `allowNegativeStock` is false and stock is insufficient
 */
export function registerInventoryHooks() {
  registerHook("invoice.finalized", "inventory", "inventory:deduct-stock-on-invoice", async (payload, tx) => {
    const [modRow] = await tx
      .select({ configJson: tenantModules.configJson })
      .from(tenantModules)
      .where(
        and(eq(tenantModules.tenantId, payload.tenantId), eq(tenantModules.moduleKey, "inventory")),
      )
      .limit(1);

    const cfg = parseInventoryConfig(modRow?.configJson);
    const now = new Date();
    const todayIst = todayIsoIst(now);
    const todayIstDate = new Date(`${todayIst}T00:00:00.000Z`);

    for (const line of payload.lines) {
      if (!line.itemId) continue;

      if (line.batchId) {
        const [targetBatch] = await tx
          .select()
          .from(modInventoryBatches)
          .where(
            and(
              eq(modInventoryBatches.id, line.batchId),
              eq(modInventoryBatches.tenantId, payload.tenantId),
            ),
          )
          .limit(1)
          .for("update");

        if (!targetBatch) {
          throw new Error(`Batch not found for "${line.description}".`);
        }
        if (targetBatch.itemId !== line.itemId) {
          throw new Error(`Batch ${targetBatch.batchNumber} does not belong to "${line.description}".`);
        }
        if (cfg.enforceBatchExpiry && targetBatch.expiryDate) {
          const expIso = todayIsoIst(new Date(targetBatch.expiryDate));
          if (expIso < todayIst) {
            throw new Error(`Batch ${targetBatch.batchNumber} for "${line.description}" is expired (${expIso}).`);
          }
        }

        const freeQty = subQty(targetBatch.qtyAvailable, targetBatch.qtyReserved);
        if (!cfg.allowNegativeStock && compareQty(subQty(freeQty, line.qty), "0.0000") < 0) {
          throw new Error(
            `Insufficient unreserved batch stock for "${line.description}" (batch ${targetBatch.batchNumber}: free ${freeQty}, requested ${line.qty}).`,
          );
        }
        const remaining = subQty(targetBatch.qtyAvailable, line.qty);

        await tx
          .update(modInventoryBatches)
          .set({ qtyAvailable: remaining, updatedAt: now })
          .where(eq(modInventoryBatches.id, targetBatch.id));

        await tx.insert(modInventoryMovements).values({
          id: nodeCrypto.randomUUID(),
          tenantId: payload.tenantId,
          movementType: "INVOICE_DEDUCT",
          refNumber: payload.invoiceNumber,
          itemId: line.itemId,
          batchId: targetBatch.id,
          godownId: targetBatch.godownId,
          qtyDelta: `-${line.qty}`,
          balanceAfter: remaining,
          refModule: "billing",
          refId: payload.invoiceId,
          notes: `Atomic stock deduction on finalizing ${payload.invoiceNumber}`,
          createdBy: payload.actorUserId,
        });
        continue;
      }

      if (!cfg.autoFefoSelection) continue;

      // Multi-batch FEFO with NULL expiry dates ordered LAST (both MariaDB & MySQL compatible)
      const conditions = [
        eq(modInventoryBatches.tenantId, payload.tenantId),
        eq(modInventoryBatches.itemId, line.itemId),
        gt(modInventoryBatches.qtyAvailable, "0.0000"),
      ];
      if (line.godownId) {
        conditions.push(eq(modInventoryBatches.godownId, line.godownId));
      }
      if (cfg.enforceBatchExpiry) {
        conditions.push(
          or(isNull(modInventoryBatches.expiryDate), sql`${modInventoryBatches.expiryDate} >= ${todayIstDate}`)!,
        );
      }

      const candidateBatches = await tx
        .select()
        .from(modInventoryBatches)
        .where(and(...conditions))
        .orderBy(
          sql`${modInventoryBatches.expiryDate} IS NULL ASC`,
          asc(modInventoryBatches.expiryDate),
          asc(modInventoryBatches.createdAt),
        )
        .for("update");

      if (candidateBatches.length === 0) {
        const [item] = await tx
          .select({ trackBatches: coreCatalogItems.trackBatches })
          .from(coreCatalogItems)
          .where(and(eq(coreCatalogItems.id, line.itemId), eq(coreCatalogItems.tenantId, payload.tenantId)))
          .limit(1);
        if (!cfg.allowNegativeStock) {
          if (item?.trackBatches) {
            throw new Error(`No eligible unexpired stock batch available for "${line.description}".`);
          }
          continue;
        }
        // Negative stock explicitly allowed: deduct from the most recent batch if any exists (never silently skip!)
        const fallbackConds = [
          eq(modInventoryBatches.tenantId, payload.tenantId),
          eq(modInventoryBatches.itemId, line.itemId),
        ];
        if (line.godownId) fallbackConds.push(eq(modInventoryBatches.godownId, line.godownId));
        const [fallbackBatch] = await tx
          .select()
          .from(modInventoryBatches)
          .where(and(...fallbackConds))
          .orderBy(desc(modInventoryBatches.createdAt))
          .limit(1)
          .for("update");
        if (!fallbackBatch) continue;
        const negBal = subQty(fallbackBatch.qtyAvailable, line.qty);
        await tx
          .update(modInventoryBatches)
          .set({ qtyAvailable: negBal, updatedAt: now })
          .where(eq(modInventoryBatches.id, fallbackBatch.id));
        await tx.insert(modInventoryMovements).values({
          id: nodeCrypto.randomUUID(),
          tenantId: payload.tenantId,
          movementType: "INVOICE_DEDUCT",
          refNumber: payload.invoiceNumber,
          itemId: line.itemId,
          batchId: fallbackBatch.id,
          godownId: fallbackBatch.godownId,
          qtyDelta: `-${line.qty}`,
          balanceAfter: negBal,
          refModule: "billing",
          refId: payload.invoiceId,
          notes: `Negative-stock shortfall deduction on ${payload.invoiceNumber}`,
          createdBy: payload.actorUserId,
        });
        continue;
      }

      let remainingToDeduct = line.qty;
      for (const batch of candidateBatches) {
        if (compareQty(remainingToDeduct, "0.0000") <= 0) break;
        const freeInBatch = subQty(batch.qtyAvailable, batch.qtyReserved);
        if (compareQty(freeInBatch, "0.0000") <= 0) continue;
        const deduct =
          compareQty(freeInBatch, remainingToDeduct) >= 0
            ? remainingToDeduct
            : freeInBatch;
        const newBal = subQty(batch.qtyAvailable, deduct);
        remainingToDeduct = subQty(remainingToDeduct, deduct);

        await tx
          .update(modInventoryBatches)
          .set({ qtyAvailable: newBal, updatedAt: now })
          .where(eq(modInventoryBatches.id, batch.id));

        await tx.insert(modInventoryMovements).values({
          id: nodeCrypto.randomUUID(),
          tenantId: payload.tenantId,
          movementType: "INVOICE_DEDUCT",
          refNumber: payload.invoiceNumber,
          itemId: line.itemId,
          batchId: batch.id,
          godownId: batch.godownId,
          qtyDelta: `-${deduct}`,
          balanceAfter: newBal,
          refModule: "billing",
          refId: payload.invoiceId,
          notes: `FEFO deduction on finalizing ${payload.invoiceNumber}`,
          createdBy: payload.actorUserId,
        });
      }

      if (compareQty(remainingToDeduct, "0.0000") > 0) {
        if (!cfg.allowNegativeStock) {
          throw new Error(
            `Insufficient stock for "${line.description}" (short by ${remainingToDeduct}).`,
          );
        }
        // When negative stock is explicitly allowed, deduct remaining shortfall from the last batch so ledger stays accurate
        const lastBatch = candidateBatches[candidateBatches.length - 1]!;
        const alreadyUpdated = await tx
          .select({ qtyAvailable: modInventoryBatches.qtyAvailable })
          .from(modInventoryBatches)
          .where(eq(modInventoryBatches.id, lastBatch.id))
          .limit(1);
        const currentQty = alreadyUpdated[0]?.qtyAvailable ?? "0.0000";
        const negBal = subQty(currentQty, remainingToDeduct);
        await tx
          .update(modInventoryBatches)
          .set({ qtyAvailable: negBal, updatedAt: now })
          .where(eq(modInventoryBatches.id, lastBatch.id));
        await tx.insert(modInventoryMovements).values({
          id: nodeCrypto.randomUUID(),
          tenantId: payload.tenantId,
          movementType: "INVOICE_DEDUCT",
          refNumber: payload.invoiceNumber,
          itemId: line.itemId,
          batchId: lastBatch.id,
          godownId: lastBatch.godownId,
          qtyDelta: `-${remainingToDeduct}`,
          balanceAfter: negBal,
          refModule: "billing",
          refId: payload.invoiceId,
          notes: `Negative-stock shortfall deduction on ${payload.invoiceNumber}`,
          createdBy: payload.actorUserId,
        });
      }
    }
  });
}

export async function getInventoryWorkspaceData(tenantId: string, conn: DbOrTx = db) {
  const godowns = await conn
    .select()
    .from(modInventoryGodowns)
    .where(eq(modInventoryGodowns.tenantId, tenantId))
    .orderBy(modInventoryGodowns.name)
    .limit(100);

  const batches = await conn
    .select({
      id: modInventoryBatches.id,
      itemId: modInventoryBatches.itemId,
      itemName: coreCatalogItems.name,
      sku: coreCatalogItems.sku,
      unit: coreCatalogItems.unit,
      godownId: modInventoryBatches.godownId,
      godownName: modInventoryGodowns.name,
      batchNumber: modInventoryBatches.batchNumber,
      expiryDate: modInventoryBatches.expiryDate,
      qtyAvailable: modInventoryBatches.qtyAvailable,
      unitCost: modInventoryBatches.unitCost,
      mrp: modInventoryBatches.mrp,
    })
    .from(modInventoryBatches)
    .innerJoin(
      coreCatalogItems,
      and(eq(modInventoryBatches.itemId, coreCatalogItems.id), eq(coreCatalogItems.tenantId, tenantId)),
    )
    .innerJoin(
      modInventoryGodowns,
      and(eq(modInventoryBatches.godownId, modInventoryGodowns.id), eq(modInventoryGodowns.tenantId, tenantId)),
    )
    .where(eq(modInventoryBatches.tenantId, tenantId))
    .orderBy(sql`${modInventoryBatches.expiryDate} IS NULL ASC`, asc(modInventoryBatches.expiryDate))
    .limit(250);

  const movements = await conn
    .select({
      id: modInventoryMovements.id,
      movementType: modInventoryMovements.movementType,
      refNumber: modInventoryMovements.refNumber,
      itemName: coreCatalogItems.name,
      qtyDelta: modInventoryMovements.qtyDelta,
      balanceAfter: modInventoryMovements.balanceAfter,
      notes: modInventoryMovements.notes,
      createdAt: modInventoryMovements.createdAt,
    })
    .from(modInventoryMovements)
    .innerJoin(
      coreCatalogItems,
      and(eq(modInventoryMovements.itemId, coreCatalogItems.id), eq(coreCatalogItems.tenantId, tenantId)),
    )
    .where(eq(modInventoryMovements.tenantId, tenantId))
    .orderBy(desc(modInventoryMovements.createdAt))
    .limit(50);

  const hamaliLogs = await conn
    .select()
    .from(modInventoryHamaliLogs)
    .where(eq(modInventoryHamaliLogs.tenantId, tenantId))
    .orderBy(desc(modInventoryHamaliLogs.logDate))
    .limit(30);

  const items = await conn
    .select({ id: coreCatalogItems.id, name: coreCatalogItems.name, sku: coreCatalogItems.sku })
    .from(coreCatalogItems)
    .where(and(eq(coreCatalogItems.tenantId, tenantId), eq(coreCatalogItems.active, true)))
    .orderBy(coreCatalogItems.name)
    .limit(500);

  const parties = await conn
    .select({ id: coreParties.id, name: coreParties.name })
    .from(coreParties)
    .where(and(eq(coreParties.tenantId, tenantId), eq(coreParties.active, true)))
    .orderBy(coreParties.name)
    .limit(500);

  return { godowns, batches, movements, hamaliLogs, items, parties };
}
