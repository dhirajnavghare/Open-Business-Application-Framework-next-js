import {
  boolean,
  decimal,
  foreignKey,
  index,
  int,
  json,
  mediumtext,
  mysqlTable,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";
import { coreParties, tenants } from "@/db/schema/core";
import { createdAtCol, idCol, nullableDatetimeCol, tenantIdCol, updatedAtCol } from "@/db/schema/helpers";

export const modLogisticsVehicles = mysqlTable(
  "mod_logistics_vehicles",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    regNumber: varchar("reg_number", { length: 32 }).notNull(),
    vehicleType: varchar("vehicle_type", { length: 48 }).notNull(),
    capacityTon: decimal("capacity_ton", { precision: 12, scale: 4 }).notNull().default("0.0000"),
    driverName: varchar("driver_name", { length: 120 }),
    driverPhone: varchar("driver_phone", { length: 32 }),
    active: boolean("active").notNull().default(true),
    createdAt: createdAtCol(),
  },
  (t) => [uniqueIndex("uq_mod_log_veh_reg").on(t.tenantId, t.regNumber)],
);

export const modLogisticsLrs = mysqlTable(
  "mod_logistics_lrs",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    lrNumber: varchar("lr_number", { length: 64 }).notNull(),
    consignorId: varchar("consignor_id", { length: 36 })
      .notNull()
      .references(() => coreParties.id, { onDelete: "restrict" }),
    consigneeId: varchar("consignee_id", { length: 36 })
      .notNull()
      .references(() => coreParties.id, { onDelete: "restrict" }),
    originCity: varchar("origin_city", { length: 100 }).notNull(),
    destinationCity: varchar("destination_city", { length: 100 }).notNull(),
    paymentType: varchar("payment_type", { length: 16 }).notNull().default("TO_PAY"), // PAID | TO_PAY | TBB
    descriptionOfGoods: varchar("description_of_goods", { length: 240 }).notNull(),
    packagesCount: int("packages_count").notNull().default(1),
    actualWeightKg: decimal("actual_weight_kg", { precision: 12, scale: 4 }).notNull().default("0.0000"),
    chargedWeightKg: decimal("charged_weight_kg", { precision: 12, scale: 4 }).notNull().default("0.0000"),
    freightAmount: decimal("freight_amount", { precision: 12, scale: 2 }).notNull().default("0.00"),
    hamaliAmount: decimal("hamali_amount", { precision: 12, scale: 2 }).notNull().default("0.00"),
    docketCharge: decimal("docket_charge", { precision: 12, scale: 2 }).notNull().default("0.00"),
    totalFreight: decimal("total_freight", { precision: 12, scale: 2 }).notNull().default("0.00"),
    status: varchar("status", { length: 24 }).notNull().default("BOOKED"), // BOOKED | LOADED | IN_TRANSIT | DELIVERED | POD_VERIFIED | BILLED | CANCELLED
    invoiceId: varchar("invoice_id", { length: 36 }),
    docSignatureId: varchar("doc_signature_id", { length: 64 }),
    customFieldsJson: json("custom_fields_json").$type<Record<string, unknown>>().notNull(),
    lrDate: createdAtCol("lr_date"),
    createdBy: varchar("created_by", { length: 64 }),
    createdAt: createdAtCol(),
    updatedAt: updatedAtCol(),
  },
  (t) => [
    uniqueIndex("uq_mod_log_lr_num").on(t.tenantId, t.lrNumber),
    index("idx_mod_log_lr_status").on(t.tenantId, t.status, t.lrDate),
    index("idx_mod_log_lrs_invoice").on(t.tenantId, t.invoiceId),
    index("idx_mod_log_lr_parties").on(t.tenantId, t.consignorId, t.consigneeId),
  ],
);

