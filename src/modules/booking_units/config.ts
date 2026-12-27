import { bookingUnitsConfigSchema } from "@/core/config/modules";

export type BookingUnitsConfig = {
  gridMode: "STUDY_SEATS" | "PG_ROOMS" | "PLOT_LAYOUT";
  holdDurationHours: number;
  enableSubMeterSplitting: boolean;
  defaultElectricityRate: number;
  enableShiftBookings: boolean;
};

export function parseBookingUnitsConfig(raw: Record<string, unknown> | undefined): BookingUnitsConfig {
  return bookingUnitsConfigSchema.parse(raw ?? {}) as BookingUnitsConfig;
}
