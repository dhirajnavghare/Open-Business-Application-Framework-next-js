import {
  boolean,
  decimal,
  foreignKey,
  index,
  int,
  mysqlTable,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";
import { coreParties, tenants } from "./core";
import { createdAtCol, idCol, nullableDatetimeCol, tenantIdCol, updatedAtCol } from "./helpers";

/**
 * Deep Vertical Module Tables (46-App Master List — all EXECUTE NOW verticals).
 * Strict relational MariaDB 10.11+ & MySQL 8.4 LTS dual-compatible schemas:
 * - Zero SQL defaults on TEXT/JSON columns
 * - Money: DECIMAL(12,2) | Weights/Quantities: DECIMAL(12,4)
 * - Explicit short FK names (<= 64 chars)
 */

// 1. vertical_dalali (#05 Freight Broker Dalali & #06 Vendor Fleet Reconciliation P&L)
export const modBrokerLoads = mysqlTable(
  "mod_broker_loads",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    slipNumber: varchar("slip_number", { length: 48 }).notNull(),
    truckNumber: varchar("truck_number", { length: 32 }).notNull(),
    ownerPartyId: varchar("owner_party_id", { length: 36 }).references(() => coreParties.id, {
      onDelete: "restrict",
    }),
    originCity: varchar("origin_city", { length: 100 }).notNull(),
    destinationCity: varchar("destination_city", { length: 100 }).notNull(),
    grossFreight: decimal("gross_freight", { precision: 12, scale: 2 }).notNull(),
    advancePaid: decimal("advance_paid", { precision: 12, scale: 2 }).notNull().default("0.00"),
    dieselDeduction: decimal("diesel_deduction", { precision: 12, scale: 2 }).notNull().default("0.00"),
    dalaliPct: decimal("dalali_pct", { precision: 6, scale: 2 }).notNull().default("2.00"),
    dalaliAmount: decimal("dalali_amount", { precision: 12, scale: 2 }).notNull().default("0.00"),
    balancePayable: decimal("balance_payable", { precision: 12, scale: 2 }).notNull(),
    status: varchar("status", { length: 24 }).notNull().default("OPEN"), // OPEN | SETTLED
    createdBy: varchar("created_by", { length: 64 }),
    createdAt: createdAtCol(),
    updatedAt: updatedAtCol(),
  },
  (t) => [
    uniqueIndex("uq_broker_loads_slip").on(t.tenantId, t.slipNumber),
    index("idx_broker_loads_tenant_status").on(t.tenantId, t.status),
  ],
);

export const modFleetTrips = mysqlTable(
  "mod_fleet_trips",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    tripNumber: varchar("trip_number", { length: 48 }).notNull(),
    vehicleNumber: varchar("vehicle_number", { length: 32 }).notNull(),
    routeLabel: varchar("route_label", { length: 120 }).notNull(),
    vendorPartyId: varchar("vendor_party_id", { length: 36 }).references(() => coreParties.id, {
      onDelete: "restrict",
    }),
    revenueAmount: decimal("revenue_amount", { precision: 12, scale: 2 }).notNull(),
    vendorHireCost: decimal("vendor_hire_cost", { precision: 12, scale: 2 }).notNull().default("0.00"),
    fuelCost: decimal("fuel_cost", { precision: 12, scale: 2 }).notNull().default("0.00"),
    tollCost: decimal("toll_cost", { precision: 12, scale: 2 }).notNull().default("0.00"),
    otherCost: decimal("other_cost", { precision: 12, scale: 2 }).notNull().default("0.00"),
    netProfit: decimal("net_profit", { precision: 12, scale: 2 }).notNull(),
    reconciled: boolean("reconciled").notNull().default(false),
    createdBy: varchar("created_by", { length: 64 }),
    createdAt: createdAtCol(),
    updatedAt: updatedAtCol(),
  },
  (t) => [
    uniqueIndex("uq_fleet_trips_num").on(t.tenantId, t.tripNumber),
    index("idx_fleet_trips_tenant").on(t.tenantId, t.reconciled),
  ],
);

