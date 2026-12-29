CREATE INDEX `idx_ba_session_expires` ON `session` (`expiresAt`);--> statement-breakpoint
CREATE INDEX `idx_ba_verification_expires` ON `verification` (`expiresAt`);--> statement-breakpoint
CREATE INDEX `idx_idempotency_created` ON `core_idempotency_keys` (`created_at`);--> statement-breakpoint
CREATE INDEX `idx_rate_limits_expires` ON `core_rate_limits` (`expires_at`);--> statement-breakpoint
CREATE INDEX `idx_webhook_deliveries_created` ON `core_webhook_deliveries` (`created_at`);--> statement-breakpoint
CREATE INDEX `idx_mod_billing_inv_created` ON `mod_billing_invoices` (`tenant_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_manifest_items_tenant_lr` ON `mod_logistics_manifest_items` (`tenant_id`,`lr_id`);--> statement-breakpoint
CREATE INDEX `idx_mod_rec_outbox_dedupe` ON `mod_recovery_outbox` (`tenant_id`,`ref_id`,`status`,`created_at`);