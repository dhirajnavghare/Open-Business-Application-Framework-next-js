import {
  boolean,
  decimal,
  index,
  mysqlTable,
  text,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";
import { coreParties, tenants } from "@/db/schema/core";
import { createdAtCol, idCol, nullableDatetimeCol, tenantIdCol } from "@/db/schema/helpers";

export const modRecoveryTemplates = mysqlTable(
  "mod_recovery_templates",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    templateKey: varchar("template_key", { length: 64 }).notNull(),
    name: varchar("name", { length: 140 }).notNull(),
    language: varchar("language", { length: 8 }).notNull().default("en"), // en | mr | hi
    bodyText: text("body_text").notNull(),
    includeUpiQr: boolean("include_upi_qr").notNull().default(true),
    active: boolean("active").notNull().default(true),
    createdAt: createdAtCol(),
  },
  (t) => [uniqueIndex("uq_mod_rec_tpl_key").on(t.tenantId, t.templateKey, t.language)],
);

export const modRecoveryOutbox = mysqlTable(
  "mod_recovery_outbox",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    partyId: varchar("party_id", { length: 36 }).references(() => coreParties.id, {
      onDelete: "set null",
    }),
    refModule: varchar("ref_module", { length: 48 }).notNull(),
    refId: varchar("ref_id", { length: 64 }).notNull(),
    refNumber: varchar("ref_number", { length: 64 }).notNull(),
    phone: varchar("phone", { length: 32 }).notNull(),
    language: varchar("language", { length: 8 }).notNull().default("en"),
    agingBucket: varchar("aging_bucket", { length: 24 }).notNull(), // DUE_SOON | 0_7 | 8_15 | 16_30 | 30_PLUS
    amountDue: decimal("amount_due", { precision: 12, scale: 2 }).notNull().default("0.00"),
    messageText: text("message_text").notNull(),
    upiLink: varchar("upi_link", { length: 500 }),
    waMeLink: text("wa_me_link"),
    provider: varchar("provider", { length: 24 }).notNull().default("WA_ME_FALLBACK"), // META_CLOUD | WA_ME_FALLBACK
    status: varchar("status", { length: 24 }).notNull().default("QUEUED"), // QUEUED | SENT | DELIVERED | FAILED
    providerMessageId: varchar("provider_message_id", { length: 128 }),
    error: varchar("error", { length: 400 }),
    scheduledFor: createdAtCol("scheduled_for"),
    sentAt: nullableDatetimeCol("sent_at"),
    createdBy: varchar("created_by", { length: 64 }),
    createdAt: createdAtCol(),
  },
  (t) => [
    index("idx_mod_rec_outbox_tenant_status").on(t.tenantId, t.status, t.createdAt),
    index("idx_mod_rec_outbox_bucket").on(t.tenantId, t.agingBucket),
    index("idx_mod_rec_outbox_dedupe").on(t.tenantId, t.refId, t.status, t.createdAt),
  ],
);
