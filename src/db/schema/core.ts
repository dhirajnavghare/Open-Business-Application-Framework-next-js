import {
  bigint,
  boolean,
  decimal,
  index,
  int,
  json,
  mediumtext,
  mysqlTable,
  text,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";
import { createdAtCol, idCol, nullableDatetimeCol, tenantIdCol, updatedAtCol } from "./helpers";

/**
 * Core platform tables — 100% dual-compatible with MariaDB 10.11+ and MySQL 8.4 LTS.
 * Collation enforced at DB/session level: utf8mb4 / utf8mb4_unicode_ci.
 * Zero SQL defaults on TEXT/JSON columns; defaults applied in application layer.
 */

export const tenants = mysqlTable(
  "tenants",
  {
    id: idCol().primaryKey(),
    slug: varchar("slug", { length: 64 }).notNull(),
    name: varchar("name", { length: 160 }).notNull(),
    status: varchar("status", { length: 24 }).notNull().default("ACTIVE"), // ACTIVE | SUSPENDED | ARCHIVED
    presetKey: varchar("preset_key", { length: 64 }),
    createdAt: createdAtCol(),
    updatedAt: updatedAtCol(),
  },
  (t) => [uniqueIndex("uq_tenants_slug").on(t.slug)],
);

export const tenantDomains = mysqlTable(
  "tenant_domains",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    domain: varchar("domain", { length: 190 }).notNull(),
    isPrimary: boolean("is_primary").notNull().default(false),
    verifiedAt: nullableDatetimeCol("verified_at"),
    createdAt: createdAtCol(),
  },
  (t) => [
    uniqueIndex("uq_tenant_domains_domain").on(t.domain),
    index("idx_tenant_domains_tenant").on(t.tenantId),
  ],
);

export type TerminologyMap = Record<string, string>;

export type PrintSettings = {
  defaultInvoiceTemplate?: "a4_gst_invoice" | "thermal_80mm" | "a5_bilingual_patti" | "lr_3copy_bilty";
  showQrVerification?: boolean;
  showUpiQr?: boolean;
  footerNote?: string;
  termsAndConditions?: string;
};

export const tenantProfiles = mysqlTable("tenant_profiles", {
  tenantId: idCol("tenant_id")
    .primaryKey()
    .references(() => tenants.id, { onDelete: "cascade" }),
  legalName: varchar("legal_name", { length: 200 }).notNull(),
  tradeName: varchar("trade_name", { length: 200 }),
  gstinEncrypted: text("gstin_encrypted"),
  gstinMasked: varchar("gstin_masked", { length: 32 }),
  panEncrypted: text("pan_encrypted"),
  bankDetailsEncrypted: text("bank_details_encrypted"),
  addressLine: varchar("address_line", { length: 300 }),
  city: varchar("city", { length: 100 }),
  state: varchar("state", { length: 100 }),
  stateCode: varchar("state_code", { length: 4 }),
  pincode: varchar("pincode", { length: 12 }),
  phone: varchar("phone", { length: 32 }),
  email: varchar("email", { length: 160 }),
  logoUrl: varchar("logo_url", { length: 300 }),
  upiVpa: varchar("upi_vpa", { length: 120 }),
  primaryColor: varchar("primary_color", { length: 16 }).notNull().default("#0f766e"),
  accentColor: varchar("accent_color", { length: 16 }).notNull().default("#d97706"),
  defaultLandingPath: varchar("default_landing_path", { length: 120 }).notNull().default("/dashboard"),
  taxMode: varchar("tax_mode", { length: 24 }).notNull().default("GST"), // GST | NON_GST | COMPOSITION
  locale: varchar("locale", { length: 12 }).notNull().default("en"),
  terminologyJson: json("terminology_json").$type<TerminologyMap>().notNull(),
  printSettingsJson: json("print_settings_json").$type<PrintSettings>().notNull(),
  updatedAt: updatedAtCol(),
});

export const tenantModules = mysqlTable(
  "tenant_modules",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    moduleKey: varchar("module_key", { length: 64 }).notNull(),
    enabled: boolean("enabled").notNull().default(false),
    configJson: json("config_json").$type<Record<string, unknown>>().notNull(),
    expiresAt: nullableDatetimeCol("expires_at"),
    updatedBy: varchar("updated_by", { length: 64 }),
    updatedAt: updatedAtCol(),
  },
  (t) => [
    uniqueIndex("uq_tenant_modules_key").on(t.tenantId, t.moduleKey),
    index("idx_tenant_modules_tenant").on(t.tenantId),
  ],
);