// 2. warehouse_gate (#07 Warehouse Gate-In, Dock-TAT & Detention Register)
export const modGateEntries = mysqlTable(
  "mod_gate_entries",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    passNumber: varchar("pass_number", { length: 48 }).notNull(),
    vehicleNumber: varchar("vehicle_number", { length: 32 }).notNull(),
    transporterName: varchar("transporter_name", { length: 140 }).notNull(),
    driverPhone: varchar("driver_phone", { length: 32 }),
    purpose: varchar("purpose", { length: 24 }).notNull().default("INWARD"), // INWARD | OUTWARD
    dockNumber: varchar("dock_number", { length: 24 }),
    freeHours: int("free_hours").notNull().default(4),
    detentionRatePerHr: decimal("detention_rate_per_hr", { precision: 12, scale: 2 }).notNull().default("250.00"),
    gateInAt: createdAtCol("gate_in_at"),
    gateOutAt: nullableDatetimeCol("gate_out_at"),
    tatMinutes: int("tat_minutes"),
    detentionAmount: decimal("detention_amount", { precision: 12, scale: 2 }).notNull().default("0.00"),
    status: varchar("status", { length: 24 }).notNull().default("INSIDE"), // INSIDE | EXITED
    notes: varchar("notes", { length: 300 }),
    createdBy: varchar("created_by", { length: 64 }),
    createdAt: createdAtCol(),
  },
  (t) => [
    uniqueIndex("uq_gate_entries_pass").on(t.tenantId, t.passNumber),
    index("idx_gate_entries_tenant_status").on(t.tenantId, t.status),
  ],
);

// 3. rmc_supply (#14 RMC, Building-Material Chalan & Site Supply OS)
export const modRmcChalans = mysqlTable(
  "mod_rmc_chalans",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    chalanNumber: varchar("chalan_number", { length: 48 }).notNull(),
    partyId: varchar("party_id", { length: 36 }).references(() => coreParties.id, {
      onDelete: "restrict",
    }),
    siteName: varchar("site_name", { length: 160 }).notNull(),
    mixGrade: varchar("mix_grade", { length: 48 }).notNull(), // M20 | M25 | M30 | SAND | AGGREGATE
    mixerVehicle: varchar("mixer_vehicle", { length: 32 }).notNull(),
    qtyCum: decimal("qty_cum", { precision: 12, scale: 4 }).notNull(),
    ratePerCum: decimal("rate_per_cum", { precision: 12, scale: 2 }).notNull(),
    totalAmount: decimal("total_amount", { precision: 12, scale: 2 }).notNull(),
    slumpMm: varchar("slump_mm", { length: 24 }),
    status: varchar("status", { length: 24 }).notNull().default("DISPATCHED"), // DISPATCHED | RECEIVED | BILLED
    receivedBy: varchar("received_by", { length: 120 }),
    receivedAt: nullableDatetimeCol("received_at"),
    createdBy: varchar("created_by", { length: 64 }),
    createdAt: createdAtCol(),
  },
  (t) => [
    uniqueIndex("uq_rmc_chalans_num").on(t.tenantId, t.chalanNumber),
    index("idx_rmc_chalans_tenant_site").on(t.tenantId, t.siteName),
  ],
);

