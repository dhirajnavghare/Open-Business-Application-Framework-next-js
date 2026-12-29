import nodeCrypto from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db, pool } from "@/db";
import {
  coreCatalogItems,
  coreDocumentSignatures,
  coreLedgerEntries,
  coreParties,
  modBillingInvoices,
  modEventBookingItems,
  modEventBookings,
  modInventoryBatches,
  modInventoryGodowns,
  modInventoryMovements,
  modLabReferrals,
  modLogisticsLrs,
  modLogisticsPods,
  modUnitsBookings,
  modUnitsGroups,
  modUnitsItems,
  tenantModules,
  tenants,
  tenantQuotas,
} from "@/db/schema";

const mockState = {
  ctx: {
    userId: "user-gap-test",
    userEmail: "gap@obaf.test",
    userName: "Gap Tester",
    globalRole: "user",
    tenantId: "",
    tenantRole: "owner" as const,
    isPlatformAdmin: false,
    portalScope: null,
    ipAddress: "127.0.0.1",
    userAgent: "vitest",
  },
};

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}));

vi.mock("@/core/security/guard", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/core/security/guard")>();
  return {
    ...actual,
    requireActionContext: vi.fn(async () => ({ ...mockState.ctx })),
    requirePlatformAdminAction: vi.fn(async () => ({
      userId: mockState.ctx.userId,
      userEmail: mockState.ctx.userEmail,
      userName: mockState.ctx.userName,
      ipAddress: mockState.ctx.ipAddress,
      userAgent: mockState.ctx.userAgent,
    })),
  };
});

vi.mock("@/core/webhooks/dispatcher", () => ({
  dispatchTenantWebhooks: vi.fn(async () => ({ delivered: 0, blocked: 0, failed: 0 })),
}));

import { ensureAllModuleHooksRegistered } from "@/core/hooks/bootstrap";
import { emitHook } from "@/core/hooks/registry";
import { ensurePlatformCryptoMetadata, ensureTenantDek } from "@/core/crypto";
import { getNextDocumentNumber } from "@/core/sequences/next-number";
import { updateModuleConfigAction } from "@/core/admin/actions";
import { cancelInvoiceAction, createCatalogItemAction, createInvoiceAction } from "@/modules/billing/actions";
import { confirmUnitHoldAction } from "@/modules/booking_units/actions";
import { createGodownAction } from "@/modules/inventory/actions";
import { cancelLrAction, createVehicleAction, verifyPodAction } from "@/modules/logistics_lr/actions";
import { recordEventReturnAction } from "@/modules/verticals/actions";
import { isDuplicateKeyError } from "@/lib/db-errors";

