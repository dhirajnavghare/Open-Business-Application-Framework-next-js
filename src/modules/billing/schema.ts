import {
  decimal,
  foreignKey,
  index,
  int,
  json,
  mysqlTable,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";
import { coreCatalogItems, coreParties, tenants } from "@/db/schema/core";
import { createdAtCol, idCol, nullableDatetimeCol, tenantIdCol, updatedAtCol } from "@/db/schema/helpers";

export const modBillingInvoices = mysqlTable(
  "mod_billing_invoices",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    invoiceNumber: varchar("invoice_number", { length: 64 }).notNull(),
    invoiceType: varchar("invoice_type", { length: 32 }).notNull().default("TAX_INVOICE"), // TAX_INVOICE | BILL_OF_SUPPLY | PATTI | FREIGHT_INVOICE
    partyId: varchar("party_id", { length: 36 })
      .notNull()
      .references(() => coreParties.id, { onDelete: "restrict" }),
    issueDate: createdAtCol("issue_date"),
    dueDate: nullableDatetimeCol("due_date"),
    taxMode: varchar("tax_mode", { length: 24 }).notNull().default("GST"),
    placeOfSupplyStateCode: varchar("place_of_supply_state_code", { length: 4 }),
    isInterState: int("is_inter_state").notNull().default(0),
    subtotal: decimal("subtotal", { precision: 12, scale: 2 }).notNull().default("0.00"),
    discountTotal: decimal("discount_total", { precision: 12, scale: 2 }).notNull().default("0.00"),
    cgstTotal: decimal("cgst_total", { precision: 12, scale: 2 }).notNull().default("0.00"),
    sgstTotal: decimal("sgst_total", { precision: 12, scale: 2 }).notNull().default("0.00"),
    igstTotal: decimal("igst_total", { precision: 12, scale: 2 }).notNull().default("0.00"),
    roundOff: decimal("round_off", { precision: 12, scale: 2 }).notNull().default("0.00"),
    grandTotal: decimal("grand_total", { precision: 12, scale: 2 }).notNull().default("0.00"),
    paidAmount: decimal("paid_amount", { precision: 12, scale: 2 }).notNull().default("0.00"),
    status: varchar("status", { length: 24 }).notNull().default("DRAFT"), // DRAFT | FINALIZED | PARTIAL | PAID | CANCELLED
    printTemplate: varchar("print_template", { length: 48 }).notNull().default("a4_gst_invoice"),
    docSignatureId: varchar("doc_signature_id", { length: 64 }),
    mandiMetaJson: json("mandi_meta_json").$type<Record<string, unknown>>(),
    customFieldsJson: json("custom_fields_json").$type<Record<string, unknown>>().notNull(),
    notes: varchar("notes", { length: 500 }),
    idempotencyKey: varchar("idempotency_key", { length: 128 }),
    finalizedAt: nullableDatetimeCol("finalized_at"),
    createdBy: varchar("created_by", { length: 64 }),
    createdAt: createdAtCol(),
    updatedAt: updatedAtCol(),
  },
  (t) => [
    uniqueIndex("uq_mod_billing_inv_num").on(t.tenantId, t.invoiceNumber),
    index("idx_mod_billing_inv_tenant_status").on(t.tenantId, t.status, t.issueDate),
    index("idx_mod_billing_inv_issue").on(t.tenantId, t.issueDate),
    index("idx_mod_billing_inv_created").on(t.tenantId, t.createdAt),
    index("idx_mod_billing_inv_party").on(t.tenantId, t.partyId),
    uniqueIndex("uq_mod_billing_inv_idem").on(t.tenantId, t.idempotencyKey),
  ],
);

