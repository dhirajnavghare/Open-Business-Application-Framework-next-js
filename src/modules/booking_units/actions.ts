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
} from "@/db/schema";
import { requireActionContext } from "@/core/security/guard";
import { getNextDocumentNumber } from "@/core/sequences/next-number";
import { emitHook } from "@/core/hooks/registry";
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

const createGroupSchema = z
  .object({
    name: z.string().min(2).max(140),
    groupType: z.enum(["STUDY_ROOM", "PG_FLOOR", "PLOT_LAYOUT"]),
    unitCount: z.coerce.number().int().min(1).max(120).default(12),
    prefix: z.string().min(1).max(8).default("S"),
    monthlyRent: z.coerce.number().min(0).default(800),
    basePrice: z.coerce.number().min(0).default(0),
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
        areaSqft: input.groupType === "PLOT_LAYOUT" ? "1200.0000" : "0.0000",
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
    amount: z.coerce.number().min(0).default(0),
    depositAmount: z.coerce.number().min(0).default(0),
    confirmImmediately: z.boolean().default(false),
    notes: z.string().max(400).optional().default(""),
  })
  .strict();

/**
 * Core zero-double-booking transaction helper using InnoDB `SELECT ... FOR UPDATE`.
 * Exported cleanly for integration concurrency race testing against MariaDB & MySQL.
 */
export async function reserveUnitAtomically(params: {
  tenantId: string;
  unitId: string;
  partyId: string;
  bookingType: "SHIFT_SEAT" | "BED_STAY" | "PLOT_HOLD" | "PLOT_SALE";
  shiftName?: string;
  amount: string;
  depositAmount: string;
  confirmImmediately: boolean;
  notes?: string;
  actorUserId: string | null;
  actorRole?: string | null;
}) {
  return db.transaction(async (tx) => {
    const [unit] = await tx
      .select()
      .from(modUnitsItems)
      .where(and(eq(modUnitsItems.id, params.unitId), eq(modUnitsItems.tenantId, params.tenantId)))
      .limit(1)
      .for("update");

    if (!unit) throw new Error("Unit not found.");

    // Check if an existing hold expired
    if (unit.status === "HELD") {
      const activeHolds = await tx
        .select()
        .from(modUnitsBookings)
        .where(
          and(
            eq(modUnitsBookings.tenantId, params.tenantId),
            eq(modUnitsBookings.unitId, unit.id),
            eq(modUnitsBookings.status, "HELD"),
          ),
        )
        .for("update");

      const now = Date.now();
      let anyUnexpired = false;
      for (const h of activeHolds) {
        if (h.holdExpiresAt && new Date(h.holdExpiresAt).getTime() < now) {
          await tx
            .update(modUnitsBookings)
            .set({ status: "EXPIRED", updatedAt: new Date() })
            .where(eq(modUnitsBookings.id, h.id));
        } else {
          anyUnexpired = true;
        }
      }
      if (anyUnexpired) {
        throw new Error(`Unit ${unit.code} is already HELD by another booking.`);
      }
    } else if (unit.status !== "AVAILABLE") {
      throw new Error(`Unit ${unit.code} is currently ${unit.status} and cannot be booked.`);
    }

    const [modRow] = await tx
      .select({ configJson: tenantModules.configJson })
      .from(tenantModules)
      .where(
        and(eq(tenantModules.tenantId, params.tenantId), eq(tenantModules.moduleKey, "booking_units")),
      )
      .limit(1);
    const cfg = parseBookingUnitsConfig(modRow?.configJson);

    const bookingNumber = await getNextDocumentNumber(params.tenantId, "BOOKING", tx);
    const bookingId = nodeCrypto.randomUUID();
    const nowDate = new Date();
    const holdExpiresAt = params.confirmImmediately
      ? null
      : new Date(nowDate.getTime() + cfg.holdDurationHours * 3_600_000);

    const nextUnitStatus = params.confirmImmediately
      ? params.bookingType === "PLOT_SALE"
        ? "SOLD"
        : "OCCUPIED"
      : "HELD";

    await tx.insert(modUnitsBookings).values({
      id: bookingId,
      tenantId: params.tenantId,
      bookingNumber,
      unitId: unit.id,
      partyId: params.partyId,
      bookingType: params.bookingType,
      shiftName: params.shiftName || null,
      startDate: nowDate,
      holdExpiresAt,
      amount: toMoneyString(params.amount),
      depositAmount: toMoneyString(params.depositAmount),
      status: params.confirmImmediately ? "CONFIRMED" : "HELD",
      notes: params.notes || null,
      customFieldsJson: {},
      createdBy: params.actorUserId,
    });

    await tx
      .update(modUnitsItems)
      .set({ status: nextUnitStatus, updatedAt: nowDate })
      .where(eq(modUnitsItems.id, unit.id));

    if (params.confirmImmediately) {
      await emitHook(
        "booking.confirmed",
        {
          tenantId: params.tenantId,
          bookingId,
          bookingNumber,
          unitId: unit.id,
          partyId: params.partyId,
          amount: toMoneyString(params.amount),
          actorUserId: params.actorUserId,
        },
        tx,
      );
    }

    await appendAuditLog(
      {
        tenantId: params.tenantId,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole ?? "staff",
        action: params.confirmImmediately ? "booking.confirmed" : "booking.held",
        resourceType: "mod_units_booking",
        resourceId: bookingId,
        payload: { bookingNumber, unitCode: unit.code, nextUnitStatus },
      },
      tx,
    );

    return { ok: true, bookingId, bookingNumber, status: nextUnitStatus };
  });
}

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
  });

  revalidatePath("/units");
  return res;
}

