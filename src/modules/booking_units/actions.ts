"use server";

import nodeCrypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  coreParties,
  modUnitsBookings,
  modUnitsGroups,
  modUnitsItems,
  modUnitsMeterReadings,
  tenantModules,
  tenants,
} from "@/db/schema";
import { requireActionContext } from "@/core/security/guard";
import { emitHook } from "@/core/hooks/registry";
import { dispatchTenantWebhooks } from "@/core/webhooks/dispatcher";
import { appendAuditLog } from "@/core/audit/chain";
import {
  formatScaled,
  mulQtyByRate,
  parseScaled,
  subQty,
  toMoneyString,
  toQtyString,
} from "@/lib/decimal";
import { parseBookingUnitsConfig } from "./config";
import { reserveUnitAtomically } from "./service";
import { logger } from "@/lib/logger";

const uuidSchema = z.string().uuid();

const createGroupSchema = z
  .object({
    name: z.string().min(2).max(140),
    groupType: z.enum(["STUDY_ROOM", "PG_FLOOR", "PLOT_LAYOUT"]),
    unitCount: z.coerce.number().int().min(1).max(120).default(12),
    prefix: z.string().min(1).max(8).default("S"),
    monthlyRent: z.coerce.number().min(0).max(10_000_000).default(800),
    basePrice: z.coerce.number().min(0).max(100_000_000).default(0),
    areaSqft: z.coerce.number().min(0).max(1_000_000).default(1200),
  })
  .strict();

export async function createUnitGroupAction(raw: unknown) {
  const ctx = await requireActionContext({
    moduleKey: "booking_units",
    permission: "write",
    rateLimitBucket: "units:group",
  });
  const input = createGroupSchema.parse(raw);

  const groupId = nodeCrypto.randomUUID();
  await db.transaction(async (tx) => {
    const cols = input.groupType === "PLOT_LAYOUT" ? 6 : 10;
    const cellW = input.groupType === "PLOT_LAYOUT" ? 110 : 68;
    const cellH = input.groupType === "PLOT_LAYOUT" ? 72 : 52;
    const gap = 12;

    await tx.insert(modUnitsGroups).values({
      id: groupId,
      tenantId: ctx.tenantId,
      name: input.name,
      groupType: input.groupType,
      layoutWidth: cols * (cellW + gap) + gap,
      layoutHeight: Math.ceil(input.unitCount / cols) * (cellH + gap) + gap,
      active: true,
    });

    const unitType =
      input.groupType === "STUDY_ROOM"
        ? "SEAT"
        : input.groupType === "PG_FLOOR"
          ? "BED"
          : "PLOT";

    const items = [];
    for (let i = 0; i < input.unitCount; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const code = `${input.prefix.toUpperCase()}-${String(i + 1).padStart(2, "0")}`;
      items.push({
        id: nodeCrypto.randomUUID(),
        tenantId: ctx.tenantId,
        groupId,
        code,
        label: `${unitType} ${i + 1}`,
        unitType,
        areaSqft: input.groupType === "PLOT_LAYOUT" ? toQtyString(input.areaSqft) : "0.0000",
        monthlyRent: toMoneyString(input.monthlyRent),
        basePrice: toMoneyString(input.basePrice),
        status: "AVAILABLE",
        svgX: gap + col * (cellW + gap),
        svgY: gap + row * (cellH + gap),
        svgW: cellW,
        svgH: cellH,
        metadataJson: {},
        active: true,
      });
    }
    await tx.insert(modUnitsItems).values(items);

    await appendAuditLog(
      {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        actorRole: ctx.tenantRole,
        action: "units.group_created",
        resourceType: "mod_units_group",
        resourceId: groupId,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        payload: { name: input.name, groupType: input.groupType, unitCount: input.unitCount },
      },
      tx,
    );
  });

  revalidatePath("/units");
  return { ok: true, groupId };
}

const bookUnitSchema = z
  .object({
    unitId: z.string().uuid(),
    partyId: z.string().uuid(),
    bookingType: z.enum(["SHIFT_SEAT", "BED_STAY", "PLOT_HOLD", "PLOT_SALE"]),
    shiftName: z.string().max(48).optional().default(""),
    amount: z.coerce.number().min(0).max(100_000_000).default(0),
    depositAmount: z.coerce.number().min(0).max(100_000_000).default(0),
    confirmImmediately: z.boolean().default(false),
    notes: z.string().max(400).optional().default(""),
  })
  .strict();