export const tenantCryptoKeys = mysqlTable(
  "tenant_crypto_keys",
  {
    id: idCol().primaryKey(),
    tenantId: varchar("tenant_id", { length: 36 }).references(() => tenants.id, {
      onDelete: "cascade",
    }),
    kid: varchar("kid", { length: 96 }).notNull(),
    purpose: varchar("purpose", { length: 36 }).notNull(), // PLATFORM_MASTER_KEM | PLATFORM_SIGNING | PLATFORM_SLH_ROOT | TENANT_DEK | TENANT_SIGNING
    alg: varchar("alg", { length: 64 }).notNull(),
    wrapAlg: varchar("wrap_alg", { length: 80 }),
    provider: varchar("provider", { length: 36 }).notNull(), // openssl-3.5-native | noble-pqc-audited
    keyVersion: int("key_version").notNull().default(1),
    status: varchar("status", { length: 24 }).notNull().default("ACTIVE"), // ACTIVE | DECRYPT_ONLY | RETIRED
    publicKeyJson: json("public_key_json").$type<Record<string, string>>(),
    wrappedSecretJson: json("wrapped_secret_json").$type<Record<string, unknown>>(),
    createdAt: createdAtCol(),
    rotatedAt: nullableDatetimeCol("rotated_at"),
  },
  (t) => [
    uniqueIndex("uq_crypto_keys_kid").on(t.kid),
    index("idx_crypto_keys_tenant_purpose").on(t.tenantId, t.purpose, t.status),
  ],
);

export const industryPresets = mysqlTable(
  "industry_presets",
  {
    id: idCol().primaryKey(),
    key: varchar("key", { length: 64 }).notNull(),
    name: varchar("name", { length: 140 }).notNull(),
    category: varchar("category", { length: 80 }).notNull(),
    description: text("description").notNull(),
    modulesJson: json("modules_json").$type<string[]>().notNull(),
    terminologyJson: json("terminology_json").$type<TerminologyMap>().notNull(),
    defaultPoliciesJson: json("default_policies_json").$type<Record<string, Record<string, unknown>>>().notNull(),
    customFieldsJson: json("custom_fields_json").$type<
      Array<{
        entityType: string;
        fieldKey: string;
        label: string;
        fieldType: "text" | "number" | "date" | "select" | "boolean";
        required?: boolean;
        options?: string[];
      }>
    >().notNull(),
    defaultPrintTemplate: varchar("default_print_template", { length: 48 }).notNull(),
    defaultLandingPath: varchar("default_landing_path", { length: 120 }).notNull(),
    taxMode: varchar("tax_mode", { length: 24 }).notNull().default("GST"),
    primaryColor: varchar("primary_color", { length: 16 }).notNull().default("#0f766e"),
    accentColor: varchar("accent_color", { length: 16 }).notNull().default("#d97706"),
    createdAt: createdAtCol(),
    updatedAt: updatedAtCol(),
  },
  (t) => [uniqueIndex("uq_industry_presets_key").on(t.key)],
);

export const tenantCustomFields = mysqlTable(
  "tenant_custom_fields",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    entityType: varchar("entity_type", { length: 48 }).notNull(), // party | catalog_item | invoice | lr | unit
    fieldKey: varchar("field_key", { length: 64 }).notNull(),
    label: varchar("label", { length: 120 }).notNull(),
    fieldType: varchar("field_type", { length: 24 }).notNull(), // text | number | date | select | boolean
    required: boolean("required").notNull().default(false),
    optionsJson: json("options_json").$type<string[]>(),
    sortOrder: int("sort_order").notNull().default(0),
    active: boolean("active").notNull().default(true),
    createdAt: createdAtCol(),
  },
  (t) => [
    uniqueIndex("uq_tenant_custom_fields").on(t.tenantId, t.entityType, t.fieldKey),
    index("idx_tenant_custom_fields_tenant").on(t.tenantId, t.entityType),
  ],
);