export const modLogisticsManifests = mysqlTable(
  "mod_logistics_manifests",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    manifestNumber: varchar("manifest_number", { length: 64 }).notNull(),
    vehicleId: varchar("vehicle_id", { length: 36 }).references(() => modLogisticsVehicles.id, {
      onDelete: "set null",
    }),
    originHub: varchar("origin_hub", { length: 100 }).notNull(),
    destinationHub: varchar("destination_hub", { length: 100 }).notNull(),
    dispatchDate: createdAtCol("dispatch_date"),
    totalPackages: int("total_packages").notNull().default(0),
    totalWeightKg: decimal("total_weight_kg", { precision: 12, scale: 4 }).notNull().default("0.0000"),
    totalToPayExpected: decimal("total_to_pay_expected", { precision: 12, scale: 2 }).notNull().default("0.00"),
    totalToPayCollected: decimal("total_to_pay_collected", { precision: 12, scale: 2 }).notNull().default("0.00"),
    status: varchar("status", { length: 24 }).notNull().default("DRAFT"), // DRAFT | DISPATCHED | ARRIVED | RECONCILED
    notes: varchar("notes", { length: 400 }),
    createdBy: varchar("created_by", { length: 64 }),
    createdAt: createdAtCol(),
    updatedAt: updatedAtCol(),
  },
  (t) => [uniqueIndex("uq_mod_log_manifest_num").on(t.tenantId, t.manifestNumber)],
);

export const modLogisticsManifestItems = mysqlTable(
  "mod_logistics_manifest_items",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    manifestId: varchar("manifest_id", { length: 36 }).notNull(),
    lrId: varchar("lr_id", { length: 36 })
      .notNull()
      .references(() => modLogisticsLrs.id, { onDelete: "restrict" }),
    toPayExpected: decimal("to_pay_expected", { precision: 12, scale: 2 }).notNull().default("0.00"),
    toPayCollected: decimal("to_pay_collected", { precision: 12, scale: 2 }).notNull().default("0.00"),
    reconciledAt: nullableDatetimeCol("reconciled_at"),
  },
  (t) => [
    uniqueIndex("uq_mod_log_manifest_lr").on(t.tenantId, t.manifestId, t.lrId),
    index("idx_manifest_items_tenant_lr").on(t.tenantId, t.lrId),
    foreignKey({
      name: "fk_manifest_item_mnf",
      columns: [t.manifestId],
      foreignColumns: [modLogisticsManifests.id],
    }).onDelete("cascade"),
  ],
);

export const modLogisticsTripExpenses = mysqlTable(
  "mod_logistics_trip_expenses",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    manifestId: varchar("manifest_id", { length: 36 }),
    vehicleId: varchar("vehicle_id", { length: 36 }),
    expenseType: varchar("expense_type", { length: 32 }).notNull(), // DIESEL | TOLL | DRIVER_BHATTA | REPAIR | LOADING | MISC
    amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
    expenseDate: createdAtCol("expense_date"),
    location: varchar("location", { length: 120 }),
    notes: varchar("notes", { length: 400 }),
    idempotencyKey: varchar("idempotency_key", { length: 128 }),
    createdBy: varchar("created_by", { length: 64 }),
    createdAt: createdAtCol(),
  },
  (t) => [
    index("idx_mod_log_exp_tenant").on(t.tenantId, t.expenseDate),
    uniqueIndex("uq_mod_log_exp_idem").on(t.tenantId, t.idempotencyKey),
    foreignKey({
      name: "fk_trip_exp_mnf",
      columns: [t.manifestId],
      foreignColumns: [modLogisticsManifests.id],
    }).onDelete("set null"),
    foreignKey({
      name: "fk_trip_exp_veh",
      columns: [t.vehicleId],
      foreignColumns: [modLogisticsVehicles.id],
    }).onDelete("set null"),
  ],
);

export const modLogisticsPods = mysqlTable(
  "mod_logistics_pods",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    lrId: varchar("lr_id", { length: 36 })
      .notNull()
      .references(() => modLogisticsLrs.id, { onDelete: "cascade" }),
    receivedByName: varchar("received_by_name", { length: 140 }).notNull(),
    receivedByPhone: varchar("received_by_phone", { length: 32 }),
    deliveredAt: createdAtCol("delivered_at"),
    remarks: varchar("remarks", { length: 400 }),
    signatureDataUrl: mediumtext("signature_data_url"),
    attachmentId: varchar("attachment_id", { length: 36 }),
    verifiedAt: nullableDatetimeCol("verified_at"),
    verifiedBy: varchar("verified_by", { length: 64 }),
    createdAt: createdAtCol(),
  },
  (t) => [uniqueIndex("uq_mod_log_pod_lr").on(t.tenantId, t.lrId)],
);