export async function bookUnitAction(raw: unknown) {
  const ctx = await requireActionContext({
    moduleKey: "booking_units",
    permission: "write",
    rateLimitBucket: "units:book",
  });
  const input = bookUnitSchema.parse(raw);

  const res = await reserveUnitAtomically({
    tenantId: ctx.tenantId,
    unitId: input.unitId,
    partyId: input.partyId,
    bookingType: input.bookingType,
    shiftName: input.shiftName,
    amount: toMoneyString(input.amount),
    depositAmount: toMoneyString(input.depositAmount),
    confirmImmediately: input.confirmImmediately,
    notes: input.notes,
    actorUserId: ctx.userId,
    actorRole: ctx.tenantRole,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
  });

  if (input.confirmImmediately) {
    await dispatchTenantWebhooks({
      tenantId: ctx.tenantId,
      eventType: "booking.confirmed",
      payload: {
        bookingId: res.bookingId,
        bookingNumber: res.bookingNumber,
        unitId: input.unitId,
        partyId: input.partyId,
        amount: toMoneyString(input.amount),
      },
    }).catch((err) => {
      logger.error({ err, tenantId: ctx.tenantId, bookingId: res.bookingId }, "Webhook dispatch failed after booking.confirmed");
    });
  }

  revalidatePath("/units");
  return res;
}

export async function releaseUnitHoldAction(rawBookingId: string) {
  const ctx = await requireActionContext({
    moduleKey: "booking_units",
    permission: "write",
    rateLimitBucket: "units:release",
  });
  const bookingId = uuidSchema.parse(rawBookingId);

  await db.transaction(async (tx) => {
    // Canonical lock order: lock parent tenants row first to avoid AB-BA deadlocks with appendAuditLog
    await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1).for("update");
    const [peek] = await tx
      .select({ unitId: modUnitsBookings.unitId })
      .from(modUnitsBookings)
      .where(and(eq(modUnitsBookings.id, bookingId), eq(modUnitsBookings.tenantId, ctx.tenantId)))
      .limit(1);
    if (!peek) throw new Error("Booking not found.");

    await tx
      .select({ id: modUnitsItems.id })
      .from(modUnitsItems)
      .where(and(eq(modUnitsItems.id, peek.unitId), eq(modUnitsItems.tenantId, ctx.tenantId)))
      .limit(1)
      .for("update");

    const [bkg] = await tx
      .select()
      .from(modUnitsBookings)
      .where(and(eq(modUnitsBookings.id, bookingId), eq(modUnitsBookings.tenantId, ctx.tenantId)))
      .limit(1)
      .for("update");
    if (!bkg) throw new Error("Booking not found.");
    // Only HELD bookings can be released via hold-release (never CONFIRMED/SOLD plots!)
    if (bkg.status !== "HELD") {
      throw new Error(`Cannot release booking in status "${bkg.status}". Only HELD bookings may be released.`);
    }
    await tx
      .update(modUnitsBookings)
      .set({ status: "RELEASED", updatedAt: new Date() })
      .where(eq(modUnitsBookings.id, bkg.id));

    const remainingActive = await tx
      .select({ id: modUnitsBookings.id, status: modUnitsBookings.status })
      .from(modUnitsBookings)
      .where(and(eq(modUnitsBookings.unitId, bkg.unitId), eq(modUnitsBookings.tenantId, ctx.tenantId)));
    const hasOtherActive = remainingActive.some(
      (r) => r.id !== bkg.id && (r.status === "HELD" || r.status === "CONFIRMED"),
    );
    if (!hasOtherActive) {
      await tx
        .update(modUnitsItems)
        .set({ status: "AVAILABLE", updatedAt: new Date() })
        .where(and(eq(modUnitsItems.id, bkg.unitId), eq(modUnitsItems.tenantId, ctx.tenantId)));
    }

    await appendAuditLog(
      {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        actorRole: ctx.tenantRole,
        action: "booking.hold_released",
        resourceType: "mod_units_booking",
        resourceId: bkg.id,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        payload: { bookingNumber: bkg.bookingNumber },
      },
      tx,
    );
  });
  revalidatePath("/units");
  return { ok: true };
}

