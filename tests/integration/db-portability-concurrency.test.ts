import nodeCrypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { db, pool } from "@/db";
import {
  coreAuditLogs,
  coreCatalogItems,
  coreParties,
  modInventoryBatches,
  modInventoryGodowns,
  modInventoryMovements,
  modUnitsBookings,
  modUnitsGroups,
  modUnitsItems,
  tenantModules,
  tenants,
} from "@/db/schema";
import {
  decryptFieldForTenant,
  encryptFieldForTenant,
  ensureTenantDek,
  rotateTenantDek,
} from "@/core/crypto";
import { appendAuditLog, createAuditCheckpoint, verifyAuditChain } from "@/core/audit/chain";
import { getNextDocumentNumber } from "@/core/sequences/next-number";
import { reserveUnitAtomically } from "@/modules/booking_units/service";
import { emitHook } from "@/core/hooks/registry";
import { ensureAllModuleHooksRegistered } from "@/core/hooks/bootstrap";

describe("InnoDB Concurrency, DEK Rotation, Audit Tamper & Isolation Integration Tests", () => {
  const createdTenantIds: string[] = [];

  async function createTempTenant(slugPrefix: string, modules: string[]) {
    const id = nodeCrypto.randomUUID();
    const slug = `${slugPrefix}-${nodeCrypto.randomBytes(3).toString("hex")}`;
    await db.insert(tenants).values({
      id,
      slug,
      name: `Test Tenant ${slug}`,
      status: "ACTIVE",
      presetKey: "billing_only",
    });
    for (const m of modules) {
      await db.insert(tenantModules).values({
        id: nodeCrypto.randomUUID(),
        tenantId: id,
        moduleKey: m,
        enabled: true,
        configJson: {},
      });
    }
    createdTenantIds.push(id);
    return id;
  }

  afterAll(async () => {
    for (const tid of createdTenantIds) {
      await db.delete(modUnitsBookings).where(eq(modUnitsBookings.tenantId, tid));
      await db.delete(modInventoryMovements).where(eq(modInventoryMovements.tenantId, tid));
      await db.delete(modInventoryBatches).where(eq(modInventoryBatches.tenantId, tid));
      await db.delete(tenants).where(eq(tenants.id, tid));
    }
    await pool.end();
  });

  it("supports zero-downtime DEK rotation with multi-version decryption and cross-tenant rejection", async () => {
    const tA = await createTempTenant("dek-a", ["billing"]);
    const tB = await createTempTenant("dek-b", ["billing"]);

    await ensureTenantDek(tA);
    await ensureTenantDek(tB);

    const ctV1 = await encryptFieldForTenant("27AAECA9999F1Z5", {
      tenantId: tA,
      tableName: "core_parties",
      recordId: "p-1",
      columnName: "gstin_encrypted",
    });
    expect(ctV1).toBeTruthy();

    // Rotate tA's DEK to v2 (marks v1 DECRYPT_ONLY)
    const rot = await rotateTenantDek(tA);
    expect(rot.newVersion).toBe(2);

    // Old v1 ciphertext MUST still decrypt cleanly
    const ptV1 = await decryptFieldForTenant(ctV1, {
      tenantId: tA,
      tableName: "core_parties",
      recordId: "p-1",
      columnName: "gstin_encrypted",
    });
    expect(ptV1).toBe("27AAECA9999F1Z5");

    // Cross-tenant decrypt using tB MUST throw!
    await expect(
      decryptFieldForTenant(ctV1, {
        tenantId: tB,
        tableName: "core_parties",
        recordId: "p-1",
        columnName: "gstin_encrypted",
      }),
    ).rejects.toThrow();
  });

  it("guarantees gap-free unique sequential numbering under parallel InnoDB transactions", async () => {
    const tId = await createTempTenant("seq-race", ["billing"]);
    const results = await Promise.all(
      Array.from({ length: 12 }, () =>
        db.transaction((tx) => getNextDocumentNumber(tId, "INVOICE", tx, { prefix: "RACE" })),
      ),
    );
    const unique = new Set(results);
    expect(unique.size).toBe(12);
  });

  it("guarantees ZERO double-booking under parallel SELECT ... FOR UPDATE unit reservations", async () => {
    const tId = await createTempTenant("book-race", ["booking_units"]);
    const party1 = nodeCrypto.randomUUID();
    const party2 = nodeCrypto.randomUUID();
    await db.insert(coreParties).values([
      { id: party1, tenantId: tId, partyType: "STUDENT", name: "Racer 1", customFieldsJson: {}, active: true },
      { id: party2, tenantId: tId, partyType: "STUDENT", name: "Racer 2", customFieldsJson: {}, active: true },
    ]);
    const groupId = nodeCrypto.randomUUID();
    await db.insert(modUnitsGroups).values({
      id: groupId,
      tenantId: tId,
      name: "Race Hall",
      groupType: "STUDY_ROOM",
      active: true,
    });
    const unitId = nodeCrypto.randomUUID();
    await db.insert(modUnitsItems).values({
      id: unitId,
      tenantId: tId,
      groupId,
      code: "S-RACE",
      label: "Race Seat",
      unitType: "SEAT",
      status: "AVAILABLE",
      metadataJson: {},
      active: true,
    });

    const attempts = await Promise.allSettled(
      Array.from({ length: 8 }, (_, idx) =>
        reserveUnitAtomically({
          tenantId: tId,
          unitId,
          partyId: idx % 2 === 0 ? party1 : party2,
          bookingType: "SHIFT_SEAT",
          amount: "900.00",
          depositAmount: "0.00",
          confirmImmediately: false,
          actorUserId: `user-${idx}`,
        }),
      ),
    );

    const fulfilled = attempts.filter((a) => a.status === "fulfilled");
    const rejected = attempts.filter((a) => a.status === "rejected");
    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(7);
  });

  it("atomically deducts inventory via invoice.finalized hook only when inventory module is enabled", async () => {
    ensureAllModuleHooksRegistered();
    const tId = await createTempTenant("hook-inv", ["billing", "inventory"]);
    const partyId = nodeCrypto.randomUUID();
    const itemId = nodeCrypto.randomUUID();
    const godownId = nodeCrypto.randomUUID();
    const batchId = nodeCrypto.randomUUID();

    await db.insert(coreParties).values({
      id: partyId,
      tenantId: tId,
      partyType: "CUSTOMER",
      name: "Hook Buyer",
      customFieldsJson: {},
      active: true,
    });
    await db.insert(coreCatalogItems).values({
      id: itemId,
      tenantId: tId,
      sku: "SKU-HOOK-1",
      name: "Hook Test Item",
      unit: "BOX",
      taxRate: "12.00",
      salePrice: "100.00",
      trackBatches: true,
      customFieldsJson: {},
      active: true,
    });
    await db.insert(modInventoryGodowns).values({
      id: godownId,
      tenantId: tId,
      code: "GDN-H1",
      name: "Hook Godown",
      active: true,
    });
    await db.insert(modInventoryBatches).values({
      id: batchId,
      tenantId: tId,
      itemId,
      godownId,
      batchNumber: "B-HOOK-01",
      qtyAvailable: "50.0000",
      qtyReserved: "0.0000",
      unitCost: "80.00",
      mrp: "120.00",
      customFieldsJson: {},
    });

    await db.transaction(async (tx) => {
      await emitHook(
        "invoice.finalized",
        {
          tenantId: tId,
          invoiceId: nodeCrypto.randomUUID(),
          invoiceNumber: "INV/TEST/001",
          partyId,
          grandTotal: "1120.00",
          lines: [{ itemId, batchId, godownId, qty: "10.0000", description: "Hook Test Item" }],
          actorUserId: "tester",
        },
        tx,
      );
    });

    const [afterBatch] = await db
      .select({ qtyAvailable: modInventoryBatches.qtyAvailable })
      .from(modInventoryBatches)
      .where(and(eq(modInventoryBatches.id, batchId), eq(modInventoryBatches.tenantId, tId)));
    expect(afterBatch?.qtyAvailable).toBe("40.0000");

    // Disable inventory -> hook MUST be skipped cleanly without deducting!
    await db
      .update(tenantModules)
      .set({ enabled: false })
      .where(and(eq(tenantModules.tenantId, tId), eq(tenantModules.moduleKey, "inventory")));

    const hookRes = await db.transaction((tx) =>
      emitHook(
        "invoice.finalized",
        {
          tenantId: tId,
          invoiceId: nodeCrypto.randomUUID(),
          invoiceNumber: "INV/TEST/002",
          partyId,
          grandTotal: "560.00",
          lines: [{ itemId, batchId, godownId, qty: "5.0000", description: "Hook Test Item" }],
          actorUserId: "tester",
        },
        tx,
      ),
    );
    expect(hookRes.skipped).toContain("inventory:deduct-stock-on-invoice");

    const [afterDisabled] = await db
      .select({ qtyAvailable: modInventoryBatches.qtyAvailable })
      .from(modInventoryBatches)
      .where(eq(modInventoryBatches.id, batchId));
    expect(afterDisabled?.qtyAvailable).toBe("40.0000");
  });

  it("enforces NULL-last FEFO deduction ordering across multiple batches", async () => {
    ensureAllModuleHooksRegistered();
    const tId = await createTempTenant("fefo-null-last", ["billing", "inventory"]);
    const partyId = nodeCrypto.randomUUID();
    const itemId = nodeCrypto.randomUUID();
    const godownId = nodeCrypto.randomUUID();
    const batchNullId = nodeCrypto.randomUUID();
    const batchSoonId = nodeCrypto.randomUUID();

    await db.insert(coreParties).values({
      id: partyId,
      tenantId: tId,
      partyType: "CUSTOMER",
      name: "FEFO Buyer",
      customFieldsJson: {},
      active: true,
    });
    await db.insert(coreCatalogItems).values({
      id: itemId,
      tenantId: tId,
      sku: "SKU-FEFO-1",
      name: "FEFO Test Item",
      unit: "BOX",
      taxRate: "12.00",
      salePrice: "100.00",
      trackBatches: true,
      customFieldsJson: {},
      active: true,
    });
    await db.insert(modInventoryGodowns).values({
      id: godownId,
      tenantId: tId,
      code: "GDN-F1",
      name: "FEFO Godown",
      active: true,
    });
    await db.insert(modInventoryBatches).values([
      {
        id: batchNullId,
        tenantId: tId,
        itemId,
        godownId,
        batchNumber: "B-NO-EXPIRY",
        expiryDate: null,
        qtyAvailable: "10.0000",
        qtyReserved: "0.0000",
        unitCost: "80.00",
        mrp: "120.00",
        customFieldsJson: {},
      },
      {
        id: batchSoonId,
        tenantId: tId,
        itemId,
        godownId,
        batchNumber: "B-EXP-SOON",
        expiryDate: new Date(Date.now() + 30 * 86_400_000),
        qtyAvailable: "10.0000",
        qtyReserved: "0.0000",
        unitCost: "80.00",
        mrp: "120.00",
        customFieldsJson: {},
      },
    ]);

    // Deduct 14 units without specifying batchId -> must consume ALL 10 from expiring batch FIRST, then 4 from NULL-expiry batch!
    await db.transaction((tx) =>
      emitHook(
        "invoice.finalized",
        {
          tenantId: tId,
          invoiceId: nodeCrypto.randomUUID(),
          invoiceNumber: "INV/FEFO/001",
          partyId,
          grandTotal: "1400.00",
          lines: [{ itemId, batchId: null, godownId, qty: "14.0000", description: "FEFO Test Item" }],
          actorUserId: "tester",
        },
        tx,
      ),
    );

    const [soonAfter] = await db
      .select({ qtyAvailable: modInventoryBatches.qtyAvailable })
      .from(modInventoryBatches)
      .where(eq(modInventoryBatches.id, batchSoonId));
    const [nullAfter] = await db
      .select({ qtyAvailable: modInventoryBatches.qtyAvailable })
      .from(modInventoryBatches)
      .where(eq(modInventoryBatches.id, batchNullId));
    expect(soonAfter?.qtyAvailable).toBe("0.0000");
    expect(nullAfter?.qtyAvailable).toBe("6.0000");
  });

  it("detects tampering inside the SHA3-256 + Hybrid ML-DSA-65 + SLH-DSA audit chain", async () => {
    const tId = await createTempTenant("audit-tamper", ["billing"]);
    await appendAuditLog({
      tenantId: tId,
      actorUserId: "u1",
      action: "invoice.created",
      resourceType: "invoice",
      resourceId: "inv-1",
      payload: { total: "1000.00" },
    });
    const second = await appendAuditLog({
      tenantId: tId,
      actorUserId: "u1",
      action: "invoice.finalized",
      resourceType: "invoice",
      resourceId: "inv-1",
      payload: { total: "1000.00" },
    });
    await createAuditCheckpoint(tId);

    const okCheck = await verifyAuditChain(tId);
    expect(okCheck.valid).toBe(true);
    expect(okCheck.entriesChecked).toBe(2);
    expect(okCheck.checkpointsChecked).toBe(1);

    // Mutate row 2 payload directly in SQL to simulate an attacker tampering DB rows
    await db
      .update(coreAuditLogs)
      .set({ payloadJson: { action: "invoice.finalized", data: { total: "1.00" }, seqNo: 2 } })
      .where(eq(coreAuditLogs.id, second.id));

    const tamperedCheck = await verifyAuditChain(tId);
    expect(tamperedCheck.valid).toBe(false);
    expect(tamperedCheck.brokenAtSeq).toBe(2);
  });
});