export const tenantNumberSeries = mysqlTable(
  "tenant_number_series",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    seriesKey: varchar("series_key", { length: 48 }).notNull(), // INVOICE | PATTI | PAYMENT | LR | MANIFEST | GRN | BOOKING
    prefix: varchar("prefix", { length: 24 }).notNull(),
    financialYear: varchar("financial_year", { length: 12 }).notNull(),
    nextNumber: int("next_number").notNull().default(1),
    padding: int("padding").notNull().default(4),
    suffix: varchar("suffix", { length: 24 }).notNull().default(""),
    updatedAt: updatedAtCol(),
  },
  (t) => [
    uniqueIndex("uq_tenant_number_series").on(t.tenantId, t.seriesKey, t.financialYear),
  ],
);

export const tenantQuotas = mysqlTable("tenant_quotas", {
  tenantId: idCol("tenant_id")
    .primaryKey()
    .references(() => tenants.id, { onDelete: "cascade" }),
  maxUsers: int("max_users").notNull().default(25),
  maxBranches: int("max_branches").notNull().default(5),
  maxMonthlyInvoices: int("max_monthly_invoices").notNull().default(2000),
  maxStorageMb: int("max_storage_mb").notNull().default(1024),
  updatedAt: updatedAtCol(),
});

export const coreParties = mysqlTable(
  "core_parties",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    partyType: varchar("party_type", { length: 32 }).notNull().default("CUSTOMER"),
    name: varchar("name", { length: 180 }).notNull(),
    phone: varchar("phone", { length: 32 }),
    email: varchar("email", { length: 160 }),
    city: varchar("city", { length: 100 }),
    state: varchar("state", { length: 100 }),
    stateCode: varchar("state_code", { length: 4 }),
    address: varchar("address", { length: 300 }),
    gstinEncrypted: text("gstin_encrypted"),
    gstinMasked: varchar("gstin_masked", { length: 32 }),
    panEncrypted: text("pan_encrypted"),
    bankDetailsEncrypted: text("bank_details_encrypted"),
    kycIdEncrypted: text("kyc_id_encrypted"),
    upiVpa: varchar("upi_vpa", { length: 120 }),
    creditLimit: decimal("credit_limit", { precision: 12, scale: 2 }).notNull().default("0.00"),
    creditDays: int("credit_days").notNull().default(30),
    openingBalance: decimal("opening_balance", { precision: 12, scale: 2 }).notNull().default("0.00"),
    customFieldsJson: json("custom_fields_json").$type<Record<string, unknown>>().notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: createdAtCol(),
    updatedAt: updatedAtCol(),
  },
  (t) => [
    index("idx_core_parties_tenant_type").on(t.tenantId, t.partyType),
    index("idx_core_parties_tenant_name").on(t.tenantId, t.name),
  ],
);

export const coreCatalogItems = mysqlTable(
  "core_catalog_items",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    sku: varchar("sku", { length: 64 }).notNull(),
    name: varchar("name", { length: 180 }).notNull(),
    category: varchar("category", { length: 80 }),
    unit: varchar("unit", { length: 24 }).notNull().default("PCS"),
    hsnSac: varchar("hsn_sac", { length: 16 }),
    taxRate: decimal("tax_rate", { precision: 5, scale: 2 }).notNull().default("0.00"),
    salePrice: decimal("sale_price", { precision: 12, scale: 2 }).notNull().default("0.00"),
    purchasePrice: decimal("purchase_price", { precision: 12, scale: 2 }).notNull().default("0.00"),
    mrp: decimal("mrp", { precision: 12, scale: 2 }).notNull().default("0.00"),
    trackBatches: boolean("track_batches").notNull().default(false),
    customFieldsJson: json("custom_fields_json").$type<Record<string, unknown>>().notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: createdAtCol(),
    updatedAt: updatedAtCol(),
  },
  (t) => [
    uniqueIndex("uq_core_catalog_sku").on(t.tenantId, t.sku),
    index("idx_core_catalog_tenant").on(t.tenantId, t.active),
  ],
);

