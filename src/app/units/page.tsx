import { requireModule } from "@/core/security/guard";
import { getBookingUnitsWorkspaceData } from "@/modules/booking_units/queries";
import { parseBookingUnitsConfig } from "@/modules/booking_units/config";
import { UnitsWorkspace } from "@/modules/booking_units/components/units-workspace";

export default async function UnitsPage() {
  const { ctx, blueprint } = await requireModule("booking_units");
  const cfg = parseBookingUnitsConfig(blueprint.moduleConfigs.booking_units);
  const data = await getBookingUnitsWorkspaceData(ctx.tenantId);
  return (
    <UnitsWorkspace
      gridMode={cfg.gridMode}
      defaultElectricityRate={cfg.defaultElectricityRate}
      holdDurationHours={cfg.holdDurationHours}
      enableSubMeterSplitting={cfg.enableSubMeterSplitting}
      enableShiftBookings={cfg.enableShiftBookings}
      groups={data.groups}
      units={data.units}
      bookings={data.bookings}
      meterReadings={data.meterReadings}
      parties={data.parties}
    />
  );
}
