import { and, asc, desc, eq } from "drizzle-orm";
import { db, type DbOrTx } from "@/db";
import {
  coreParties,
  modUnitsBookings,
  modUnitsGroups,
  modUnitsItems,
  modUnitsMeterReadings,
} from "@/db/schema";

export async function getBookingUnitsWorkspaceData(tenantId: string, conn: DbOrTx = db) {
  const groups = await conn
    .select()
    .from(modUnitsGroups)
    .where(and(eq(modUnitsGroups.tenantId, tenantId), eq(modUnitsGroups.active, true)))
    .orderBy(modUnitsGroups.name);

  const units = await conn
    .select()
    .from(modUnitsItems)
    .where(and(eq(modUnitsItems.tenantId, tenantId), eq(modUnitsItems.active, true)))
    .orderBy(asc(modUnitsItems.code));

  const bookings = await conn
    .select({
      id: modUnitsBookings.id,
      bookingNumber: modUnitsBookings.bookingNumber,
      unitId: modUnitsBookings.unitId,
      unitCode: modUnitsItems.code,
      partyName: coreParties.name,
      bookingType: modUnitsBookings.bookingType,
      shiftName: modUnitsBookings.shiftName,
      holdExpiresAt: modUnitsBookings.holdExpiresAt,
      amount: modUnitsBookings.amount,
      status: modUnitsBookings.status,
      startDate: modUnitsBookings.startDate,
    })
    .from(modUnitsBookings)
    .innerJoin(
      modUnitsItems,
      and(eq(modUnitsBookings.unitId, modUnitsItems.id), eq(modUnitsItems.tenantId, tenantId)),
    )
    .innerJoin(
      coreParties,
      and(eq(modUnitsBookings.partyId, coreParties.id), eq(coreParties.tenantId, tenantId)),
    )
    .where(eq(modUnitsBookings.tenantId, tenantId))
    .orderBy(desc(modUnitsBookings.createdAt))
    .limit(60);

  const meterReadings = await conn
    .select()
    .from(modUnitsMeterReadings)
    .where(eq(modUnitsMeterReadings.tenantId, tenantId))
    .orderBy(desc(modUnitsMeterReadings.readingDate))
    .limit(30);

  const parties = await conn
    .select({ id: coreParties.id, name: coreParties.name, phone: coreParties.phone })
    .from(coreParties)
    .where(and(eq(coreParties.tenantId, tenantId), eq(coreParties.active, true)))
    .orderBy(coreParties.name);

  return { groups, units, bookings, meterReadings, parties };
}