// 4. clinic_ipd (#21 Nursing Home IPD/OT/TPA + #20 Diagnostics Lab Referrals & Watcher)
export const modIpdAdmissions = mysqlTable(
  "mod_ipd_admissions",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    admissionNumber: varchar("admission_number", { length: 48 }).notNull(),
    patientName: varchar("patient_name", { length: 160 }).notNull(),
    patientPhone: varchar("patient_phone", { length: 32 }),
    wardBed: varchar("ward_bed", { length: 48 }).notNull(),
    doctorName: varchar("doctor_name", { length: 140 }).notNull(),
    diagnosisOrOt: varchar("diagnosis_or_ot", { length: 240 }),
    tpaInsurer: varchar("tpa_insurer", { length: 140 }),
    tpaStatus: varchar("tpa_status", { length: 24 }).notNull().default("NONE"), // NONE | PENDING | APPROVED | QUERY | SETTLED
    estimatedAmount: decimal("estimated_amount", { precision: 12, scale: 2 }).notNull().default("0.00"),
    approvedAmount: decimal("approved_amount", { precision: 12, scale: 2 }).notNull().default("0.00"),
    status: varchar("status", { length: 24 }).notNull().default("ADMITTED"), // ADMITTED | DISCHARGED
    admittedAt: createdAtCol("admitted_at"),
    dischargedAt: nullableDatetimeCol("discharged_at"),
    createdBy: varchar("created_by", { length: 64 }),
    createdAt: createdAtCol(),
  },
  (t) => [
    uniqueIndex("uq_ipd_adm_num").on(t.tenantId, t.admissionNumber),
    index("idx_ipd_adm_tenant_status").on(t.tenantId, t.status),
  ],
);

export const modLabReferrals = mysqlTable(
  "mod_lab_referrals",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    sampleCode: varchar("sample_code", { length: 64 }).notNull(),
    patientName: varchar("patient_name", { length: 160 }).notNull(),
    patientPhone: varchar("patient_phone", { length: 32 }),
    testPanel: varchar("test_panel", { length: 180 }).notNull(),
    referringDoctor: varchar("referring_doctor", { length: 140 }).notNull(),
    billAmount: decimal("bill_amount", { precision: 12, scale: 2 }).notNull().default("0.00"),
    referralPct: decimal("referral_pct", { precision: 6, scale: 2 }).notNull().default("0.00"),
    referralAmount: decimal("referral_amount", { precision: 12, scale: 2 }).notNull().default("0.00"),
    reportFileName: varchar("report_file_name", { length: 240 }),
    reportIngestSource: varchar("report_ingest_source", { length: 32 }).notNull().default("MANUAL"), // MANUAL | WATCHER
    status: varchar("status", { length: 24 }).notNull().default("PENDING"), // PENDING | REPORT_READY | SHARED
    createdBy: varchar("created_by", { length: 64 }),
    createdAt: createdAtCol(),
  },
  (t) => [
    uniqueIndex("uq_lab_ref_sample").on(t.tenantId, t.sampleCode),
    index("idx_lab_ref_tenant_doc").on(t.tenantId, t.referringDoctor),
  ],
);

// 5. events_catering (#28 Wedding Tent House, Decor & Catering Inventory OS)
export const modEventBookings = mysqlTable(
  "mod_event_bookings",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    bookingNumber: varchar("booking_number", { length: 48 }).notNull(),
    eventName: varchar("event_name", { length: 180 }).notNull(),
    clientName: varchar("client_name", { length: 160 }).notNull(),
    clientPhone: varchar("client_phone", { length: 32 }),
    venue: varchar("venue", { length: 180 }).notNull(),
    eventDate: varchar("event_date", { length: 16 }).notNull(), // YYYY-MM-DD
    returnDate: varchar("return_date", { length: 16 }).notNull(), // YYYY-MM-DD
    quotedAmount: decimal("quoted_amount", { precision: 12, scale: 2 }).notNull().default("0.00"),
    damageCharge: decimal("damage_charge", { precision: 12, scale: 2 }).notNull().default("0.00"),
    status: varchar("status", { length: 24 }).notNull().default("BOOKED"), // BOOKED | DISPATCHED | RETURNED | SETTLED
    createdBy: varchar("created_by", { length: 64 }),
    createdAt: createdAtCol(),
  },
  (t) => [
    uniqueIndex("uq_event_bkg_num").on(t.tenantId, t.bookingNumber),
    index("idx_event_bkg_tenant_date").on(t.tenantId, t.eventDate),
  ],
);

