import nodeCrypto from "node:crypto";
import { and, asc, desc, eq, gt } from "drizzle-orm";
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
import { parseInventoryConfig } from "./config";

/**
 * Registers the atomic `invoice.finalized` stock deduction hook.
 * Executes inside the invoice's InnoDB transaction using `SELECT ... FOR UPDATE`.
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

    for (const line of payload.lines) {
      if (!line.itemId) continue;

      let targetBatch;
      if (line.batchId) {
        const rows = await tx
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
        targetBatch = rows[0];
      } else if (cfg.autoFefoSelection) {
        // First-Expired-First-Out row-locked selection
        const rows = await tx
          .select()
          .from(modInventoryBatches)
          .where(
            and(
              eq(modInventoryBatches.tenantId, payload.tenantId),
              eq(modInventoryBatches.itemId, line.itemId),
              gt(modInventoryBatches.qtyAvailable, "0.0000"),
            ),
          )
          .orderBy(asc(modInventoryBatches.expiryDate), asc(modInventoryBatches.createdAt))
          .limit(1)
          .for("update");
        targetBatch = rows[0];
      }

      if (!targetBatch) continue;

      const remaining = subQty(targetBatch.qtyAvailable, line.qty);
      if (!cfg.allowNegativeStock && compareQty(remaining, "0.0000") < 0) {
        throw new Error(
          `Insufficient batch stock for "${line.description}" (batch ${targetBatch.batchNumber}: available ${targetBatch.qtyAvailable}, requested ${line.qty}).`,
        );
      }

      await tx
        .update(modInventoryBatches)
        .set({ qtyAvailable: remaining, updatedAt: new Date() })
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
    }
  });
}

export async function getInventoryWorkspaceData(tenantId: string, conn: DbOrTx = db) {
  const godowns = await conn
    .select()
    .from(modInventoryGodowns)
    .where(eq(modInventoryGodowns.tenantId, tenantId))
    .orderBy(modInventoryGodowns.name);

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
    .innerJoin(coreCatalogItems, eq(modInventoryBatches.itemId, coreCatalogItems.id))
    .innerJoin(modInventoryGodowns, eq(modInventoryBatches.godownId, modInventoryGodowns.id))
    .where(eq(modInventoryBatches.tenantId, tenantId))
    .orderBy(asc(modInventoryBatches.expiryDate));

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
    .innerJoin(coreCatalogItems, eq(modInventoryMovements.itemId, coreCatalogItems.id))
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
    .where(eq(coreCatalogItems.tenantId, tenantId))
    .orderBy(coreCatalogItems.name);

  const parties = await conn
    .select({ id: coreParties.id, name: coreParties.name })
    .from(coreParties)
    .where(eq(coreParties.tenantId, tenantId))
    .orderBy(coreParties.name);

  return { godowns, batches, movements, hamaliLogs, items, parties };
}