export const coreLedgerEntries = mysqlTable(
  "core_ledger_entries",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    partyId: varchar("party_id", { length: 36 }).references(() => coreParties.id, {
      onDelete: "restrict",
    }),
    entryType: varchar("entry_type", { length: 32 }).notNull(), // INVOICE | PAYMENT | CREDIT_NOTE | DEBIT_NOTE | FREIGHT | RENT | SETTLEMENT | OPENING
    refModule: varchar("ref_module", { length: 48 }).notNull(),
    refId: varchar("ref_id", { length: 64 }).notNull(),
    refNumber: varchar("ref_number", { length: 64 }).notNull(),
    debit: decimal("debit", { precision: 12, scale: 2 }).notNull().default("0.00"),
    credit: decimal("credit", { precision: 12, scale: 2 }).notNull().default("0.00"),
    balanceAfter: decimal("balance_after", { precision: 12, scale: 2 }).notNull().default("0.00"),
    seqNo: bigint("seq_no", { mode: "number" }).notNull().default(0),
    entryDate: createdAtCol("entry_date"),
    notes: varchar("notes", { length: 400 }),
    prevHash: varchar("prev_hash", { length: 64 }).notNull(),
    entryHash: varchar("entry_hash", { length: 64 }).notNull(),
    signatureJson: json("signature_json").$type<Record<string, unknown>>(),
    createdBy: varchar("created_by", { length: 64 }),
    createdAt: createdAtCol(),
  },
  (t) => [
    index("idx_core_ledger_tenant_party").on(t.tenantId, t.partyId, t.entryDate),
    index("idx_core_ledger_party_seq").on(t.tenantId, t.partyId, t.seqNo),
    index("idx_core_ledger_party_created").on(t.tenantId, t.partyId, t.createdAt, t.id),
    index("idx_core_ledger_ref").on(t.tenantId, t.refModule, t.refId),
  ],
);

export const coreAttachments = mysqlTable(
  "core_attachments",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    entityType: varchar("entity_type", { length: 48 }).notNull(),
    entityId: varchar("entity_id", { length: 64 }).notNull(),
    originalName: varchar("original_name", { length: 240 }).notNull(),
    mimeType: varchar("mime_type", { length: 120 }).notNull(),
    sizeBytes: int("size_bytes").notNull(),
    storageDriver: varchar("storage_driver", { length: 16 }).notNull().default("local"),
    storageKey: varchar("storage_key", { length: 300 }).notNull(),
    sha3256: varchar("sha3_256", { length: 64 }).notNull(),
    uploadedBy: varchar("uploaded_by", { length: 64 }),
    createdAt: createdAtCol(),
  },
  (t) => [
    index("idx_core_attachments_tenant_entity").on(t.tenantId, t.entityType, t.entityId),
  ],
);

export const coreAuditLogs = mysqlTable(
  "core_audit_logs",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    seqNo: bigint("seq_no", { mode: "number" }).notNull(),
    actorUserId: varchar("actor_user_id", { length: 64 }),
    actorRole: varchar("actor_role", { length: 48 }),
    action: varchar("action", { length: 96 }).notNull(),
    resourceType: varchar("resource_type", { length: 64 }).notNull(),
    resourceId: varchar("resource_id", { length: 96 }),
    ipHash: varchar("ip_hash", { length: 64 }),
    userAgent: varchar("user_agent", { length: 255 }),
    payloadJson: json("payload_json").$type<Record<string, unknown>>().notNull(),
    prevHash: varchar("prev_hash", { length: 64 }).notNull(),
    entryHash: varchar("entry_hash", { length: 64 }).notNull(),
    createdAt: createdAtCol(),
  },
  (t) => [
    uniqueIndex("uq_core_audit_tenant_seq").on(t.tenantId, t.seqNo),
    index("idx_core_audit_tenant_action").on(t.tenantId, t.action),
  ],
);

export const coreAuditCheckpoints = mysqlTable(
  "core_audit_checkpoints",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    checkpointNo: int("checkpoint_no").notNull(),
    fromSeq: bigint("from_seq", { mode: "number" }).notNull(),
    toSeq: bigint("to_seq", { mode: "number" }).notNull(),
    headHash: varchar("head_hash", { length: 64 }).notNull(),
    entryCount: int("entry_count").notNull(),
    signatureHybridJson: json("signature_hybrid_json").$type<Record<string, unknown>>().notNull(),
    anchorSlhJson: json("anchor_slh_json").$type<Record<string, unknown>>().notNull(),
    createdAt: createdAtCol(),
  },
  (t) => [
    uniqueIndex("uq_audit_checkpoints_no").on(t.tenantId, t.checkpointNo),
  ],
);

