import nodeCrypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  coreParties,
  modUnitsBookings,
  modUnitsItems,
  tenantModules,
  tenants,
} from "@/db/schema";
import { getNextDocumentNumber } from "@/core/sequences/next-number";
import { appendAuditLog } from "@/core/audit/chain";
import { emitHook } from "@/core/hooks/registry";
import { toMoneyString } from "@/lib/decimal";
import { parseBookingUnitsConfig } from "./config";

/**
 * Server-only unit reservation helper (intentionally NOT inside a `"use server"` file
 * so callers cannot invoke it directly as an unauthenticated Server Action).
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
  ipAddress?: string | null;
  userAgent?: string | null;
}) {
  return db.transaction(async (tx) => {
    // Canonical parent row lock prevents AB-BA deadlocks with sequence generation, confirm/release, and audit chain
    await tx
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.id, params.tenantId))
      .limit(1)
      .for("update");

    const [party] = await tx
      .select({ id: coreParties.id, active: coreParties.active })
      .from(coreParties)
      .where(and(eq(coreParties.id, params.partyId), eq(coreParties.tenantId, params.tenantId)))
      .limit(1);
    if (!party || !party.active) throw new Error("Active party not found in current tenant.");

    const [unit] = await tx
      .select()
      .from(modUnitsItems)
      .where(and(eq(modUnitsItems.id, params.unitId), eq(modUnitsItems.tenantId, params.tenantId)))
      .limit(1)
      .for("update");

    if (!unit || !unit.active) throw new Error("Active unit not found.");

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

    if (params.bookingType === "SHIFT_SEAT" && !cfg.enableShiftBookings) {
      throw new Error("Shift seat bookings are disabled for this tenant.");
    }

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
        ipAddress: params.ipAddress ?? null,
        userAgent: params.userAgent ?? null,
        payload: { bookingNumber, unitCode: unit.code, nextUnitStatus },
      },
      tx,
    );

    return { ok: true, bookingId, bookingNumber, status: nextUnitStatus };
  });
}
