import {
  boolean,
  decimal,
  index,
  int,
  json,
  mysqlTable,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";
import { coreParties, tenants } from "@/db/schema/core";
import { createdAtCol, idCol, nullableDatetimeCol, tenantIdCol, updatedAtCol } from "@/db/schema/helpers";

export const modUnitsGroups = mysqlTable(
  "mod_units_groups",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 140 }).notNull(),
    groupType: varchar("group_type", { length: 32 }).notNull(), // STUDY_ROOM | PG_FLOOR | PLOT_LAYOUT
    layoutWidth: int("layout_width").notNull().default(800),
    layoutHeight: int("layout_height").notNull().default(500),
    description: varchar("description", { length: 300 }),
    active: boolean("active").notNull().default(true),
    createdAt: createdAtCol(),
  },
  (t) => [index("idx_mod_units_groups_tenant").on(t.tenantId, t.groupType)],
);

export const modUnitsItems = mysqlTable(
  "mod_units_items",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    groupId: varchar("group_id", { length: 36 })
      .notNull()
      .references(() => modUnitsGroups.id, { onDelete: "cascade" }),
    code: varchar("code", { length: 32 }).notNull(),
    label: varchar("label", { length: 100 }).notNull(),
    unitType: varchar("unit_type", { length: 24 }).notNull(), // SEAT | BED | ROOM | PLOT
    areaSqft: decimal("area_sqft", { precision: 12, scale: 4 }).notNull().default("0.0000"),
    monthlyRent: decimal("monthly_rent", { precision: 12, scale: 2 }).notNull().default("0.00"),
    basePrice: decimal("base_price", { precision: 12, scale: 2 }).notNull().default("0.00"),
    shiftLabel: varchar("shift_label", { length: 48 }),
    status: varchar("status", { length: 24 }).notNull().default("AVAILABLE"), // AVAILABLE | HELD | OCCUPIED | SOLD | MAINTENANCE
    svgX: int("svg_x").notNull().default(0),
    svgY: int("svg_y").notNull().default(0),
    svgW: int("svg_w").notNull().default(80),
    svgH: int("svg_h").notNull().default(60),
    metadataJson: json("metadata_json").$type<Record<string, unknown>>().notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: createdAtCol(),
    updatedAt: updatedAtCol(),
  },
  (t) => [
    uniqueIndex("uq_mod_units_code").on(t.tenantId, t.groupId, t.code),
    index("idx_mod_units_status").on(t.tenantId, t.status),
  ],
);

export const modUnitsBookings = mysqlTable(
  "mod_units_bookings",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    bookingNumber: varchar("booking_number", { length: 64 }).notNull(),
    unitId: varchar("unit_id", { length: 36 })
      .notNull()
      .references(() => modUnitsItems.id, { onDelete: "restrict" }),
    partyId: varchar("party_id", { length: 36 })
      .notNull()
      .references(() => coreParties.id, { onDelete: "restrict" }),
    bookingType: varchar("booking_type", { length: 32 }).notNull(), // SHIFT_SEAT | BED_STAY | PLOT_HOLD | PLOT_SALE
    shiftName: varchar("shift_name", { length: 48 }),
    startDate: createdAtCol("start_date"),
    endDate: nullableDatetimeCol("end_date"),
    holdExpiresAt: nullableDatetimeCol("hold_expires_at"),
    amount: decimal("amount", { precision: 12, scale: 2 }).notNull().default("0.00"),
    depositAmount: decimal("deposit_amount", { precision: 12, scale: 2 }).notNull().default("0.00"),
    status: varchar("status", { length: 24 }).notNull().default("HELD"), // HELD | CONFIRMED | RELEASED | EXPIRED | CANCELLED
    notes: varchar("notes", { length: 400 }),
    customFieldsJson: json("custom_fields_json").$type<Record<string, unknown>>().notNull(),
    createdBy: varchar("created_by", { length: 64 }),
    createdAt: createdAtCol(),
    updatedAt: updatedAtCol(),
  },
  (t) => [
    uniqueIndex("uq_mod_units_booking_num").on(t.tenantId, t.bookingNumber),
    index("idx_mod_units_bookings_unit").on(t.tenantId, t.unitId, t.status),
    index("idx_mod_units_bookings_status_exp").on(t.tenantId, t.status, t.holdExpiresAt),
    index("idx_mod_units_bookings_party").on(t.tenantId, t.partyId),
  ],
);

export const modUnitsMeterReadings = mysqlTable(
  "mod_units_meter_readings",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    groupId: varchar("group_id", { length: 36 })
      .notNull()
      .references(() => modUnitsGroups.id, { onDelete: "cascade" }),
    unitId: varchar("unit_id", { length: 36 }).references(() => modUnitsItems.id, {
      onDelete: "set null",
    }),
    meterCode: varchar("meter_code", { length: 48 }).notNull(),
    readingDate: createdAtCol("reading_date"),
    previousReading: decimal("previous_reading", { precision: 12, scale: 4 }).notNull(),
    currentReading: decimal("current_reading", { precision: 12, scale: 4 }).notNull(),
    consumedUnits: decimal("consumed_units", { precision: 12, scale: 4 }).notNull(),
    ratePerUnit: decimal("rate_per_unit", { precision: 12, scale: 2 }).notNull(),
    totalCharge: decimal("total_charge", { precision: 12, scale: 2 }).notNull(),
    splitCount: int("split_count").notNull().default(1),
    perOccupantShare: decimal("per_occupant_share", { precision: 12, scale: 2 }).notNull(),
    allocatedJson: json("allocated_json").$type<Array<{ partyId: string; partyName: string; share: string }>>().notNull(),
    createdBy: varchar("created_by", { length: 64 }),
    createdAt: createdAtCol(),
  },
  (t) => [index("idx_mod_units_meter_tenant").on(t.tenantId, t.groupId, t.readingDate)],
);
