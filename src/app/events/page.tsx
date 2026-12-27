import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { modEventBookingItems, modEventBookings } from "@/db/schema";
import { hasRolePermission, requireModule } from "@/core/security/guard";
import { todayIsoIst } from "@/lib/date-utils";
import { EventsWorkspace } from "@/modules/verticals/components/events-workspace";

export default async function EventsPage() {
  const { ctx, blueprint } = await requireModule("events_catering");
  const cfg = (blueprint.moduleConfigs.events_catering ?? {}) as Record<string, unknown>;
  const [bookings, items] = await Promise.all([
    db.select().from(modEventBookings).where(eq(modEventBookings.tenantId, ctx.tenantId)).orderBy(desc(modEventBookings.eventDate)),
    db.select().from(modEventBookingItems).where(eq(modEventBookingItems.tenantId, ctx.tenantId)),
  ]);

  const itemsByBooking = new Map<string, typeof items>();
  for (const item of items) {
    const arr = itemsByBooking.get(item.bookingId) ?? [];
    arr.push(item);
    itemsByBooking.set(item.bookingId, arr);
  }

  return (
    <EventsWorkspace
      todayIso={todayIsoIst()}
      canFinalize={hasRolePermission(ctx.tenantRole, "finalize")}
      warnOnOverlap={cfg.warnOnOverlappingEventDate !== false}
      bookings={bookings.map((b) => ({
        id: b.id,
        bookingNumber: b.bookingNumber,
        eventName: b.eventName,
        clientName: b.clientName,
        clientPhone: b.clientPhone,
        venue: b.venue,
        eventDate: b.eventDate,
        returnDate: b.returnDate,
        quotedAmount: b.quotedAmount,
        damageCharge: b.damageCharge,
        status: b.status,
        items: (itemsByBooking.get(b.id) ?? []).map((it) => ({
          id: it.id,
          itemName: it.itemName,
          qtyIssued: it.qtyIssued,
          qtyReturned: it.qtyReturned,
          qtyDamaged: it.qtyDamaged,
          damageRate: it.damageRate,
        })),
      }))}
    />
  );
}
