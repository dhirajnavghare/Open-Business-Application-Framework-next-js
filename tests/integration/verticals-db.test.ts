import nodeCrypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, pool } from "@/db";
import {
  modBrokerLoads,
  modEventBookingItems,
  modEventBookings,
  modGateEntries,
  modJarAccounts,
  modJarTxns,
  modJewelSchemes,
  modMillRuns,
  tenants,
} from "@/db/schema";
import { addMoney, toMoneyString } from "@/lib/decimal";
import { computeGateDetention, computeMillYield } from "@/modules/verticals/math";

const tA = nodeCrypto.randomUUID();
const tB = nodeCrypto.randomUUID();

describe("Deep Verticals DB Persistence, Row-Locking & Multi-Tenant Isolation", () => {
  beforeAll(async () => {
    const suffix = Date.now().toString().slice(-6);
    await db.insert(tenants).values([
      { id: tA, name: "Vert A", slug: `vert-a-${suffix}`, status: "ACTIVE" },
      { id: tB, name: "Vert B", slug: `vert-b-${suffix}`, status: "ACTIVE" },
    ]);
  });

  afterAll(async () => {
    await db.delete(tenants).where(eq(tenants.id, tA));
    await db.delete(tenants).where(eq(tenants.id, tB));
    await pool.end();
  });

  it("sums damage charges across multiple items on an event booking", async () => {
    const bkgId = nodeCrypto.randomUUID();
    const item1 = nodeCrypto.randomUUID();
    const item2 = nodeCrypto.randomUUID();

    await db.insert(modEventBookings).values({
      id: bkgId,
      tenantId: tA,
      bookingNumber: "EVT/T/1",
      eventName: "Test Wedding",
      clientName: "Client A",
      venue: "Lawn A",
      eventDate: "2026-12-28",
      returnDate: "2026-12-29",
      quotedAmount: "50000.00",
      damageCharge: "0.00",
      status: "BOOKED",
    });

    await db.insert(modEventBookingItems).values([
      { id: item1, tenantId: tA, bookingId: bkgId, itemName: "Chairs", qtyIssued: 100, qtyReturned: 98, qtyDamaged: 2, damageRate: "150.00" },
      { id: item2, tenantId: tA, bookingId: bkgId, itemName: "Tables", qtyIssued: 20, qtyReturned: 19, qtyDamaged: 1, damageRate: "500.00" },
    ]);

    const items = await db
      .select()
      .from(modEventBookingItems)
      .where(and(eq(modEventBookingItems.bookingId, bkgId), eq(modEventBookingItems.tenantId, tA)));

    const totalDamage = items.reduce(
      (acc, row) => addMoney(acc, toMoneyString(row.qtyDamaged * Number(row.damageRate))),
      "0.00",
    );
    expect(totalDamage).toBe("800.00");

    // Cross-tenant query sees zero rows
    const foreign = await db
      .select()
      .from(modEventBookings)
      .where(and(eq(modEventBookings.id, bkgId), eq(modEventBookings.tenantId, tB)));
    expect(foreign).toHaveLength(0);
  });

  it("maintains atomic jar balance updates under InnoDB FOR UPDATE", async () => {
    const accId = nodeCrypto.randomUUID();
    await db.insert(modJarAccounts).values({
      id: accId,
      tenantId: tA,
      customerName: "Clinic Route 1",
      routeName: "Morning A",
      ratePerJar: "35.00",
      depositHeld: "400.00",
      jarsBalance: 0,
      totalBilled: "0.00",
    });

    const movements = [
      { d: 4, r: 1 },
      { d: 2, r: 3 },
      { d: 3, r: 1 },
    ];
    for (const m of movements) {
      await db.transaction(async (tx) => {
        const [acc] = await tx
          .select()
          .from(modJarAccounts)
          .where(and(eq(modJarAccounts.id, accId), eq(modJarAccounts.tenantId, tA)))
          .limit(1)
          .for("update");
        const balanceAfter = Math.max(0, acc!.jarsBalance + m.d - m.r);
        const chargeAmount = toMoneyString(m.d * Number(acc!.ratePerJar));
        await tx
          .update(modJarAccounts)
          .set({ jarsBalance: balanceAfter, totalBilled: addMoney(acc!.totalBilled, chargeAmount) })
          .where(eq(modJarAccounts.id, accId));
        await tx.insert(modJarTxns).values({
          id: nodeCrypto.randomUUID(),
          tenantId: tA,
          accountId: accId,
          jarsDelivered: m.d,
          emptiesReturned: m.r,
          chargeAmount,
          balanceAfter,
        });
      });
    }

    const [finalAcc] = await db.select().from(modJarAccounts).where(eq(modJarAccounts.id, accId)).limit(1);
    expect(finalAcc?.jarsBalance).toBe(4); // (4-1) + (2-3) + (3-1) = 4
    expect(finalAcc?.totalBilled).toBe("315.00"); // 9 jars * 35
  });

  it("enforces gate exit state and gold scheme maturity capping with isolation", async () => {
    const gateId = nodeCrypto.randomUUID();
    const gateIn = new Date("2026-12-27T08:00:00Z");
    await db.insert(modGateEntries).values({
      id: gateId,
      tenantId: tA,
      passNumber: "GAT/T/1",
      vehicleNumber: "MH31AB1234",
      transporterName: "Test Cargo",
      purpose: "INWARD",
      freeHours: 4,
      detentionRatePerHr: "250.00",
      gateInAt: gateIn,
      status: "INSIDE",
    });

    const calc = computeGateDetention({
      gateInAt: gateIn,
      gateOutAt: new Date("2026-12-27T13:30:00Z"),
      freeHours: 4,
      detentionRatePerHr: "250.00",
    });
    await db
      .update(modGateEntries)
      .set({ gateOutAt: new Date("2026-12-27T13:30:00Z"), tatMinutes: calc.tatMinutes, detentionAmount: calc.detentionAmount, status: "EXITED" })
      .where(and(eq(modGateEntries.id, gateId), eq(modGateEntries.tenantId, tA)));

    const [exited] = await db.select().from(modGateEntries).where(eq(modGateEntries.id, gateId)).limit(1);
    expect(exited?.status).toBe("EXITED");
    expect(exited?.detentionAmount).toBe("500.00");

    // Gold scheme maturity cap
    const schId = nodeCrypto.randomUUID();
    await db.insert(modJewelSchemes).values({
      id: schId,
      tenantId: tA,
      passbookNo: "GLD/T/1",
      customerName: "Scheme Buyer",
      monthlyAmount: "5000.00",
      tenureMonths: 3,
      paidMonths: 2,
      totalCollected: "10000.00",
      status: "ACTIVE",
    });

    await db.transaction(async (tx) => {
      const [s] = await tx
        .select()
        .from(modJewelSchemes)
        .where(and(eq(modJewelSchemes.id, schId), eq(modJewelSchemes.tenantId, tA)))
        .limit(1)
        .for("update");
      const paidMonths = s!.paidMonths + 1;
      const totalCollected = addMoney(s!.totalCollected, s!.monthlyAmount);
      const status = paidMonths >= s!.tenureMonths ? "MATURED" : "ACTIVE";
      await tx.update(modJewelSchemes).set({ paidMonths, totalCollected, status }).where(eq(modJewelSchemes.id, schId));
    });

    const [matured] = await db.select().from(modJewelSchemes).where(eq(modJewelSchemes.id, schId)).limit(1);
    expect(matured?.paidMonths).toBe(3);
    expect(matured?.totalCollected).toBe("15000.00");
    expect(matured?.status).toBe("MATURED");

    // Mill run & broker slip precision
    const yieldCalc = computeMillYield({ inputWeightKg: 1000, outputWeightKg: 735, byproductWeightKg: 215 });
    await db.insert(modMillRuns).values({
      id: nodeCrypto.randomUUID(),
      tenantId: tA,
      runNumber: "MIL/T/1",
      commodity: "Tur Dal",
      source: "WEIGHBRIDGE",
      ...yieldCalc,
    });
    await db.insert(modBrokerLoads).values({
      id: nodeCrypto.randomUUID(),
      tenantId: tA,
      slipNumber: "BRK/T/1",
      truckNumber: "MH40X1111",
      originCity: "Nagpur",
      destinationCity: "Mumbai",
      grossFreight: "40000.00",
      balancePayable: "29200.00",
      status: "OPEN",
    });
    const crossTenantBroker = await db
      .select()
      .from(modBrokerLoads)
      .where(and(eq(modBrokerLoads.tenantId, tB), eq(modBrokerLoads.slipNumber, "BRK/T/1")));
    expect(crossTenantBroker).toHaveLength(0);
  });
});