export const modBillingInvoiceLines = mysqlTable(
  "mod_billing_invoice_lines",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    invoiceId: varchar("invoice_id", { length: 36 })
      .notNull()
      .references(() => modBillingInvoices.id, { onDelete: "cascade" }),
    itemId: varchar("item_id", { length: 36 }).references(() => coreCatalogItems.id, {
      onDelete: "set null",
    }),
    batchId: varchar("batch_id", { length: 36 }),
    godownId: varchar("godown_id", { length: 36 }),
    description: varchar("description", { length: 240 }).notNull(),
    hsnSac: varchar("hsn_sac", { length: 16 }),
    qty: decimal("qty", { precision: 12, scale: 4 }).notNull(),
    unit: varchar("unit", { length: 24 }).notNull().default("PCS"),
    rate: decimal("rate", { precision: 12, scale: 2 }).notNull(),
    discountAmount: decimal("discount_amount", { precision: 12, scale: 2 }).notNull().default("0.00"),
    taxRate: decimal("tax_rate", { precision: 5, scale: 2 }).notNull().default("0.00"),
    cgstAmount: decimal("cgst_amount", { precision: 12, scale: 2 }).notNull().default("0.00"),
    sgstAmount: decimal("sgst_amount", { precision: 12, scale: 2 }).notNull().default("0.00"),
    igstAmount: decimal("igst_amount", { precision: 12, scale: 2 }).notNull().default("0.00"),
    lineTotal: decimal("line_total", { precision: 12, scale: 2 }).notNull(),
    sortOrder: int("sort_order").notNull().default(0),
  },
  (t) => [index("idx_mod_billing_lines_inv").on(t.tenantId, t.invoiceId)],
);

export const modBillingPayments = mysqlTable(
  "mod_billing_payments",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    paymentNumber: varchar("payment_number", { length: 64 }).notNull(),
    invoiceId: varchar("invoice_id", { length: 36 })
      .notNull()
      .references(() => modBillingInvoices.id, { onDelete: "restrict" }),
    partyId: varchar("party_id", { length: 36 })
      .notNull()
      .references(() => coreParties.id, { onDelete: "restrict" }),
    amount: decimal("amount", { precision: 12, scale: 2 }).notNull(),
    mode: varchar("mode", { length: 24 }).notNull().default("UPI"), // CASH | UPI | NEFT | RTGS | CHEQUE | CARD
    referenceNo: varchar("reference_no", { length: 120 }),
    paymentDate: createdAtCol("payment_date"),
    notes: varchar("notes", { length: 400 }),
    idempotencyKey: varchar("idempotency_key", { length: 128 }),
    createdBy: varchar("created_by", { length: 64 }),
    createdAt: createdAtCol(),
  },
  (t) => [
    uniqueIndex("uq_mod_billing_pay_num").on(t.tenantId, t.paymentNumber),
    uniqueIndex("uq_mod_billing_pay_idem").on(t.tenantId, t.idempotencyKey),
    index("idx_mod_billing_pay_inv").on(t.tenantId, t.invoiceId),
  ],
);

export const modBillingMandiSettlements = mysqlTable(
  "mod_billing_mandi_settlements",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    invoiceId: varchar("invoice_id", { length: 36 }).notNull(),
    partyId: varchar("party_id", { length: 36 })
      .notNull()
      .references(() => coreParties.id, { onDelete: "restrict" }),
    commodity: varchar("commodity", { length: 120 }).notNull(),
    bagsCount: int("bags_count").notNull().default(0),
    grossWeightKg: decimal("gross_weight_kg", { precision: 12, scale: 4 }).notNull(),
    tareWeightKg: decimal("tare_weight_kg", { precision: 12, scale: 4 }).notNull().default("0.0000"),
    netWeightKg: decimal("net_weight_kg", { precision: 12, scale: 4 }).notNull(),
    ratePerQuintal: decimal("rate_per_quintal", { precision: 12, scale: 2 }).notNull(),
    grossValue: decimal("gross_value", { precision: 12, scale: 2 }).notNull(),
    hamaliCharge: decimal("hamali_charge", { precision: 12, scale: 2 }).notNull().default("0.00"),
    tulaiCharge: decimal("tulai_charge", { precision: 12, scale: 2 }).notNull().default("0.00"),
    commissionPct: decimal("commission_pct", { precision: 5, scale: 2 }).notNull().default("0.00"),
    commissionAmount: decimal("commission_amount", { precision: 12, scale: 2 }).notNull().default("0.00"),
    netPayable: decimal("net_payable", { precision: 12, scale: 2 }).notNull(),
    createdAt: createdAtCol(),
  },
  (t) => [
    index("idx_mod_mandi_inv").on(t.tenantId, t.invoiceId),
    foreignKey({
      name: "fk_mandi_inv",
      columns: [t.invoiceId],
      foreignColumns: [modBillingInvoices.id],
    }).onDelete("cascade"),
  ],
);