export async function confirmUnitHoldAction(rawBookingId: string) {
  const ctx = await requireActionContext({
    moduleKey: "booking_units",
    permission: "write",
    rateLimitBucket: "units:confirm",
  });
  const bookingId = uuidSchema.parse(rawBookingId);

  const res = await db.transaction(async (tx) => {
    await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1).for("update");
    const [peek] = await tx
      .select({ unitId: modUnitsBookings.unitId })
      .from(modUnitsBookings)
      .where(and(eq(modUnitsBookings.id, bookingId), eq(modUnitsBookings.tenantId, ctx.tenantId)))
      .limit(1);
    if (!peek) throw new Error("Booking not found.");

    const [unit] = await tx
      .select()
      .from(modUnitsItems)
      .where(and(eq(modUnitsItems.id, peek.unitId), eq(modUnitsItems.tenantId, ctx.tenantId)))
      .limit(1)
      .for("update");
    if (!unit) throw new Error("Unit not found.");

    const [bkg] = await tx
      .select()
      .from(modUnitsBookings)
      .where(and(eq(modUnitsBookings.id, bookingId), eq(modUnitsBookings.tenantId, ctx.tenantId)))
      .limit(1)
      .for("update");
    if (!bkg) throw new Error("Booking not found.");
    if (bkg.status !== "HELD") {
      throw new Error(`Only HELD bookings can be confirmed (current status: "${bkg.status}").`);
    }
    if (bkg.holdExpiresAt && new Date(bkg.holdExpiresAt).getTime() < Date.now()) {
      await tx
        .update(modUnitsBookings)
        .set({ status: "EXPIRED", updatedAt: new Date() })
        .where(eq(modUnitsBookings.id, bkg.id));
      const remainingActive = await tx
        .select({ id: modUnitsBookings.id, status: modUnitsBookings.status })
        .from(modUnitsBookings)
        .where(and(eq(modUnitsBookings.unitId, unit.id), eq(modUnitsBookings.tenantId, ctx.tenantId)));
      const hasOtherActive = remainingActive.some(
        (r) => r.id !== bkg.id && (r.status === "HELD" || r.status === "CONFIRMED"),
      );
      if (!hasOtherActive) {
        await tx
          .update(modUnitsItems)
          .set({ status: "AVAILABLE", updatedAt: new Date() })
          .where(and(eq(modUnitsItems.id, unit.id), eq(modUnitsItems.tenantId, ctx.tenantId)));
      }
      await appendAuditLog(
        {
          tenantId: ctx.tenantId,
          actorUserId: ctx.userId,
          actorRole: ctx.tenantRole,
          action: "booking.hold_expired",
          resourceType: "mod_units_booking",
          resourceId: bkg.id,
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
          payload: { bookingNumber: bkg.bookingNumber, unitCode: unit.code },
        },
        tx,
      );
      // Return normally so the EXPIRED/AVAILABLE updates COMMIT rather than rolling back!
      return { ok: false as const, expired: true as const, unitCode: unit.code };
    }

    const nextUnitStatus = bkg.bookingType === "PLOT_SALE" ? "SOLD" : "OCCUPIED";
    const now = new Date();
    await tx
      .update(modUnitsBookings)
      .set({ status: "CONFIRMED", holdExpiresAt: null, updatedAt: now })
      .where(eq(modUnitsBookings.id, bkg.id));
    await tx
      .update(modUnitsItems)
      .set({ status: nextUnitStatus, updatedAt: now })
      .where(and(eq(modUnitsItems.id, unit.id), eq(modUnitsItems.tenantId, ctx.tenantId)));

    await emitHook(
      "booking.confirmed",
      {
        tenantId: ctx.tenantId,
        bookingId: bkg.id,
        bookingNumber: bkg.bookingNumber,
        unitId: unit.id,
        partyId: bkg.partyId,
        amount: bkg.amount,
        actorUserId: ctx.userId,
      },
      tx,
    );

    await appendAuditLog(
      {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        actorRole: ctx.tenantRole,
        action: "booking.hold_confirmed",
        resourceType: "mod_units_booking",
        resourceId: bkg.id,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        payload: { bookingNumber: bkg.bookingNumber, unitCode: unit.code, nextUnitStatus },
      },
      tx,
    );

    return {
      ok: true as const,
      expired: false as const,
      bookingId: bkg.id,
      bookingNumber: bkg.bookingNumber,
      unitId: unit.id,
      partyId: bkg.partyId,
      amount: bkg.amount,
      nextUnitStatus,
    };
  });

  if (!res.ok && res.expired) {
    revalidatePath("/units");
    throw new Error(`Hold on ${res.unitCode} has expired and was released. Please create a new booking.`);
  }

  await dispatchTenantWebhooks({
    tenantId: ctx.tenantId,
    eventType: "booking.confirmed",
    payload: {
      bookingId: res.bookingId,
      bookingNumber: res.bookingNumber,
      unitId: res.unitId,
      partyId: res.partyId,
      amount: res.amount,
    },
  }).catch((err) => {
    logger.error({ err, tenantId: ctx.tenantId, bookingId: res.bookingId }, "Webhook dispatch failed after hold confirm");
  });

  revalidatePath("/units");
  return res;
}