export const coreIdempotencyKeys = mysqlTable(
  "core_idempotency_keys",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    idempotencyKey: varchar("idempotency_key", { length: 128 }).notNull(),
    scope: varchar("scope", { length: 64 }).notNull(),
    status: varchar("status", { length: 24 }).notNull().default("PROCESSING"),
    responseJson: json("response_json").$type<Record<string, unknown>>(),
    statusCode: int("status_code"),
    createdAt: createdAtCol(),
    expiresAt: nullableDatetimeCol("expires_at"),
  },
  (t) => [
    uniqueIndex("uq_idempotency_scope_key").on(t.tenantId, t.scope, t.idempotencyKey),
    index("idx_idempotency_created").on(t.createdAt),
  ],
);

export const coreRateLimits = mysqlTable(
  "core_rate_limits",
  {
    bucketKey: varchar("bucket_key", { length: 190 }).primaryKey(),
    windowStart: bigint("window_start", { mode: "number" }).notNull(),
    hitCount: int("hit_count").notNull().default(1),
    expiresAt: bigint("expires_at", { mode: "number" }).notNull(),
  },
  (t) => [index("idx_rate_limits_expires").on(t.expiresAt)],
);

export const coreWebhooks = mysqlTable(
  "core_webhooks",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 120 }).notNull(),
    url: varchar("url", { length: 500 }).notNull(),
    secretEncrypted: text("secret_encrypted").notNull(),
    eventsJson: json("events_json").$type<string[]>().notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: createdAtCol(),
    updatedAt: updatedAtCol(),
  },
  (t) => [index("idx_core_webhooks_tenant").on(t.tenantId, t.active)],
);

export const coreWebhookDeliveries = mysqlTable(
  "core_webhook_deliveries",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    webhookId: varchar("webhook_id", { length: 36 })
      .notNull()
      .references(() => coreWebhooks.id, { onDelete: "cascade" }),
    eventType: varchar("event_type", { length: 64 }).notNull(),
    payloadJson: json("payload_json").$type<Record<string, unknown>>().notNull(),
    signatureHeader: mediumtext("signature_header").notNull(),
    statusCode: int("status_code"),
    status: varchar("status", { length: 24 }).notNull(), // DELIVERED | FAILED | BLOCKED_SSRF
    error: varchar("error", { length: 400 }),
    createdAt: createdAtCol(),
  },
  (t) => [
    index("idx_webhook_deliveries_tenant").on(t.tenantId, t.webhookId),
    index("idx_webhook_deliveries_created").on(t.createdAt),
  ],
);

export const coreDocumentSignatures = mysqlTable(
  "core_document_signatures",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    docId: varchar("doc_id", { length: 64 }).notNull(),
    docType: varchar("doc_type", { length: 36 }).notNull(), // INVOICE | PATTI | LR | RECEIPT | BLUEPRINT
    refNumber: varchar("ref_number", { length: 64 }).notNull(),
    refId: varchar("ref_id", { length: 64 }).notNull(),
    issuerName: varchar("issuer_name", { length: 200 }).notNull(),
    recipientName: varchar("recipient_name", { length: 200 }).notNull(),
    totalAmount: decimal("total_amount", { precision: 12, scale: 2 }).notNull().default("0.00"),
    currency: varchar("currency", { length: 8 }).notNull().default("INR"),
    issuedAt: createdAtCol("issued_at"),
    canonicalPayloadHash: varchar("canonical_payload_hash", { length: 64 }).notNull(),
    signatureHybridJson: json("signature_hybrid_json").$type<Record<string, unknown>>().notNull(),
    anchorSlhJson: json("anchor_slh_json").$type<Record<string, unknown>>(),
    keyId: varchar("key_id", { length: 96 }).notNull(),
    revokedAt: nullableDatetimeCol("revoked_at"),
    createdAt: createdAtCol(),
  },
  (t) => [
    uniqueIndex("uq_doc_signatures_doc_id").on(t.docId),
    index("idx_doc_signatures_tenant_ref").on(t.tenantId, t.docType, t.refId),
  ],
);

export const corePlatformState = mysqlTable("core_platform_state", {
  id: varchar("id", { length: 32 }).primaryKey(),
  schemaVersion: varchar("schema_version", { length: 24 }).notNull(),
  cryptoProvider: varchar("crypto_provider", { length: 36 }).notNull(),
  bootSelfTestAt: nullableDatetimeCol("boot_self_test_at"),
  bootSelfTestStatus: varchar("boot_self_test_status", { length: 24 }).notNull().default("PENDING"),
  updatedAt: updatedAtCol(),
});