export async function releaseUnitHoldAction(bookingId: string) {
  const ctx = await requireActionContext({
    moduleKey: "booking_units",
    permission: "write",
    rateLimitBucket: "units:release",
  });
  await db.transaction(async (tx) => {
    const [bkg] = await tx
      .select()
      .from(modUnitsBookings)
      .where(and(eq(modUnitsBookings.id, bookingId), eq(modUnitsBookings.tenantId, ctx.tenantId)))
      .limit(1)
      .for("update");
    if (!bkg) throw new Error("Booking not found.");
    await tx
      .update(modUnitsBookings)
      .set({ status: "RELEASED", updatedAt: new Date() })
      .where(eq(modUnitsBookings.id, bkg.id));
    await tx
      .update(modUnitsItems)
      .set({ status: "AVAILABLE", updatedAt: new Date() })
      .where(eq(modUnitsItems.id, bkg.unitId));
  });
  revalidatePath("/units");
  return { ok: true };
}

const meterSchema = z
  .object({
    groupId: z.string().uuid(),
    meterCode: z.string().min(1).max(48),
    previousReading: z.coerce.number().min(0),
    currentReading: z.coerce.number().min(0),
    ratePerUnit: z.coerce.number().positive(),
  })
  .strict();

export async function recordMeterReadingAction(raw: unknown) {
  const ctx = await requireActionContext({
    moduleKey: "booking_units",
    permission: "write",
    rateLimitBucket: "units:meter",
  });
  const input = meterSchema.parse(raw);
  if (input.currentReading < input.previousReading) {
    throw new Error("Current meter reading cannot be less than previous reading.");
  }

  const consumed = subQty(input.currentReading, input.previousReading);
  const totalCharge = mulQtyByRate(consumed, toMoneyString(input.ratePerUnit));

  // Find active occupants in this group to auto-split electricity bill exactly in paise
  const activeOccupants = await db
    .select({
      partyId: coreParties.id,
      partyName: coreParties.name,
    })
    .from(modUnitsBookings)
    .innerJoin(modUnitsItems, eq(modUnitsBookings.unitId, modUnitsItems.id))
    .innerJoin(coreParties, eq(modUnitsBookings.partyId, coreParties.id))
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
  const splitCount = Math.max(1, uniqueOccupants.length);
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
  await db.insert(modUnitsMeterReadings).values({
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

  revalidatePath("/units");
  return { ok: true, id, totalCharge, perOccupantShare, splitCount };
}