/**
 * Checks out or vacates a CONFIRMED occupancy booking (SEAT/BED/ROOM) or cancels a confirmed hold.
 * Refuses to vacate SOLD plots via routine checkout.
 */
export async function checkoutBookingAction(rawBookingId: string, mode: "CHECKOUT" | "CANCEL" = "CHECKOUT") {
  const ctx = await requireActionContext({
    moduleKey: "booking_units",
    permission: "write",
    rateLimitBucket: "units:checkout",
  });
  const bookingId = uuidSchema.parse(rawBookingId);
  const nextStatus = mode === "CANCEL" ? "CANCELLED" : "CHECKED_OUT";

  await db.transaction(async (tx) => {
    await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1).for("update");
    const [peek] = await tx
      .select({ unitId: modUnitsBookings.unitId })
      .from(modUnitsBookings)
      .where(and(eq(modUnitsBookings.id, bookingId), eq(modUnitsBookings.tenantId, ctx.tenantId)))
      .limit(1);
    if (!peek) throw new Error("Booking not found.");

    const [unit] = await tx
      .select()
      .from(modUnitsItems)
      .where(and(eq(modUnitsItems.id, peek.unitId), eq(modUnitsItems.tenantId, ctx.tenantId)))
      .limit(1)
      .for("update");
    if (!unit) throw new Error("Unit not found.");

    const [bkg] = await tx
      .select()
      .from(modUnitsBookings)
      .where(and(eq(modUnitsBookings.id, bookingId), eq(modUnitsBookings.tenantId, ctx.tenantId)))
      .limit(1)
      .for("update");
    if (!bkg) throw new Error("Booking not found.");
    if (bkg.status !== "CONFIRMED") {
      throw new Error(`Only CONFIRMED bookings can be checked out/cancelled (current: "${bkg.status}").`);
    }
    if (bkg.bookingType === "PLOT_SALE" && mode === "CHECKOUT") {
      throw new Error("Sold plots cannot be checked out; cancel with admin review if reversing a sale.");
    }

    const now = new Date();
    await tx
      .update(modUnitsBookings)
      .set({ status: nextStatus, endDate: now, updatedAt: now })
      .where(eq(modUnitsBookings.id, bkg.id));

    const remainingActive = await tx
      .select({ id: modUnitsBookings.id, status: modUnitsBookings.status })
      .from(modUnitsBookings)
      .where(and(eq(modUnitsBookings.unitId, unit.id), eq(modUnitsBookings.tenantId, ctx.tenantId)));
    const hasOtherActive = remainingActive.some(
      (r) => r.id !== bkg.id && (r.status === "HELD" || r.status === "CONFIRMED"),
    );
    if (!hasOtherActive) {
      await tx
        .update(modUnitsItems)
        .set({ status: "AVAILABLE", updatedAt: now })
        .where(and(eq(modUnitsItems.id, unit.id), eq(modUnitsItems.tenantId, ctx.tenantId)));
    }

    await appendAuditLog(
      {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        actorRole: ctx.tenantRole,
        action: mode === "CANCEL" ? "booking.cancelled" : "booking.checked_out",
        resourceType: "mod_units_booking",
        resourceId: bkg.id,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        payload: { bookingNumber: bkg.bookingNumber, unitCode: unit.code, previousStatus: bkg.status },
      },
      tx,
    );
  });

  revalidatePath("/units");
  revalidatePath("/dashboard");
  return { ok: true, status: nextStatus };
}

