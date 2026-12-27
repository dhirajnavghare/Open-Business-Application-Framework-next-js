CREATE TABLE `account` (
	`id` varchar(36) NOT NULL,
	`accountId` varchar(190) NOT NULL,
	`providerId` varchar(64) NOT NULL,
	`userId` varchar(36) NOT NULL,
	`accessToken` text,
	`refreshToken` text,
	`idToken` text,
	`accessTokenExpiresAt` datetime(3),
	`refreshTokenExpiresAt` datetime(3),
	`scope` text,
	`password` text,
	`createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updatedAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `account_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `invitation` (
	`id` varchar(36) NOT NULL,
	`organizationId` varchar(36) NOT NULL,
	`email` varchar(190) NOT NULL,
	`role` varchar(48),
	`status` varchar(24) NOT NULL DEFAULT 'pending',
	`expiresAt` datetime(3) NOT NULL,
	`createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`inviterId` varchar(36) NOT NULL,
	CONSTRAINT `invitation_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `member` (
	`id` varchar(36) NOT NULL,
	`organizationId` varchar(36) NOT NULL,
	`userId` varchar(36) NOT NULL,
	`role` varchar(48) NOT NULL DEFAULT 'member',
	`createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `member_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_ba_member_org_user` UNIQUE(`organizationId`,`userId`)
);
--> statement-breakpoint
CREATE TABLE `organization` (
	`id` varchar(36) NOT NULL,
	`name` varchar(160) NOT NULL,
	`slug` varchar(64) NOT NULL,
	`logo` text,
	`createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`metadata` text,
	CONSTRAINT `organization_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_ba_org_slug` UNIQUE(`slug`)
);
--> statement-breakpoint
CREATE TABLE `session` (
	`id` varchar(36) NOT NULL,
	`expiresAt` datetime(3) NOT NULL,
	`token` varchar(128) NOT NULL,
	`createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updatedAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`ipAddress` varchar(64),
	`userAgent` text,
	`userId` varchar(36) NOT NULL,
	`activeOrganizationId` varchar(36),
	`impersonatedBy` varchar(36),
	CONSTRAINT `session_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_ba_session_token` UNIQUE(`token`)
);
--> statement-breakpoint
CREATE TABLE `twoFactor` (
	`id` varchar(36) NOT NULL,
	`secret` text NOT NULL,
	`backupCodes` text NOT NULL,
	`userId` varchar(36) NOT NULL,
	`verified` boolean DEFAULT false,
	`failedVerificationCount` int DEFAULT 0,
	`lockedUntil` datetime(3),
	CONSTRAINT `twoFactor_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `user` (
	`id` varchar(36) NOT NULL,
	`name` varchar(160) NOT NULL,
	`email` varchar(190) NOT NULL,
	`emailVerified` boolean NOT NULL DEFAULT false,
	`image` text,
	`createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updatedAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`role` varchar(48) DEFAULT 'user',
	`banned` boolean DEFAULT false,
	`banReason` text,
	`banExpires` datetime(3),
	`twoFactorEnabled` boolean DEFAULT false,
	CONSTRAINT `user_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_ba_user_email` UNIQUE(`email`)
);
--> statement-breakpoint
CREATE TABLE `verification` (
	`id` varchar(36) NOT NULL,
	`identifier` varchar(190) NOT NULL,
	`value` text NOT NULL,
	`expiresAt` datetime(3) NOT NULL,
	`createdAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updatedAt` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `verification_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `core_attachments` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`entity_type` varchar(48) NOT NULL,
	`entity_id` varchar(64) NOT NULL,
	`original_name` varchar(240) NOT NULL,
	`mime_type` varchar(120) NOT NULL,
	`size_bytes` int NOT NULL,
	`storage_driver` varchar(16) NOT NULL DEFAULT 'local',
	`storage_key` varchar(300) NOT NULL,
	`sha3_256` varchar(64) NOT NULL,
	`uploaded_by` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `core_attachments_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `core_audit_checkpoints` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`checkpoint_no` int NOT NULL,
	`from_seq` bigint NOT NULL,
	`to_seq` bigint NOT NULL,
	`head_hash` varchar(64) NOT NULL,
	`entry_count` int NOT NULL,
	`signature_hybrid_json` json NOT NULL,
	`anchor_slh_json` json NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `core_audit_checkpoints_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_audit_checkpoints_no` UNIQUE(`tenant_id`,`checkpoint_no`)
);
--> statement-breakpoint
CREATE TABLE `core_audit_logs` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`seq_no` bigint NOT NULL,
	`actor_user_id` varchar(64),
	`actor_role` varchar(48),
	`action` varchar(96) NOT NULL,
	`resource_type` varchar(64) NOT NULL,
	`resource_id` varchar(96),
	`ip_hash` varchar(64),
	`user_agent` varchar(255),
	`payload_json` json NOT NULL,
	`prev_hash` varchar(64) NOT NULL,
	`entry_hash` varchar(64) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `core_audit_logs_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_core_audit_tenant_seq` UNIQUE(`tenant_id`,`seq_no`)
);
--> statement-breakpoint
CREATE TABLE `core_catalog_items` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`sku` varchar(64) NOT NULL,
	`name` varchar(180) NOT NULL,
	`category` varchar(80),
	`unit` varchar(24) NOT NULL DEFAULT 'PCS',
	`hsn_sac` varchar(16),
	`tax_rate` decimal(5,2) NOT NULL DEFAULT '0.00',
	`sale_price` decimal(12,2) NOT NULL DEFAULT '0.00',
	`purchase_price` decimal(12,2) NOT NULL DEFAULT '0.00',
	`mrp` decimal(12,2) NOT NULL DEFAULT '0.00',
	`track_batches` boolean NOT NULL DEFAULT false,
	`custom_fields_json` json NOT NULL,
	`active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `core_catalog_items_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_core_catalog_sku` UNIQUE(`tenant_id`,`sku`)
);
--> statement-breakpoint
CREATE TABLE `core_document_signatures` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`doc_id` varchar(64) NOT NULL,
	`doc_type` varchar(36) NOT NULL,
	`ref_number` varchar(64) NOT NULL,
	`ref_id` varchar(64) NOT NULL,
	`issuer_name` varchar(200) NOT NULL,
	`recipient_name` varchar(200) NOT NULL,
	`total_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
	`currency` varchar(8) NOT NULL DEFAULT 'INR',
	`issued_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`canonical_payload_hash` varchar(64) NOT NULL,
	`signature_hybrid_json` json NOT NULL,
	`anchor_slh_json` json,
	`key_id` varchar(96) NOT NULL,
	`revoked_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `core_document_signatures_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_doc_signatures_doc_id` UNIQUE(`doc_id`)
);
--> statement-breakpoint
CREATE TABLE `core_idempotency_keys` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`idempotency_key` varchar(128) NOT NULL,
	`scope` varchar(64) NOT NULL,
	`status` varchar(24) NOT NULL DEFAULT 'PROCESSING',
	`response_json` json,
	`status_code` int,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`expires_at` datetime(3),
	CONSTRAINT `core_idempotency_keys_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_idempotency_scope_key` UNIQUE(`tenant_id`,`scope`,`idempotency_key`)
);
--> statement-breakpoint
CREATE TABLE `core_ledger_entries` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`party_id` varchar(36),
	`entry_type` varchar(32) NOT NULL,
	`ref_module` varchar(48) NOT NULL,
	`ref_id` varchar(64) NOT NULL,
	`ref_number` varchar(64) NOT NULL,
	`debit` decimal(12,2) NOT NULL DEFAULT '0.00',
	`credit` decimal(12,2) NOT NULL DEFAULT '0.00',
	`balance_after` decimal(12,2) NOT NULL DEFAULT '0.00',
	`entry_date` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`notes` varchar(400),
	`prev_hash` varchar(64) NOT NULL,
	`entry_hash` varchar(64) NOT NULL,
	`signature_json` json,
	`created_by` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `core_ledger_entries_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `core_parties` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`party_type` varchar(32) NOT NULL DEFAULT 'CUSTOMER',
	`name` varchar(180) NOT NULL,
	`phone` varchar(32),
	`email` varchar(160),
	`city` varchar(100),
	`state` varchar(100),
	`state_code` varchar(4),
	`address` varchar(300),
	`gstin_encrypted` text,
	`gstin_masked` varchar(32),
	`pan_encrypted` text,
	`bank_details_encrypted` text,
	`kyc_id_encrypted` text,
	`upi_vpa` varchar(120),
	`credit_limit` decimal(12,2) NOT NULL DEFAULT '0.00',
	`credit_days` int NOT NULL DEFAULT 30,
	`opening_balance` decimal(12,2) NOT NULL DEFAULT '0.00',
	`custom_fields_json` json NOT NULL,
	`active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `core_parties_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `core_platform_state` (
	`id` varchar(32) NOT NULL,
	`schema_version` varchar(24) NOT NULL,
	`crypto_provider` varchar(36) NOT NULL,
	`boot_self_test_at` datetime(3),
	`boot_self_test_status` varchar(24) NOT NULL DEFAULT 'PENDING',
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `core_platform_state_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `core_rate_limits` (
	`bucket_key` varchar(190) NOT NULL,
	`window_start` bigint NOT NULL,
	`hit_count` int NOT NULL DEFAULT 1,
	`expires_at` bigint NOT NULL,
	CONSTRAINT `core_rate_limits_bucket_key` PRIMARY KEY(`bucket_key`)
);
--> statement-breakpoint
CREATE TABLE `core_webhook_deliveries` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`webhook_id` varchar(36) NOT NULL,
	`event_type` varchar(64) NOT NULL,
	`payload_json` json NOT NULL,
	`signature_header` mediumtext NOT NULL,
	`status_code` int,
	`status` varchar(24) NOT NULL,
	`error` varchar(400),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `core_webhook_deliveries_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `core_webhooks` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`name` varchar(120) NOT NULL,
	`url` varchar(500) NOT NULL,
	`secret_encrypted` text NOT NULL,
	`events_json` json NOT NULL,
	`active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `core_webhooks_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `industry_presets` (
	`id` varchar(36) NOT NULL,
	`key` varchar(64) NOT NULL,
	`name` varchar(140) NOT NULL,
	`category` varchar(80) NOT NULL,
	`description` text NOT NULL,
	`modules_json` json NOT NULL,
	`terminology_json` json NOT NULL,
	`default_policies_json` json NOT NULL,
	`custom_fields_json` json NOT NULL,
	`default_print_template` varchar(48) NOT NULL,
	`default_landing_path` varchar(120) NOT NULL,
	`tax_mode` varchar(24) NOT NULL DEFAULT 'GST',
	`primary_color` varchar(16) NOT NULL DEFAULT '#0f766e',
	`accent_color` varchar(16) NOT NULL DEFAULT '#d97706',
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `industry_presets_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_industry_presets_key` UNIQUE(`key`)
);
--> statement-breakpoint
CREATE TABLE `tenant_crypto_keys` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36),
	`kid` varchar(96) NOT NULL,
	`purpose` varchar(36) NOT NULL,
	`alg` varchar(64) NOT NULL,
	`wrap_alg` varchar(80),
	`provider` varchar(36) NOT NULL,
	`key_version` int NOT NULL DEFAULT 1,
	`status` varchar(24) NOT NULL DEFAULT 'ACTIVE',
	`public_key_json` json,
	`wrapped_secret_json` json,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`rotated_at` datetime(3),
	CONSTRAINT `tenant_crypto_keys_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_crypto_keys_kid` UNIQUE(`kid`)
);
--> statement-breakpoint
CREATE TABLE `tenant_custom_fields` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`entity_type` varchar(48) NOT NULL,
	`field_key` varchar(64) NOT NULL,
	`label` varchar(120) NOT NULL,
	`field_type` varchar(24) NOT NULL,
	`required` boolean NOT NULL DEFAULT false,
	`options_json` json,
	`sort_order` int NOT NULL DEFAULT 0,
	`active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `tenant_custom_fields_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_tenant_custom_fields` UNIQUE(`tenant_id`,`entity_type`,`field_key`)
);
--> statement-breakpoint
CREATE TABLE `tenant_domains` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`domain` varchar(190) NOT NULL,
	`is_primary` boolean NOT NULL DEFAULT false,
	`verified_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `tenant_domains_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_tenant_domains_domain` UNIQUE(`domain`)
);
--> statement-breakpoint
CREATE TABLE `tenant_modules` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`module_key` varchar(64) NOT NULL,
	`enabled` boolean NOT NULL DEFAULT false,
	`config_json` json NOT NULL,
	`expires_at` datetime(3),
	`updated_by` varchar(64),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `tenant_modules_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_tenant_modules_key` UNIQUE(`tenant_id`,`module_key`)
);
--> statement-breakpoint
CREATE TABLE `tenant_number_series` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`series_key` varchar(48) NOT NULL,
	`prefix` varchar(24) NOT NULL,
	`financial_year` varchar(12) NOT NULL,
	`next_number` int NOT NULL DEFAULT 1,
	`padding` int NOT NULL DEFAULT 4,
	`suffix` varchar(24) NOT NULL DEFAULT '',
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `tenant_number_series_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_tenant_number_series` UNIQUE(`tenant_id`,`series_key`,`financial_year`)
);
--> statement-breakpoint
CREATE TABLE `tenant_profiles` (
	`tenant_id` varchar(36) NOT NULL,
	`legal_name` varchar(200) NOT NULL,
	`trade_name` varchar(200),
	`gstin_encrypted` text,
	`gstin_masked` varchar(32),
	`pan_encrypted` text,
	`bank_details_encrypted` text,
	`address_line` varchar(300),
	`city` varchar(100),
	`state` varchar(100),
	`state_code` varchar(4),
	`pincode` varchar(12),
	`phone` varchar(32),
	`email` varchar(160),
	`logo_url` varchar(300),
	`upi_vpa` varchar(120),
	`primary_color` varchar(16) NOT NULL DEFAULT '#0f766e',
	`accent_color` varchar(16) NOT NULL DEFAULT '#d97706',
	`default_landing_path` varchar(120) NOT NULL DEFAULT '/dashboard',
	`tax_mode` varchar(24) NOT NULL DEFAULT 'GST',
	`locale` varchar(12) NOT NULL DEFAULT 'en',
	`terminology_json` json NOT NULL,
	`print_settings_json` json NOT NULL,
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `tenant_profiles_tenant_id` PRIMARY KEY(`tenant_id`)
);
--> statement-breakpoint
CREATE TABLE `tenant_quotas` (
	`tenant_id` varchar(36) NOT NULL,
	`max_users` int NOT NULL DEFAULT 25,
	`max_branches` int NOT NULL DEFAULT 5,
	`max_monthly_invoices` int NOT NULL DEFAULT 2000,
	`max_storage_mb` int NOT NULL DEFAULT 1024,
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `tenant_quotas_tenant_id` PRIMARY KEY(`tenant_id`)
);
--> statement-breakpoint
CREATE TABLE `tenants` (
	`id` varchar(36) NOT NULL,
	`slug` varchar(64) NOT NULL,
	`name` varchar(160) NOT NULL,
	`status` varchar(24) NOT NULL DEFAULT 'ACTIVE',
	`preset_key` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `tenants_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_tenants_slug` UNIQUE(`slug`)
);
--> statement-breakpoint
CREATE TABLE `mod_billing_invoice_lines` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`invoice_id` varchar(36) NOT NULL,
	`item_id` varchar(36),
	`batch_id` varchar(36),
	`godown_id` varchar(36),
	`description` varchar(240) NOT NULL,
	`hsn_sac` varchar(16),
	`qty` decimal(12,4) NOT NULL,
	`unit` varchar(24) NOT NULL DEFAULT 'PCS',
	`rate` decimal(12,2) NOT NULL,
	`discount_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
	`tax_rate` decimal(5,2) NOT NULL DEFAULT '0.00',
	`cgst_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
	`sgst_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
	`igst_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
	`line_total` decimal(12,2) NOT NULL,
	`sort_order` int NOT NULL DEFAULT 0,
	CONSTRAINT `mod_billing_invoice_lines_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `mod_billing_invoices` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`invoice_number` varchar(64) NOT NULL,
	`invoice_type` varchar(32) NOT NULL DEFAULT 'TAX_INVOICE',
	`party_id` varchar(36) NOT NULL,
	`issue_date` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`due_date` datetime(3),
	`tax_mode` varchar(24) NOT NULL DEFAULT 'GST',
	`place_of_supply_state_code` varchar(4),
	`is_inter_state` int NOT NULL DEFAULT 0,
	`subtotal` decimal(12,2) NOT NULL DEFAULT '0.00',
	`discount_total` decimal(12,2) NOT NULL DEFAULT '0.00',
	`cgst_total` decimal(12,2) NOT NULL DEFAULT '0.00',
	`sgst_total` decimal(12,2) NOT NULL DEFAULT '0.00',
	`igst_total` decimal(12,2) NOT NULL DEFAULT '0.00',
	`round_off` decimal(12,2) NOT NULL DEFAULT '0.00',
	`grand_total` decimal(12,2) NOT NULL DEFAULT '0.00',
	`paid_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
	`status` varchar(24) NOT NULL DEFAULT 'DRAFT',
	`print_template` varchar(48) NOT NULL DEFAULT 'a4_gst_invoice',
	`doc_signature_id` varchar(64),
	`mandi_meta_json` json,
	`custom_fields_json` json NOT NULL,
	`notes` varchar(500),
	`idempotency_key` varchar(128),
	`finalized_at` datetime(3),
	`created_by` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_billing_invoices_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_mod_billing_inv_num` UNIQUE(`tenant_id`,`invoice_number`)
);
--> statement-breakpoint
CREATE TABLE `mod_billing_mandi_settlements` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`invoice_id` varchar(36) NOT NULL,
	`party_id` varchar(36) NOT NULL,
	`commodity` varchar(120) NOT NULL,
	`bags_count` int NOT NULL DEFAULT 0,
	`gross_weight_kg` decimal(12,4) NOT NULL,
	`tare_weight_kg` decimal(12,4) NOT NULL DEFAULT '0.0000',
	`net_weight_kg` decimal(12,4) NOT NULL,
	`rate_per_quintal` decimal(12,2) NOT NULL,
	`gross_value` decimal(12,2) NOT NULL,
	`hamali_charge` decimal(12,2) NOT NULL DEFAULT '0.00',
	`tulai_charge` decimal(12,2) NOT NULL DEFAULT '0.00',
	`commission_pct` decimal(5,2) NOT NULL DEFAULT '0.00',
	`commission_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
	`net_payable` decimal(12,2) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_billing_mandi_settlements_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `mod_billing_payments` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`payment_number` varchar(64) NOT NULL,
	`invoice_id` varchar(36) NOT NULL,
	`party_id` varchar(36) NOT NULL,
	`amount` decimal(12,2) NOT NULL,
	`mode` varchar(24) NOT NULL DEFAULT 'UPI',
	`reference_no` varchar(120),
	`payment_date` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`notes` varchar(400),
	`idempotency_key` varchar(128),
	`created_by` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_billing_payments_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_mod_billing_pay_num` UNIQUE(`tenant_id`,`payment_number`)
);
--> statement-breakpoint
CREATE TABLE `mod_inventory_batches` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`item_id` varchar(36) NOT NULL,
	`godown_id` varchar(36) NOT NULL,
	`rack_id` varchar(36),
	`party_id` varchar(36),
	`batch_number` varchar(64) NOT NULL,
	`mfg_date` datetime(3),
	`expiry_date` datetime(3),
	`qty_available` decimal(12,4) NOT NULL DEFAULT '0.0000',
	`qty_reserved` decimal(12,4) NOT NULL DEFAULT '0.0000',
	`unit_cost` decimal(12,2) NOT NULL DEFAULT '0.00',
	`mrp` decimal(12,2) NOT NULL DEFAULT '0.00',
	`custom_fields_json` json NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_inventory_batches_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_mod_inv_batch` UNIQUE(`tenant_id`,`item_id`,`godown_id`,`batch_number`)
);
--> statement-breakpoint
CREATE TABLE `mod_inventory_godowns` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`code` varchar(32) NOT NULL,
	`name` varchar(140) NOT NULL,
	`city` varchar(100),
	`address` varchar(300),
	`capacity_pallets` int NOT NULL DEFAULT 0,
	`active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_inventory_godowns_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_mod_inv_godown_code` UNIQUE(`tenant_id`,`code`)
);
--> statement-breakpoint
CREATE TABLE `mod_inventory_hamali_logs` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`godown_id` varchar(36) NOT NULL,
	`party_id` varchar(36),
	`log_date` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`work_type` varchar(32) NOT NULL,
	`bags_or_pallets` decimal(12,4) NOT NULL,
	`rate` decimal(12,2) NOT NULL,
	`amount` decimal(12,2) NOT NULL,
	`notes` varchar(300),
	`created_by` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_inventory_hamali_logs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `mod_inventory_movements` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`movement_type` varchar(32) NOT NULL,
	`ref_number` varchar(64) NOT NULL,
	`item_id` varchar(36) NOT NULL,
	`batch_id` varchar(36) NOT NULL,
	`godown_id` varchar(36) NOT NULL,
	`qty_delta` decimal(12,4) NOT NULL,
	`balance_after` decimal(12,4) NOT NULL,
	`ref_module` varchar(48) NOT NULL,
	`ref_id` varchar(64) NOT NULL,
	`notes` varchar(400),
	`created_by` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_inventory_movements_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `mod_inventory_racks` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`godown_id` varchar(36) NOT NULL,
	`code` varchar(32) NOT NULL,
	`zone` varchar(64),
	`max_weight_kg` decimal(12,4) NOT NULL DEFAULT '0.0000',
	`active` boolean NOT NULL DEFAULT true,
	CONSTRAINT `mod_inventory_racks_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_mod_inv_rack_code` UNIQUE(`tenant_id`,`godown_id`,`code`)
);
--> statement-breakpoint
CREATE TABLE `mod_units_bookings` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`booking_number` varchar(64) NOT NULL,
	`unit_id` varchar(36) NOT NULL,
	`party_id` varchar(36) NOT NULL,
	`booking_type` varchar(32) NOT NULL,
	`shift_name` varchar(48),
	`start_date` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`end_date` datetime(3),
	`hold_expires_at` datetime(3),
	`amount` decimal(12,2) NOT NULL DEFAULT '0.00',
	`deposit_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
	`status` varchar(24) NOT NULL DEFAULT 'HELD',
	`notes` varchar(400),
	`custom_fields_json` json NOT NULL,
	`created_by` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_units_bookings_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_mod_units_booking_num` UNIQUE(`tenant_id`,`booking_number`)
);
--> statement-breakpoint
CREATE TABLE `mod_units_groups` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`name` varchar(140) NOT NULL,
	`group_type` varchar(32) NOT NULL,
	`layout_width` int NOT NULL DEFAULT 800,
	`layout_height` int NOT NULL DEFAULT 500,
	`description` varchar(300),
	`active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_units_groups_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `mod_units_items` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`group_id` varchar(36) NOT NULL,
	`code` varchar(32) NOT NULL,
	`label` varchar(100) NOT NULL,
	`unit_type` varchar(24) NOT NULL,
	`area_sqft` decimal(12,4) NOT NULL DEFAULT '0.0000',
	`monthly_rent` decimal(12,2) NOT NULL DEFAULT '0.00',
	`base_price` decimal(12,2) NOT NULL DEFAULT '0.00',
	`shift_label` varchar(48),
	`status` varchar(24) NOT NULL DEFAULT 'AVAILABLE',
	`svg_x` int NOT NULL DEFAULT 0,
	`svg_y` int NOT NULL DEFAULT 0,
	`svg_w` int NOT NULL DEFAULT 80,
	`svg_h` int NOT NULL DEFAULT 60,
	`metadata_json` json NOT NULL,
	`active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_units_items_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_mod_units_code` UNIQUE(`tenant_id`,`group_id`,`code`)
);
--> statement-breakpoint
CREATE TABLE `mod_units_meter_readings` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`group_id` varchar(36) NOT NULL,
	`unit_id` varchar(36),
	`meter_code` varchar(48) NOT NULL,
	`reading_date` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`previous_reading` decimal(12,4) NOT NULL,
	`current_reading` decimal(12,4) NOT NULL,
	`consumed_units` decimal(12,4) NOT NULL,
	`rate_per_unit` decimal(12,2) NOT NULL,
	`total_charge` decimal(12,2) NOT NULL,
	`split_count` int NOT NULL DEFAULT 1,
	`per_occupant_share` decimal(12,2) NOT NULL,
	`allocated_json` json NOT NULL,
	`created_by` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_units_meter_readings_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `mod_logistics_lrs` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`lr_number` varchar(64) NOT NULL,
	`consignor_id` varchar(36) NOT NULL,
	`consignee_id` varchar(36) NOT NULL,
	`origin_city` varchar(100) NOT NULL,
	`destination_city` varchar(100) NOT NULL,
	`payment_type` varchar(16) NOT NULL DEFAULT 'TO_PAY',
	`description_of_goods` varchar(240) NOT NULL,
	`packages_count` int NOT NULL DEFAULT 1,
	`actual_weight_kg` decimal(12,4) NOT NULL DEFAULT '0.0000',
	`charged_weight_kg` decimal(12,4) NOT NULL DEFAULT '0.0000',
	`freight_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
	`hamali_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
	`docket_charge` decimal(12,2) NOT NULL DEFAULT '0.00',
	`total_freight` decimal(12,2) NOT NULL DEFAULT '0.00',
	`status` varchar(24) NOT NULL DEFAULT 'BOOKED',
	`invoice_id` varchar(36),
	`doc_signature_id` varchar(64),
	`custom_fields_json` json NOT NULL,
	`lr_date` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`created_by` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_logistics_lrs_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_mod_log_lr_num` UNIQUE(`tenant_id`,`lr_number`)
);
--> statement-breakpoint
CREATE TABLE `mod_logistics_manifest_items` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`manifest_id` varchar(36) NOT NULL,
	`lr_id` varchar(36) NOT NULL,
	`to_pay_expected` decimal(12,2) NOT NULL DEFAULT '0.00',
	`to_pay_collected` decimal(12,2) NOT NULL DEFAULT '0.00',
	`reconciled_at` datetime(3),
	CONSTRAINT `mod_logistics_manifest_items_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_mod_log_manifest_lr` UNIQUE(`tenant_id`,`manifest_id`,`lr_id`)
);
--> statement-breakpoint
CREATE TABLE `mod_logistics_manifests` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`manifest_number` varchar(64) NOT NULL,
	`vehicle_id` varchar(36),
	`origin_hub` varchar(100) NOT NULL,
	`destination_hub` varchar(100) NOT NULL,
	`dispatch_date` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`total_packages` int NOT NULL DEFAULT 0,
	`total_weight_kg` decimal(12,4) NOT NULL DEFAULT '0.0000',
	`total_to_pay_expected` decimal(12,2) NOT NULL DEFAULT '0.00',
	`total_to_pay_collected` decimal(12,2) NOT NULL DEFAULT '0.00',
	`status` varchar(24) NOT NULL DEFAULT 'DRAFT',
	`notes` varchar(400),
	`created_by` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_logistics_manifests_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_mod_log_manifest_num` UNIQUE(`tenant_id`,`manifest_number`)
);
--> statement-breakpoint
CREATE TABLE `mod_logistics_pods` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`lr_id` varchar(36) NOT NULL,
	`received_by_name` varchar(140) NOT NULL,
	`received_by_phone` varchar(32),
	`delivered_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`remarks` varchar(400),
	`signature_data_url` mediumtext,
	`attachment_id` varchar(36),
	`verified_at` datetime(3),
	`verified_by` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_logistics_pods_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_mod_log_pod_lr` UNIQUE(`tenant_id`,`lr_id`)
);
--> statement-breakpoint
CREATE TABLE `mod_logistics_trip_expenses` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`manifest_id` varchar(36),
	`vehicle_id` varchar(36),
	`expense_type` varchar(32) NOT NULL,
	`amount` decimal(12,2) NOT NULL,
	`expense_date` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`location` varchar(120),
	`notes` varchar(400),
	`idempotency_key` varchar(128),
	`created_by` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_logistics_trip_expenses_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_mod_log_exp_idem` UNIQUE(`tenant_id`,`idempotency_key`)
);
--> statement-breakpoint
CREATE TABLE `mod_logistics_vehicles` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`reg_number` varchar(32) NOT NULL,
	`vehicle_type` varchar(48) NOT NULL,
	`capacity_ton` decimal(12,4) NOT NULL DEFAULT '0.0000',
	`driver_name` varchar(120),
	`driver_phone` varchar(32),
	`active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_logistics_vehicles_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_mod_log_veh_reg` UNIQUE(`tenant_id`,`reg_number`)
);
--> statement-breakpoint
CREATE TABLE `mod_recovery_outbox` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`party_id` varchar(36),
	`ref_module` varchar(48) NOT NULL,
	`ref_id` varchar(64) NOT NULL,
	`ref_number` varchar(64) NOT NULL,
	`phone` varchar(32) NOT NULL,
	`language` varchar(8) NOT NULL DEFAULT 'en',
	`aging_bucket` varchar(24) NOT NULL,
	`amount_due` decimal(12,2) NOT NULL DEFAULT '0.00',
	`message_text` text NOT NULL,
	`upi_link` varchar(500),
	`wa_me_link` text,
	`provider` varchar(24) NOT NULL DEFAULT 'WA_ME_FALLBACK',
	`status` varchar(24) NOT NULL DEFAULT 'QUEUED',
	`provider_message_id` varchar(128),
	`error` varchar(400),
	`scheduled_for` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`sent_at` datetime(3),
	`created_by` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_recovery_outbox_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `mod_recovery_templates` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`template_key` varchar(64) NOT NULL,
	`name` varchar(140) NOT NULL,
	`language` varchar(8) NOT NULL DEFAULT 'en',
	`body_text` text NOT NULL,
	`include_upi_qr` boolean NOT NULL DEFAULT true,
	`active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_recovery_templates_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_mod_rec_tpl_key` UNIQUE(`tenant_id`,`template_key`,`language`)
);
--> statement-breakpoint
CREATE TABLE `mod_portal_access_links` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`user_id` varchar(36) NOT NULL,
	`party_id` varchar(36) NOT NULL,
	`display_name` varchar(140) NOT NULL,
	`can_view_billing` boolean NOT NULL DEFAULT true,
	`can_view_inventory` boolean NOT NULL DEFAULT true,
	`can_view_units` boolean NOT NULL DEFAULT true,
	`can_view_logistics` boolean NOT NULL DEFAULT true,
	`active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_portal_access_links_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_mod_portal_user_tenant` UNIQUE(`tenant_id`,`user_id`)
);
--> statement-breakpoint
ALTER TABLE `account` ADD CONSTRAINT `account_userId_user_id_fk` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invitation` ADD CONSTRAINT `invitation_organizationId_organization_id_fk` FOREIGN KEY (`organizationId`) REFERENCES `organization`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invitation` ADD CONSTRAINT `invitation_inviterId_user_id_fk` FOREIGN KEY (`inviterId`) REFERENCES `user`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `member` ADD CONSTRAINT `member_organizationId_organization_id_fk` FOREIGN KEY (`organizationId`) REFERENCES `organization`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `member` ADD CONSTRAINT `member_userId_user_id_fk` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `session` ADD CONSTRAINT `session_userId_user_id_fk` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `twoFactor` ADD CONSTRAINT `twoFactor_userId_user_id_fk` FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `core_attachments` ADD CONSTRAINT `core_attachments_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `core_audit_checkpoints` ADD CONSTRAINT `core_audit_checkpoints_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `core_audit_logs` ADD CONSTRAINT `core_audit_logs_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `core_catalog_items` ADD CONSTRAINT `core_catalog_items_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `core_document_signatures` ADD CONSTRAINT `core_document_signatures_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `core_idempotency_keys` ADD CONSTRAINT `core_idempotency_keys_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `core_ledger_entries` ADD CONSTRAINT `core_ledger_entries_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `core_ledger_entries` ADD CONSTRAINT `core_ledger_entries_party_id_core_parties_id_fk` FOREIGN KEY (`party_id`) REFERENCES `core_parties`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `core_parties` ADD CONSTRAINT `core_parties_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `core_webhook_deliveries` ADD CONSTRAINT `core_webhook_deliveries_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `core_webhook_deliveries` ADD CONSTRAINT `core_webhook_deliveries_webhook_id_core_webhooks_id_fk` FOREIGN KEY (`webhook_id`) REFERENCES `core_webhooks`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `core_webhooks` ADD CONSTRAINT `core_webhooks_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tenant_crypto_keys` ADD CONSTRAINT `tenant_crypto_keys_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tenant_custom_fields` ADD CONSTRAINT `tenant_custom_fields_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tenant_domains` ADD CONSTRAINT `tenant_domains_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tenant_modules` ADD CONSTRAINT `tenant_modules_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tenant_number_series` ADD CONSTRAINT `tenant_number_series_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tenant_profiles` ADD CONSTRAINT `tenant_profiles_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tenant_quotas` ADD CONSTRAINT `tenant_quotas_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_billing_invoice_lines` ADD CONSTRAINT `mod_billing_invoice_lines_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_billing_invoice_lines` ADD CONSTRAINT `mod_billing_invoice_lines_invoice_id_mod_billing_invoices_id_fk` FOREIGN KEY (`invoice_id`) REFERENCES `mod_billing_invoices`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_billing_invoice_lines` ADD CONSTRAINT `mod_billing_invoice_lines_item_id_core_catalog_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `core_catalog_items`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_billing_invoices` ADD CONSTRAINT `mod_billing_invoices_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_billing_invoices` ADD CONSTRAINT `mod_billing_invoices_party_id_core_parties_id_fk` FOREIGN KEY (`party_id`) REFERENCES `core_parties`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_billing_mandi_settlements` ADD CONSTRAINT `mod_billing_mandi_settlements_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_billing_mandi_settlements` ADD CONSTRAINT `mod_billing_mandi_settlements_party_id_core_parties_id_fk` FOREIGN KEY (`party_id`) REFERENCES `core_parties`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_billing_mandi_settlements` ADD CONSTRAINT `fk_mandi_inv` FOREIGN KEY (`invoice_id`) REFERENCES `mod_billing_invoices`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_billing_payments` ADD CONSTRAINT `mod_billing_payments_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_billing_payments` ADD CONSTRAINT `mod_billing_payments_invoice_id_mod_billing_invoices_id_fk` FOREIGN KEY (`invoice_id`) REFERENCES `mod_billing_invoices`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_billing_payments` ADD CONSTRAINT `mod_billing_payments_party_id_core_parties_id_fk` FOREIGN KEY (`party_id`) REFERENCES `core_parties`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_inventory_batches` ADD CONSTRAINT `mod_inventory_batches_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_inventory_batches` ADD CONSTRAINT `mod_inventory_batches_item_id_core_catalog_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `core_catalog_items`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_inventory_batches` ADD CONSTRAINT `mod_inventory_batches_godown_id_mod_inventory_godowns_id_fk` FOREIGN KEY (`godown_id`) REFERENCES `mod_inventory_godowns`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_inventory_batches` ADD CONSTRAINT `mod_inventory_batches_rack_id_mod_inventory_racks_id_fk` FOREIGN KEY (`rack_id`) REFERENCES `mod_inventory_racks`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_inventory_batches` ADD CONSTRAINT `mod_inventory_batches_party_id_core_parties_id_fk` FOREIGN KEY (`party_id`) REFERENCES `core_parties`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_inventory_godowns` ADD CONSTRAINT `mod_inventory_godowns_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_inventory_hamali_logs` ADD CONSTRAINT `mod_inventory_hamali_logs_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_inventory_hamali_logs` ADD CONSTRAINT `mod_inventory_hamali_logs_godown_id_mod_inventory_godowns_id_fk` FOREIGN KEY (`godown_id`) REFERENCES `mod_inventory_godowns`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_inventory_hamali_logs` ADD CONSTRAINT `mod_inventory_hamali_logs_party_id_core_parties_id_fk` FOREIGN KEY (`party_id`) REFERENCES `core_parties`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_inventory_movements` ADD CONSTRAINT `mod_inventory_movements_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_inventory_movements` ADD CONSTRAINT `mod_inventory_movements_item_id_core_catalog_items_id_fk` FOREIGN KEY (`item_id`) REFERENCES `core_catalog_items`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_inventory_movements` ADD CONSTRAINT `mod_inventory_movements_batch_id_mod_inventory_batches_id_fk` FOREIGN KEY (`batch_id`) REFERENCES `mod_inventory_batches`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_inventory_movements` ADD CONSTRAINT `mod_inventory_movements_godown_id_mod_inventory_godowns_id_fk` FOREIGN KEY (`godown_id`) REFERENCES `mod_inventory_godowns`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_inventory_racks` ADD CONSTRAINT `mod_inventory_racks_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_inventory_racks` ADD CONSTRAINT `mod_inventory_racks_godown_id_mod_inventory_godowns_id_fk` FOREIGN KEY (`godown_id`) REFERENCES `mod_inventory_godowns`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_units_bookings` ADD CONSTRAINT `mod_units_bookings_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_units_bookings` ADD CONSTRAINT `mod_units_bookings_unit_id_mod_units_items_id_fk` FOREIGN KEY (`unit_id`) REFERENCES `mod_units_items`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_units_bookings` ADD CONSTRAINT `mod_units_bookings_party_id_core_parties_id_fk` FOREIGN KEY (`party_id`) REFERENCES `core_parties`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_units_groups` ADD CONSTRAINT `mod_units_groups_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_units_items` ADD CONSTRAINT `mod_units_items_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_units_items` ADD CONSTRAINT `mod_units_items_group_id_mod_units_groups_id_fk` FOREIGN KEY (`group_id`) REFERENCES `mod_units_groups`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_units_meter_readings` ADD CONSTRAINT `mod_units_meter_readings_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_units_meter_readings` ADD CONSTRAINT `mod_units_meter_readings_group_id_mod_units_groups_id_fk` FOREIGN KEY (`group_id`) REFERENCES `mod_units_groups`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_units_meter_readings` ADD CONSTRAINT `mod_units_meter_readings_unit_id_mod_units_items_id_fk` FOREIGN KEY (`unit_id`) REFERENCES `mod_units_items`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_logistics_lrs` ADD CONSTRAINT `mod_logistics_lrs_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_logistics_lrs` ADD CONSTRAINT `mod_logistics_lrs_consignor_id_core_parties_id_fk` FOREIGN KEY (`consignor_id`) REFERENCES `core_parties`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_logistics_lrs` ADD CONSTRAINT `mod_logistics_lrs_consignee_id_core_parties_id_fk` FOREIGN KEY (`consignee_id`) REFERENCES `core_parties`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_logistics_manifest_items` ADD CONSTRAINT `mod_logistics_manifest_items_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_logistics_manifest_items` ADD CONSTRAINT `mod_logistics_manifest_items_lr_id_mod_logistics_lrs_id_fk` FOREIGN KEY (`lr_id`) REFERENCES `mod_logistics_lrs`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_logistics_manifest_items` ADD CONSTRAINT `fk_manifest_item_mnf` FOREIGN KEY (`manifest_id`) REFERENCES `mod_logistics_manifests`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_logistics_manifests` ADD CONSTRAINT `mod_logistics_manifests_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_logistics_manifests` ADD CONSTRAINT `mod_logistics_manifests_vehicle_id_mod_logistics_vehicles_id_fk` FOREIGN KEY (`vehicle_id`) REFERENCES `mod_logistics_vehicles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_logistics_pods` ADD CONSTRAINT `mod_logistics_pods_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_logistics_pods` ADD CONSTRAINT `mod_logistics_pods_lr_id_mod_logistics_lrs_id_fk` FOREIGN KEY (`lr_id`) REFERENCES `mod_logistics_lrs`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_logistics_trip_expenses` ADD CONSTRAINT `mod_logistics_trip_expenses_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_logistics_trip_expenses` ADD CONSTRAINT `fk_trip_exp_mnf` FOREIGN KEY (`manifest_id`) REFERENCES `mod_logistics_manifests`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_logistics_trip_expenses` ADD CONSTRAINT `fk_trip_exp_veh` FOREIGN KEY (`vehicle_id`) REFERENCES `mod_logistics_vehicles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_logistics_vehicles` ADD CONSTRAINT `mod_logistics_vehicles_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_recovery_outbox` ADD CONSTRAINT `mod_recovery_outbox_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_recovery_outbox` ADD CONSTRAINT `mod_recovery_outbox_party_id_core_parties_id_fk` FOREIGN KEY (`party_id`) REFERENCES `core_parties`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_recovery_templates` ADD CONSTRAINT `mod_recovery_templates_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_portal_access_links` ADD CONSTRAINT `mod_portal_access_links_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_portal_access_links` ADD CONSTRAINT `mod_portal_access_links_party_id_core_parties_id_fk` FOREIGN KEY (`party_id`) REFERENCES `core_parties`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_ba_account_user` ON `account` (`userId`);--> statement-breakpoint
CREATE INDEX `idx_ba_invitation_org` ON `invitation` (`organizationId`);--> statement-breakpoint
CREATE INDEX `idx_ba_member_user` ON `member` (`userId`);--> statement-breakpoint
CREATE INDEX `idx_ba_session_user` ON `session` (`userId`);--> statement-breakpoint
CREATE INDEX `idx_ba_twofactor_user` ON `twoFactor` (`userId`);--> statement-breakpoint
CREATE INDEX `idx_ba_verification_identifier` ON `verification` (`identifier`);--> statement-breakpoint
CREATE INDEX `idx_core_attachments_tenant_entity` ON `core_attachments` (`tenant_id`,`entity_type`,`entity_id`);--> statement-breakpoint
CREATE INDEX `idx_core_audit_tenant_action` ON `core_audit_logs` (`tenant_id`,`action`);--> statement-breakpoint
CREATE INDEX `idx_core_catalog_tenant` ON `core_catalog_items` (`tenant_id`,`active`);--> statement-breakpoint
CREATE INDEX `idx_doc_signatures_tenant_ref` ON `core_document_signatures` (`tenant_id`,`doc_type`,`ref_id`);--> statement-breakpoint
CREATE INDEX `idx_core_ledger_tenant_party` ON `core_ledger_entries` (`tenant_id`,`party_id`,`entry_date`);--> statement-breakpoint
CREATE INDEX `idx_core_ledger_ref` ON `core_ledger_entries` (`tenant_id`,`ref_module`,`ref_id`);--> statement-breakpoint
CREATE INDEX `idx_core_parties_tenant_type` ON `core_parties` (`tenant_id`,`party_type`);--> statement-breakpoint
CREATE INDEX `idx_core_parties_tenant_name` ON `core_parties` (`tenant_id`,`name`);--> statement-breakpoint
CREATE INDEX `idx_webhook_deliveries_tenant` ON `core_webhook_deliveries` (`tenant_id`,`webhook_id`);--> statement-breakpoint
CREATE INDEX `idx_core_webhooks_tenant` ON `core_webhooks` (`tenant_id`,`active`);--> statement-breakpoint
CREATE INDEX `idx_crypto_keys_tenant_purpose` ON `tenant_crypto_keys` (`tenant_id`,`purpose`,`status`);--> statement-breakpoint
CREATE INDEX `idx_tenant_custom_fields_tenant` ON `tenant_custom_fields` (`tenant_id`,`entity_type`);--> statement-breakpoint
CREATE INDEX `idx_tenant_domains_tenant` ON `tenant_domains` (`tenant_id`);--> statement-breakpoint
CREATE INDEX `idx_tenant_modules_tenant` ON `tenant_modules` (`tenant_id`);--> statement-breakpoint
CREATE INDEX `idx_mod_billing_lines_inv` ON `mod_billing_invoice_lines` (`tenant_id`,`invoice_id`);--> statement-breakpoint
CREATE INDEX `idx_mod_billing_inv_tenant_status` ON `mod_billing_invoices` (`tenant_id`,`status`,`issue_date`);--> statement-breakpoint
CREATE INDEX `idx_mod_billing_inv_party` ON `mod_billing_invoices` (`tenant_id`,`party_id`);--> statement-breakpoint
CREATE INDEX `idx_mod_mandi_inv` ON `mod_billing_mandi_settlements` (`tenant_id`,`invoice_id`);--> statement-breakpoint
CREATE INDEX `idx_mod_billing_pay_inv` ON `mod_billing_payments` (`tenant_id`,`invoice_id`);--> statement-breakpoint
CREATE INDEX `idx_mod_inv_batch_expiry` ON `mod_inventory_batches` (`tenant_id`,`expiry_date`);--> statement-breakpoint
CREATE INDEX `idx_mod_inv_batch_party` ON `mod_inventory_batches` (`tenant_id`,`party_id`);--> statement-breakpoint
CREATE INDEX `idx_mod_inv_hamali_tenant` ON `mod_inventory_hamali_logs` (`tenant_id`,`log_date`);--> statement-breakpoint
CREATE INDEX `idx_mod_inv_mov_tenant_date` ON `mod_inventory_movements` (`tenant_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_mod_inv_mov_batch` ON `mod_inventory_movements` (`tenant_id`,`batch_id`);--> statement-breakpoint
CREATE INDEX `idx_mod_units_bookings_unit` ON `mod_units_bookings` (`tenant_id`,`unit_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_mod_units_bookings_party` ON `mod_units_bookings` (`tenant_id`,`party_id`);--> statement-breakpoint
CREATE INDEX `idx_mod_units_groups_tenant` ON `mod_units_groups` (`tenant_id`,`group_type`);--> statement-breakpoint
CREATE INDEX `idx_mod_units_status` ON `mod_units_items` (`tenant_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_mod_units_meter_tenant` ON `mod_units_meter_readings` (`tenant_id`,`group_id`,`reading_date`);--> statement-breakpoint
CREATE INDEX `idx_mod_log_lr_status` ON `mod_logistics_lrs` (`tenant_id`,`status`,`lr_date`);--> statement-breakpoint
CREATE INDEX `idx_mod_log_lr_parties` ON `mod_logistics_lrs` (`tenant_id`,`consignor_id`,`consignee_id`);--> statement-breakpoint
CREATE INDEX `idx_mod_log_exp_tenant` ON `mod_logistics_trip_expenses` (`tenant_id`,`expense_date`);--> statement-breakpoint
CREATE INDEX `idx_mod_rec_outbox_tenant_status` ON `mod_recovery_outbox` (`tenant_id`,`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_mod_rec_outbox_bucket` ON `mod_recovery_outbox` (`tenant_id`,`aging_bucket`);--> statement-breakpoint
CREATE INDEX `idx_mod_portal_party` ON `mod_portal_access_links` (`tenant_id`,`party_id`);