describe("Gap Closure Real Server Action & DB Lifecycle Tests", () => {
  const tenantId = nodeCrypto.randomUUID();
  let partyId = "";
  let itemId = "";
  let godownId = "";

  beforeAll(async () => {
    ensureAllModuleHooksRegistered();
    await ensurePlatformCryptoMetadata();

    const suffix = nodeCrypto.randomBytes(3).toString("hex");
    await db.insert(tenants).values({
      id: tenantId,
      slug: `gap-test-${suffix}`,
      name: `Gap Closure Tenant ${suffix}`,
      status: "ACTIVE",
      presetKey: "cnf_godown_portal",
    });
    await db.insert(tenantQuotas).values({
      tenantId,
      maxUsers: 10,
      maxBranches: 5,
      maxMonthlyInvoices: 1000,
      maxStorageMb: 500,
    });
    for (const [moduleKey, configJson] of [
      ["billing", {}],
      ["inventory", { autoFefoSelection: true, allowNegativeStock: false, enforceBatchExpiry: true }],
      ["booking_units", {}],
      ["logistics_lr", { autoDraftFreightInvoiceOnPod: true, requirePodSignature: true }],
      ["events_catering", {}],
      ["clinic_ipd", { integrationTokenHash: "sha3-secret-hash", integrationTokenPrefix: "obaf_dev_keep" }],
    ] as const) {
      await db.insert(tenantModules).values({
        id: nodeCrypto.randomUUID(),
        tenantId,
        moduleKey,
        enabled: true,
        configJson,
      });
    }
    await ensureTenantDek(tenantId);
    mockState.ctx.tenantId = tenantId;

    partyId = nodeCrypto.randomUUID();
    await db.insert(coreParties).values({
      id: partyId,
      tenantId,
      partyType: "CUSTOMER",
      name: "Test Customer Co",
      customFieldsJson: {},
      active: true,
    });

    itemId = nodeCrypto.randomUUID();
    await db.insert(coreCatalogItems).values({
      id: itemId,
      tenantId,
      sku: `GAP-SKU-${suffix.toUpperCase()}`,
      name: "Paracetamol Box",
      unit: "BOX",
      taxRate: "12.00",
      salePrice: "100.00",
      trackBatches: true,
      customFieldsJson: {},
      active: true,
    });

    godownId = nodeCrypto.randomUUID();
    await db.insert(modInventoryGodowns).values({
      id: godownId,
      tenantId,
      code: `GDN-${suffix.toUpperCase()}`,
      name: "Main Godown",
      active: true,
    });
  });

  afterAll(async () => {
    await db.delete(modLogisticsPods).where(eq(modLogisticsPods.tenantId, tenantId));
    await db.delete(modLogisticsLrs).where(eq(modLogisticsLrs.tenantId, tenantId));
    await db.delete(coreLedgerEntries).where(eq(coreLedgerEntries.tenantId, tenantId));
    await db.delete(modBillingInvoices).where(eq(modBillingInvoices.tenantId, tenantId));
    await db.delete(modUnitsBookings).where(eq(modUnitsBookings.tenantId, tenantId));
    await db.delete(modInventoryMovements).where(eq(modInventoryMovements.tenantId, tenantId));
    await db.delete(modInventoryBatches).where(eq(modInventoryBatches.tenantId, tenantId));
    await db.delete(tenants).where(eq(tenants.id, tenantId));
    await pool.end();
  });

  it("commits EXPIRED/AVAILABLE updates when confirmUnitHoldAction rejects an expired hold", async () => {
    const groupId = nodeCrypto.randomUUID();
    const unitId = nodeCrypto.randomUUID();
    const bookingId = nodeCrypto.randomUUID();
    await db.insert(modUnitsGroups).values({
      id: groupId,
      tenantId,
      name: "Floor 1",
      groupType: "STUDY_ROOM",
    });
    await db.insert(modUnitsItems).values({
      id: unitId,
      tenantId,
      groupId,
      code: "S-101",
      label: "Seat 101",
      unitType: "SEAT",
      metadataJson: {},
      status: "HELD",
    });
    await db.insert(modUnitsBookings).values({
      id: bookingId,
      tenantId,
      unitId,
      partyId,
      bookingNumber: "BKG/TEST/001",
      bookingType: "SHIFT_SEAT",
      amount: "500.00",
      status: "HELD",
      customFieldsJson: {},
      holdExpiresAt: new Date(Date.now() - 3_600_000), // expired 1 hour ago
    });

    await expect(confirmUnitHoldAction(bookingId)).rejects.toThrow(/expired/i);

    const [bkgAfter] = await db
      .select({ status: modUnitsBookings.status })
      .from(modUnitsBookings)
      .where(eq(modUnitsBookings.id, bookingId));
    const [unitAfter] = await db
      .select({ status: modUnitsItems.status })
      .from(modUnitsItems)
      .where(eq(modUnitsItems.id, unitId));
    expect(bkgAfter?.status).toBe("EXPIRED");
    expect(unitAfter?.status).toBe("AVAILABLE");
  });

  it("isolates FREIGHT_INVOICE (FRT/) from INVOICE (INV/) document number sequences", async () => {
    const [inv1, frt1, inv2] = await db.transaction(async (tx) => {
      const a = await getNextDocumentNumber(tenantId, "INVOICE", tx);
      const b = await getNextDocumentNumber(tenantId, "FREIGHT_INVOICE", tx);
      const c = await getNextDocumentNumber(tenantId, "INVOICE", tx);
      return [a, b, c] as const;
    });
    expect(inv1).toMatch(/^INV\//);
    expect(frt1).toMatch(/^FRT\//);
    expect(inv2).toMatch(/^INV\//);
    expect(inv1.endsWith("/0001")).toBe(true);
    expect(frt1.endsWith("/0001")).toBe(true);
    expect(inv2.endsWith("/0002")).toBe(true);
  });

  it("restores stock, revokes PQC seal, reverts linked LR, and reverses ledger when cancelling a finalized invoice", async () => {
    const batchId = nodeCrypto.randomUUID();
    await db.insert(modInventoryBatches).values({
      id: batchId,
      tenantId,
      itemId,
      godownId,
      batchNumber: "B-RESTORE-1",
      expiryDate: new Date("2028-12-31T00:00:00.000Z"),
      qtyAvailable: "10.0000",
      unitCost: "50.00",
      mrp: "100.00",
      customFieldsJson: {},
    });

    const created = await createInvoiceAction({
      partyId,
      invoiceType: "TAX_INVOICE",
      printTemplate: "a4_gst_invoice",
      isInterState: false,
      finalizeNow: true,
      lines: [
        { itemId, batchId, description: "Paracetamol Box", qty: 4, unit: "BOX", rate: 100, taxRate: 12 },
      ],
    });
    expect(created.docSignatureId).toBeTruthy();

    const [batchAfterFinalize] = await db
      .select({ qtyAvailable: modInventoryBatches.qtyAvailable })
      .from(modInventoryBatches)
      .where(eq(modInventoryBatches.id, batchId));
    expect(batchAfterFinalize?.qtyAvailable).toBe("6.0000");

    // Link a BILLED LR to test detach + revert
    const lrId = nodeCrypto.randomUUID();
    await db.insert(modLogisticsLrs).values({
      id: lrId,
      tenantId,
      lrNumber: `LR/LINK/${nodeCrypto.randomBytes(2).toString("hex")}`,
      consignorId: partyId,
      consigneeId: partyId,
      originCity: "Nagpur",
      destinationCity: "Pune",
      paymentType: "TBB",
      descriptionOfGoods: "Cartons",
      packagesCount: 4,
      actualWeightKg: "50.0000",
      chargedWeightKg: "50.0000",
      freightAmount: "1000.00",
      totalFreight: "1000.00",
      status: "BILLED",
      invoiceId: created.invoiceId,
      customFieldsJson: {},
    });

    const cancelled = await cancelInvoiceAction({ invoiceId: created.invoiceId, reason: "Entered wrong qty" });
    expect(cancelled.wasFinalized).toBe(true);
    expect(cancelled.restoredMovements).toBe(1);

    const [batchRestored] = await db
      .select({ qtyAvailable: modInventoryBatches.qtyAvailable })
      .from(modInventoryBatches)
      .where(eq(modInventoryBatches.id, batchId));
    expect(batchRestored?.qtyAvailable).toBe("10.0000");

    const [lrReverted] = await db
      .select({ status: modLogisticsLrs.status, invoiceId: modLogisticsLrs.invoiceId })
      .from(modLogisticsLrs)
      .where(eq(modLogisticsLrs.id, lrId));
    expect(lrReverted?.status).toBe("POD_VERIFIED");
    expect(lrReverted?.invoiceId).toBeNull();

    const [sig] = await db
      .select({ revokedAt: coreDocumentSignatures.revokedAt })
      .from(coreDocumentSignatures)
      .where(eq(coreDocumentSignatures.docId, created.docSignatureId!));
    expect(sig?.revokedAt).not.toBeNull();

    const ledgerRows = await db
      .select({ entryType: coreLedgerEntries.entryType, balanceAfter: coreLedgerEntries.balanceAfter })
      .from(coreLedgerEntries)
      .where(and(eq(coreLedgerEntries.tenantId, tenantId), eq(coreLedgerEntries.refId, created.invoiceId)));
    expect(ledgerRows.some((r) => r.entryType === "ADJUSTMENT" && r.balanceAfter === "0.00")).toBe(true);

    // Second cancel attempt is rejected
    await expect(cancelInvoiceAction({ invoiceId: created.invoiceId, reason: "Again" })).rejects.toThrow(/CANCELLED/i);
  });

  it("auto-drafts FREIGHT_INVOICE only for TBB LRs and persists signatureDataUrl on POD verification", async () => {
    const paidLrId = nodeCrypto.randomUUID();
    const tbbLrId = nodeCrypto.randomUUID();
    const sigImg = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

    await db.insert(modLogisticsLrs).values([
      {
        id: paidLrId,
        tenantId,
        lrNumber: `LR/PAID/${nodeCrypto.randomBytes(2).toString("hex")}`,
        consignorId: partyId,
        consigneeId: partyId,
        originCity: "Nagpur",
        destinationCity: "Mumbai",
        paymentType: "PAID",
        descriptionOfGoods: "Paid Goods",
        packagesCount: 2,
        actualWeightKg: "20.0000",
        chargedWeightKg: "20.0000",
        freightAmount: "500.00",
        totalFreight: "500.00",
        status: "BOOKED",
        customFieldsJson: {},
      },
      {
        id: tbbLrId,
        tenantId,
        lrNumber: `LR/TBB/${nodeCrypto.randomBytes(2).toString("hex")}`,
        consignorId: partyId,
        consigneeId: partyId,
        originCity: "Nagpur",
        destinationCity: "Delhi",
        paymentType: "TBB",
        descriptionOfGoods: "TBB Goods",
        packagesCount: 5,
        actualWeightKg: "100.0000",
        chargedWeightKg: "100.0000",
        freightAmount: "2000.00",
        totalFreight: "2000.00",
        status: "BOOKED",
        customFieldsJson: {},
      },
    ]);

    // requirePodSignature is true -> missing signature must fail
    await expect(
      verifyPodAction({ lrId: paidLrId, receivedByName: "Ramesh" }),
    ).rejects.toThrow(/signature/i);

    await verifyPodAction({ lrId: paidLrId, receivedByName: "Ramesh", signatureDataUrl: sigImg });
    const [paidLrAfter] = await db.select().from(modLogisticsLrs).where(eq(modLogisticsLrs.id, paidLrId));
    expect(paidLrAfter?.status).toBe("POD_VERIFIED");
    expect(paidLrAfter?.invoiceId).toBeNull(); // PAID LR MUST NOT auto-draft invoice

    const [podRow] = await db
      .select({ signatureDataUrl: modLogisticsPods.signatureDataUrl })
      .from(modLogisticsPods)
      .where(eq(modLogisticsPods.lrId, paidLrId));
    expect(podRow?.signatureDataUrl).toBe(sigImg);

    await verifyPodAction({ lrId: tbbLrId, receivedByName: "Suresh", signatureDataUrl: sigImg });
    const [tbbLrAfter] = await db.select().from(modLogisticsLrs).where(eq(modLogisticsLrs.id, tbbLrId));
    expect(tbbLrAfter?.status).toBe("POD_VERIFIED");
    expect(tbbLrAfter?.invoiceId).toBeTruthy();

    const [autoInv] = await db
      .select({ invoiceNumber: modBillingInvoices.invoiceNumber, invoiceType: modBillingInvoices.invoiceType, taxMode: modBillingInvoices.taxMode })
      .from(modBillingInvoices)
      .where(eq(modBillingInvoices.id, tbbLrAfter!.invoiceId!));
    expect(autoInv?.invoiceNumber).toMatch(/^FRT\//);
    expect(autoInv?.invoiceType).toBe("FREIGHT_INVOICE");
    expect(autoInv?.taxMode).toBe("NON_GST");
  });

  it("cancels booked LR cleanly and rejects cancelling already-delivered LR", async () => {
    const lrId = nodeCrypto.randomUUID();
    await db.insert(modLogisticsLrs).values({
      id: lrId,
      tenantId,
      lrNumber: `LR/CAN/${nodeCrypto.randomBytes(2).toString("hex")}`,
      consignorId: partyId,
      consigneeId: partyId,
      originCity: "Nagpur",
      destinationCity: "Wardha",
      paymentType: "TO_PAY",
      descriptionOfGoods: "Boxes",
      packagesCount: 1,
      actualWeightKg: "10.0000",
      chargedWeightKg: "10.0000",
      freightAmount: "300.00",
      totalFreight: "300.00",
      status: "BOOKED",
      customFieldsJson: {},
    });

    const res = await cancelLrAction({ lrId, reason: "Cancelled by sender" });
    expect(res.ok).toBe(true);

    const [cancelled] = await db
      .select({ status: modLogisticsLrs.status })
      .from(modLogisticsLrs)
      .where(eq(modLogisticsLrs.id, lrId));
    expect(cancelled?.status).toBe("CANCELLED");

    await expect(cancelLrAction({ lrId, reason: "Again" })).rejects.toThrow(/BOOKED/i);
  });

  it("deducts full shortfall onto last batch when allowNegativeStock is enabled", async () => {
    await db
      .update(tenantModules)
      .set({ configJson: { autoFefoSelection: true, allowNegativeStock: true, enforceBatchExpiry: false } })
      .where(and(eq(tenantModules.tenantId, tenantId), eq(tenantModules.moduleKey, "inventory")));

    const negItemId = nodeCrypto.randomUUID();
    await db.insert(coreCatalogItems).values({
      id: negItemId,
      tenantId,
      sku: `NEG-${nodeCrypto.randomBytes(2).toString("hex").toUpperCase()}`,
      name: "Negative Stock Item",
      unit: "PCS",
      trackBatches: true,
      customFieldsJson: {},
      active: true,
    });
    const b1 = nodeCrypto.randomUUID();
    await db.insert(modInventoryBatches).values({
      id: b1,
      tenantId,
      itemId: negItemId,
      godownId,
      batchNumber: "NEG-B1",
      qtyAvailable: "3.0000",
      unitCost: "10.00",
      mrp: "20.00",
      customFieldsJson: {},
    });

    await db.transaction(async (tx) => {
      await emitHook(
        "invoice.finalized",
        {
          tenantId,
          invoiceId: nodeCrypto.randomUUID(),
          invoiceNumber: "INV/NEG/001",
          partyId,
          grandTotal: "100.00",
          actorUserId: mockState.ctx.userId,
          lines: [{ itemId: negItemId, batchId: null, godownId: null, description: "Negative Stock Item", qty: "8.0000" }],
        },
        tx,
      );
    });

    const [after] = await db
      .select({ qtyAvailable: modInventoryBatches.qtyAvailable })
      .from(modInventoryBatches)
      .where(eq(modInventoryBatches.id, b1));
    expect(after?.qtyAvailable).toBe("-5.0000");
  });

  it("flips event booking to RETURNED only after ALL items are accounted for", async () => {
    const bkgId = nodeCrypto.randomUUID();
    const item1 = nodeCrypto.randomUUID();
    const item2 = nodeCrypto.randomUUID();
    await db.insert(modEventBookings).values({
      id: bkgId,
      tenantId,
      bookingNumber: `EVT/GAP/${nodeCrypto.randomBytes(2).toString("hex")}`,
      eventName: "Reception",
      clientName: "Client",
      venue: "Hall",
      eventDate: "2026-12-29",
      returnDate: "2026-12-30",
      quotedAmount: "10000.00",
      damageCharge: "0.00",
      status: "BOOKED",
    });
    await db.insert(modEventBookingItems).values([
      { id: item1, tenantId, bookingId: bkgId, itemName: "Chairs", qtyIssued: 10, qtyReturned: 0, qtyDamaged: 0, damageRate: "100.00" },
      { id: item2, tenantId, bookingId: bkgId, itemName: "Tables", qtyIssued: 5, qtyReturned: 0, qtyDamaged: 0, damageRate: "300.00" },
    ]);

    await recordEventReturnAction({ itemId: item1, qtyReturned: 9, qtyDamaged: 1 });
    const [mid] = await db.select({ status: modEventBookings.status, dmg: modEventBookings.damageCharge }).from(modEventBookings).where(eq(modEventBookings.id, bkgId));
    expect(mid?.status).toBe("BOOKED"); // item2 still pending!
    expect(mid?.dmg).toBe("100.00");

    await recordEventReturnAction({ itemId: item2, qtyReturned: 5, qtyDamaged: 0 });
    const [done] = await db.select({ status: modEventBookings.status }).from(modEventBookings).where(eq(modEventBookings.id, bkgId));
    expect(done?.status).toBe("RETURNED");
  });

  it("maps duplicate unique-key violations cleanly and preserves device key hashes on module config update", async () => {
    const dupSku = `DUP-${nodeCrypto.randomBytes(2).toString("hex").toUpperCase()}`;
    await createCatalogItemAction({ sku: dupSku, name: "Item 1", unit: "PCS", salePrice: 10, taxRate: 0 });
    await expect(
      createCatalogItemAction({ sku: dupSku, name: "Item 2", unit: "PCS", salePrice: 10, taxRate: 0 }),
    ).rejects.toThrow(/already exists/i);

    const dupCode = `G-${nodeCrypto.randomBytes(2).toString("hex").toUpperCase()}`;
    await createGodownAction({ code: dupCode, name: "Godown 1" });
    await expect(createGodownAction({ code: dupCode, name: "Godown 2" })).rejects.toThrow(/already exists/i);

    const reg = `MH31Z${Math.floor(1000 + Math.random() * 9000)}`;
    await createVehicleAction({ regNumber: reg, vehicleType: "Truck", capacityTon: 10 });
    await expect(
      createVehicleAction({ regNumber: reg, vehicleType: "Truck", capacityTon: 10 }),
    ).rejects.toThrow(/already registered/i);

    // Ensure duplicate key error helper works directly against real mysql2 error
    const sampleCode = `LAB-${nodeCrypto.randomBytes(2).toString("hex").toUpperCase()}`;
    await db.insert(modLabReferrals).values({
      id: nodeCrypto.randomUUID(),
      tenantId,
      sampleCode,
      patientName: "Patient One",
      testPanel: "CBC",
      referringDoctor: "Dr A",
      status: "SHARED",
    });
    try {
      await db.insert(modLabReferrals).values({
        id: nodeCrypto.randomUUID(),
        tenantId,
        sampleCode,
        patientName: "Patient Two",
        testPanel: "CBC",
        referringDoctor: "Dr A",
        status: "REPORT_READY",
      });
      throw new Error("Expected duplicate key error");
    } catch (err) {
      expect(isDuplicateKeyError(err)).toBe(true);
    }

    // Verify duplicate watcher upsert preserves SHARED status (never regresses to REPORT_READY)
    await db
      .insert(modLabReferrals)
      .values({
        id: nodeCrypto.randomUUID(),
        tenantId,
        sampleCode,
        patientName: "Patient One",
        testPanel: "CBC",
        referringDoctor: "Dr A",
        reportFileName: "updated.pdf",
        reportIngestSource: "WATCHER",
        status: "REPORT_READY",
      })
      .onDuplicateKeyUpdate({
        set: {
          reportFileName: "updated.pdf",
          reportIngestSource: "WATCHER",
          status: sql`CASE WHEN ${modLabReferrals.status} = 'SHARED' THEN 'SHARED' ELSE 'REPORT_READY' END`,
        },
      });
    const [labAfter] = await db
      .select({ status: modLabReferrals.status, reportFileName: modLabReferrals.reportFileName })
      .from(modLabReferrals)
      .where(and(eq(modLabReferrals.tenantId, tenantId), eq(modLabReferrals.sampleCode, sampleCode)));
    expect(labAfter?.status).toBe("SHARED");
    expect(labAfter?.reportFileName).toBe("updated.pdf");

    // updateModuleConfigAction must preserve existing device key fields
    await updateModuleConfigAction({
      tenantId,
      moduleKey: "clinic_ipd",
      config: { defaultReferralPct: 20 },
    });
    const [modAfter] = await db
      .select({ configJson: tenantModules.configJson })
      .from(tenantModules)
      .where(and(eq(tenantModules.tenantId, tenantId), eq(tenantModules.moduleKey, "clinic_ipd")));
    const cfgAfter = modAfter?.configJson as Record<string, unknown>;
    expect(cfgAfter.defaultReferralPct).toBe(20);
    expect(cfgAfter.integrationTokenHash).toBe("sha3-secret-hash");
    expect(cfgAfter.integrationTokenPrefix).toBe("obaf_dev_keep");
  });
});