const meterSchema = z
  .object({
    groupId: z.string().uuid(),
    meterCode: z.string().min(1).max(48),
    previousReading: z.coerce.number().min(0).max(10_000_000),
    currentReading: z.coerce.number().min(0).max(10_000_000),
    ratePerUnit: z.coerce.number().positive().max(1000),
  })
  .strict()
  .refine((m) => (m.currentReading - m.previousReading) * m.ratePerUnit <= 9_999_999_999.99, {
    message: "Meter charge exceeds supported maximum.",
  });

export async function recordMeterReadingAction(raw: unknown) {
  const ctx = await requireActionContext({
    moduleKey: "booking_units",
    permission: "write",
    rateLimitBucket: "units:meter",
  });
  const input = meterSchema.parse(raw);

  const [modRow] = await db
    .select({ configJson: tenantModules.configJson })
    .from(tenantModules)
    .where(and(eq(tenantModules.tenantId, ctx.tenantId), eq(tenantModules.moduleKey, "booking_units")))
    .limit(1);
  if (!parseBookingUnitsConfig(modRow?.configJson).enableSubMeterSplitting) {
    throw new Error("Electricity sub-meter auto-splitting is disabled for this tenant.");
  }

  const [group] = await db
    .select({ id: modUnitsGroups.id })
    .from(modUnitsGroups)
    .where(and(eq(modUnitsGroups.id, input.groupId), eq(modUnitsGroups.tenantId, ctx.tenantId)))
    .limit(1);
  if (!group) throw new Error("Unit layout group not found in this tenant.");

  if (input.currentReading < input.previousReading) {
    throw new Error("Current meter reading cannot be less than previous reading.");
  }

  const consumed = subQty(input.currentReading, input.previousReading);
  const totalCharge = mulQtyByRate(consumed, toMoneyString(input.ratePerUnit));

  const activeOccupants = await db
    .select({ partyId: coreParties.id, partyName: coreParties.name })
    .from(modUnitsBookings)
    .innerJoin(
      modUnitsItems,
      and(eq(modUnitsBookings.unitId, modUnitsItems.id), eq(modUnitsItems.tenantId, ctx.tenantId)),
    )
    .innerJoin(
      coreParties,
      and(eq(modUnitsBookings.partyId, coreParties.id), eq(coreParties.tenantId, ctx.tenantId)),
    )
    .where(
      and(
        eq(modUnitsBookings.tenantId, ctx.tenantId),
        eq(modUnitsItems.groupId, input.groupId),
        eq(modUnitsBookings.status, "CONFIRMED"),
      ),
    );

  const uniqueOccupants = Array.from(
    new Map(activeOccupants.map((o) => [o.partyId, o])).values(),
  );
  if (uniqueOccupants.length === 0) {
    throw new Error("No confirmed occupants found in this layout to split the sub-meter bill.");
  }

  const splitCount = uniqueOccupants.length;
  const totalPaise = parseScaled(totalCharge, 2);
  const baseSharePaise = totalPaise / BigInt(splitCount);
  const remainderPaise = totalPaise % BigInt(splitCount);

  const allocated = uniqueOccupants.map((occ, idx) => ({
    partyId: occ.partyId,
    partyName: occ.partyName,
    share: formatScaled(baseSharePaise + (BigInt(idx) < remainderPaise ? 1n : 0n), 2),
  }));

  const perOccupantShare = formatScaled(baseSharePaise, 2);
  const id = nodeCrypto.randomUUID();
  await db.transaction(async (tx) => {
    await tx.insert(modUnitsMeterReadings).values({
      id,
      tenantId: ctx.tenantId,
      groupId: input.groupId,
      meterCode: input.meterCode.toUpperCase(),
      previousReading: toQtyString(input.previousReading),
      currentReading: toQtyString(input.currentReading),
      consumedUnits: consumed,
      ratePerUnit: toMoneyString(input.ratePerUnit),
      totalCharge,
      splitCount,
      perOccupantShare,
      allocatedJson: allocated,
      createdBy: ctx.userId,
    });
    await appendAuditLog(
      {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        actorRole: ctx.tenantRole,
        action: "units.meter_recorded",
        resourceType: "mod_units_meter_reading",
        resourceId: id,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        payload: { meterCode: input.meterCode.toUpperCase(), totalCharge, splitCount },
      },
      tx,
    );
  });

  revalidatePath("/units");
  return { ok: true, id, totalCharge, perOccupantShare, splitCount };
}