export const modEventBookingItems = mysqlTable(
  "mod_event_booking_items",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    bookingId: varchar("booking_id", { length: 36 }).notNull(),
    itemName: varchar("item_name", { length: 160 }).notNull(),
    qtyIssued: int("qty_issued").notNull().default(0),
    qtyReturned: int("qty_returned").notNull().default(0),
    qtyDamaged: int("qty_damaged").notNull().default(0),
    damageRate: decimal("damage_rate", { precision: 12, scale: 2 }).notNull().default("0.00"),
    createdAt: createdAtCol(),
  },
  (t) => [
    foreignKey({
      name: "fk_evt_item_bkg",
      columns: [t.bookingId],
      foreignColumns: [modEventBookings.id],
    }).onDelete("cascade"),
    index("idx_evt_items_tenant_bkg").on(t.tenantId, t.bookingId),
  ],
);

// 6. route_deposits (#29 20L Water Jar, Ice & Tanker Deposit-Route OS)
export const modJarAccounts = mysqlTable(
  "mod_jar_accounts",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    customerName: varchar("customer_name", { length: 160 }).notNull(),
    phone: varchar("phone", { length: 32 }),
    routeName: varchar("route_name", { length: 80 }).notNull(),
    ratePerJar: decimal("rate_per_jar", { precision: 12, scale: 2 }).notNull().default("30.00"),
    depositHeld: decimal("deposit_held", { precision: 12, scale: 2 }).notNull().default("0.00"),
    jarsBalance: int("jars_balance").notNull().default(0), // Live empty jars held by customer
    totalBilled: decimal("total_billed", { precision: 12, scale: 2 }).notNull().default("0.00"),
    createdAt: createdAtCol(),
    updatedAt: updatedAtCol(),
  },
  (t) => [index("idx_jar_acc_tenant_route").on(t.tenantId, t.routeName)],
);

export const modJarTxns = mysqlTable(
  "mod_jar_txns",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    accountId: varchar("account_id", { length: 36 }).notNull(),
    jarsDelivered: int("jars_delivered").notNull().default(0),
    emptiesReturned: int("empties_returned").notNull().default(0),
    chargeAmount: decimal("charge_amount", { precision: 12, scale: 2 }).notNull().default("0.00"),
    balanceAfter: int("balance_after").notNull(),
    notes: varchar("notes", { length: 240 }),
    createdBy: varchar("created_by", { length: 64 }),
    createdAt: createdAtCol(),
  },
  (t) => [
    foreignKey({
      name: "fk_jar_txn_acc",
      columns: [t.accountId],
      foreignColumns: [modJarAccounts.id],
    }).onDelete("cascade"),
    index("idx_jar_txn_tenant_acc").on(t.tenantId, t.accountId),
  ],
);

// 7. solar_pipeline (#34 Solar EPC Pipeline & MSEDCL Net-Metering OS)
export const modSolarProjects = mysqlTable(
  "mod_solar_projects",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    projectCode: varchar("project_code", { length: 48 }).notNull(),
    ownerName: varchar("owner_name", { length: 160 }).notNull(),
    ownerPhone: varchar("owner_phone", { length: 32 }),
    city: varchar("city", { length: 100 }).notNull().default("Nagpur"),
    capacityKw: decimal("capacity_kw", { precision: 12, scale: 4 }).notNull(),
    discomConsumerNo: varchar("discom_consumer_no", { length: 64 }).notNull(),
    netMeterRef: varchar("net_meter_ref", { length: 64 }),
    projectValue: decimal("project_value", { precision: 12, scale: 2 }).notNull().default("0.00"),
    subsidyAmount: decimal("subsidy_amount", { precision: 12, scale: 2 }).notNull().default("0.00"),
    stage: varchar("stage", { length: 32 }).notNull().default("LEAD"),
    // LEAD | SURVEY | QUOTATION | NET_METER_APPLIED | INSTALLED | COMMISSIONED | AMC_ACTIVE
    nextCleaningDue: varchar("next_cleaning_due", { length: 16 }),
    createdBy: varchar("created_by", { length: 64 }),
    createdAt: createdAtCol(),
    updatedAt: updatedAtCol(),
  },
  (t) => [
    uniqueIndex("uq_solar_proj_code").on(t.tenantId, t.projectCode),
    index("idx_solar_proj_tenant_stage").on(t.tenantId, t.stage),
  ],
);

