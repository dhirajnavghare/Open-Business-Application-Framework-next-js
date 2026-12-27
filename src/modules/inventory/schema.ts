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
import { coreCatalogItems, coreParties, tenants } from "@/db/schema/core";
import { createdAtCol, idCol, nullableDatetimeCol, tenantIdCol, updatedAtCol } from "@/db/schema/helpers";

export const modInventoryGodowns = mysqlTable(
  "mod_inventory_godowns",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    code: varchar("code", { length: 32 }).notNull(),
    name: varchar("name", { length: 140 }).notNull(),
    city: varchar("city", { length: 100 }),
    address: varchar("address", { length: 300 }),
    capacityPallets: int("capacity_pallets").notNull().default(0),
    active: boolean("active").notNull().default(true),
    createdAt: createdAtCol(),
  },
  (t) => [uniqueIndex("uq_mod_inv_godown_code").on(t.tenantId, t.code)],
);

export const modInventoryRacks = mysqlTable(
  "mod_inventory_racks",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    godownId: varchar("godown_id", { length: 36 })
      .notNull()
      .references(() => modInventoryGodowns.id, { onDelete: "cascade" }),
    code: varchar("code", { length: 32 }).notNull(),
    zone: varchar("zone", { length: 64 }),
    maxWeightKg: decimal("max_weight_kg", { precision: 12, scale: 4 }).notNull().default("0.0000"),
    active: boolean("active").notNull().default(true),
  },
  (t) => [uniqueIndex("uq_mod_inv_rack_code").on(t.tenantId, t.godownId, t.code)],
);

export const modInventoryBatches = mysqlTable(
  "mod_inventory_batches",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    itemId: varchar("item_id", { length: 36 })
      .notNull()
      .references(() => coreCatalogItems.id, { onDelete: "restrict" }),
    godownId: varchar("godown_id", { length: 36 })
      .notNull()
      .references(() => modInventoryGodowns.id, { onDelete: "restrict" }),
    rackId: varchar("rack_id", { length: 36 }).references(() => modInventoryRacks.id, {
      onDelete: "set null",
    }),
    partyId: varchar("party_id", { length: 36 }).references(() => coreParties.id, {
      onDelete: "set null",
    }),
    batchNumber: varchar("batch_number", { length: 64 }).notNull(),
    mfgDate: nullableDatetimeCol("mfg_date"),
    expiryDate: nullableDatetimeCol("expiry_date"),
    qtyAvailable: decimal("qty_available", { precision: 12, scale: 4 }).notNull().default("0.0000"),
    qtyReserved: decimal("qty_reserved", { precision: 12, scale: 4 }).notNull().default("0.0000"),
    unitCost: decimal("unit_cost", { precision: 12, scale: 2 }).notNull().default("0.00"),
    mrp: decimal("mrp", { precision: 12, scale: 2 }).notNull().default("0.00"),
    customFieldsJson: json("custom_fields_json").$type<Record<string, unknown>>().notNull(),
    createdAt: createdAtCol(),
    updatedAt: updatedAtCol(),
  },
  (t) => [
    uniqueIndex("uq_mod_inv_batch").on(t.tenantId, t.itemId, t.godownId, t.batchNumber),
    index("idx_mod_inv_batch_expiry").on(t.tenantId, t.expiryDate),
    index("idx_mod_inv_batch_party").on(t.tenantId, t.partyId),
  ],
);

export const modInventoryMovements = mysqlTable(
  "mod_inventory_movements",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    movementType: varchar("movement_type", { length: 32 }).notNull(), // GRN_IN | DISPATCH_OUT | INVOICE_DEDUCT | TRANSFER_IN | TRANSFER_OUT | ADJUSTMENT
    refNumber: varchar("ref_number", { length: 64 }).notNull(),
    itemId: varchar("item_id", { length: 36 })
      .notNull()
      .references(() => coreCatalogItems.id, { onDelete: "restrict" }),
    batchId: varchar("batch_id", { length: 36 })
      .notNull()
      .references(() => modInventoryBatches.id, { onDelete: "restrict" }),
    godownId: varchar("godown_id", { length: 36 })
      .notNull()
      .references(() => modInventoryGodowns.id, { onDelete: "restrict" }),
    qtyDelta: decimal("qty_delta", { precision: 12, scale: 4 }).notNull(),
    balanceAfter: decimal("balance_after", { precision: 12, scale: 4 }).notNull(),
    refModule: varchar("ref_module", { length: 48 }).notNull(),
    refId: varchar("ref_id", { length: 64 }).notNull(),
    notes: varchar("notes", { length: 400 }),
    createdBy: varchar("created_by", { length: 64 }),
    createdAt: createdAtCol(),
  },
  (t) => [
    index("idx_mod_inv_mov_tenant_date").on(t.tenantId, t.createdAt),
    index("idx_mod_inv_mov_batch").on(t.tenantId, t.batchId),
  ],
);

export const modInventoryHamaliLogs = mysqlTable(
  "mod_inventory_hamali_logs",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    godownId: varchar("godown_id", { length: 36 })
      .notNull()
      .references(() => modInventoryGodowns.id, { onDelete: "restrict" }),
    partyId: varchar("party_id", { length: 36 }).references(() => coreParties.id, {
      onDelete: "set null",
    }),
    logDate: createdAtCol("log_date"),
    workType: varchar("work_type", { length: 32 }).notNull(), // LOADING | UNLOADING | STACKING | PALLET_RENT
    bagsOrPallets: decimal("bags_or_pallets", { precision: 12, scale: 4 }).notNull(),
    rate: decimal("rate", { precision: 12, scale: 2 }).notNull(),
    amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
    notes: varchar("notes", { length: 300 }),
    createdBy: varchar("created_by", { length: 64 }),
    createdAt: createdAtCol(),
  },
  (t) => [index("idx_mod_inv_hamali_tenant").on(t.tenantId, t.logDate)],
);