// 8. agro_mill (#37 Dal Mill, Cotton Ginning & Agro-Processing Yield OS + Weighbridge Bridge)
export const modMillRuns = mysqlTable(
  "mod_mill_runs",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    runNumber: varchar("run_number", { length: 48 }).notNull(),
    commodity: varchar("commodity", { length: 120 }).notNull(),
    weighbridgeTicket: varchar("weighbridge_ticket", { length: 64 }),
    source: varchar("source", { length: 24 }).notNull().default("MANUAL"), // MANUAL | WEIGHBRIDGE
    inputWeightKg: decimal("input_weight_kg", { precision: 12, scale: 4 }).notNull(),
    outputWeightKg: decimal("output_weight_kg", { precision: 12, scale: 4 }).notNull(),
    byproductWeightKg: decimal("byproduct_weight_kg", { precision: 12, scale: 4 }).notNull().default("0.0000"),
    lossWeightKg: decimal("loss_weight_kg", { precision: 12, scale: 4 }).notNull().default("0.0000"),
    yieldPct: decimal("yield_pct", { precision: 7, scale: 2 }).notNull(),
    notes: varchar("notes", { length: 240 }),
    createdBy: varchar("created_by", { length: 64 }),
    createdAt: createdAtCol(),
  },
  (t) => [
    uniqueIndex("uq_mill_runs_num").on(t.tenantId, t.runNumber),
    uniqueIndex("uq_mill_runs_ticket").on(t.tenantId, t.weighbridgeTicket),
    index("idx_mill_runs_tenant").on(t.tenantId, t.commodity),
  ],
);

// 9. jewellery_ledger (#42 Sarafa & Jewellery Karigar Weight-Ledger + Gold Scheme OS)
export const modJewelKarigarTxns = mysqlTable(
  "mod_jewel_karigar_txns",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    karigarName: varchar("karigar_name", { length: 140 }).notNull(),
    metal: varchar("metal", { length: 24 }).notNull().default("GOLD_22K"), // GOLD_24K | GOLD_22K | SILVER
    txnType: varchar("txn_type", { length: 24 }).notNull(), // ISSUE | RECEIPT | MELTING_LOSS
    grossWeightG: decimal("gross_weight_g", { precision: 12, scale: 4 }).notNull(),
    purityPct: decimal("purity_pct", { precision: 6, scale: 3 }).notNull(),
    fineWeightG: decimal("fine_weight_g", { precision: 12, scale: 4 }).notNull(),
    makingCharge: decimal("making_charge", { precision: 12, scale: 2 }).notNull().default("0.00"),
    notes: varchar("notes", { length: 240 }),
    createdBy: varchar("created_by", { length: 64 }),
    createdAt: createdAtCol(),
  },
  (t) => [index("idx_jewel_karigar_tenant").on(t.tenantId, t.karigarName, t.metal)],
);

export const modJewelSchemes = mysqlTable(
  "mod_jewel_schemes",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    passbookNo: varchar("passbook_no", { length: 48 }).notNull(),
    customerName: varchar("customer_name", { length: 160 }).notNull(),
    customerPhone: varchar("customer_phone", { length: 32 }),
    monthlyAmount: decimal("monthly_amount", { precision: 12, scale: 2 }).notNull(),
    tenureMonths: int("tenure_months").notNull().default(11),
    paidMonths: int("paid_months").notNull().default(0),
    totalCollected: decimal("total_collected", { precision: 12, scale: 2 }).notNull().default("0.00"),
    status: varchar("status", { length: 24 }).notNull().default("ACTIVE"), // ACTIVE | MATURED
    createdBy: varchar("created_by", { length: 64 }),
    createdAt: createdAtCol(),
    updatedAt: updatedAtCol(),
  },
  (t) => [
    uniqueIndex("uq_jewel_scheme_pb").on(t.tenantId, t.passbookNo),
    index("idx_jewel_scheme_tenant").on(t.tenantId, t.status),
  ],
);
