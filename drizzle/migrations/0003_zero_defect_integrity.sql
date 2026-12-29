ALTER TABLE `core_ledger_entries` ADD `seq_no` bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `mod_billing_invoices` ADD CONSTRAINT `uq_mod_billing_inv_idem` UNIQUE(`tenant_id`,`idempotency_key`);--> statement-breakpoint
ALTER TABLE `mod_billing_payments` ADD CONSTRAINT `uq_mod_billing_pay_idem` UNIQUE(`tenant_id`,`idempotency_key`);--> statement-breakpoint
ALTER TABLE `mod_mill_runs` ADD CONSTRAINT `uq_mill_runs_ticket` UNIQUE(`tenant_id`,`weighbridge_ticket`);--> statement-breakpoint
CREATE INDEX `idx_core_ledger_party_seq` ON `core_ledger_entries` (`tenant_id`,`party_id`,`seq_no`);--> statement-breakpoint
CREATE INDEX `idx_core_ledger_party_created` ON `core_ledger_entries` (`tenant_id`,`party_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `idx_mod_billing_inv_issue` ON `mod_billing_invoices` (`tenant_id`,`issue_date`);--> statement-breakpoint
CREATE INDEX `idx_mod_units_bookings_status_exp` ON `mod_units_bookings` (`tenant_id`,`status`,`hold_expires_at`);--> statement-breakpoint
CREATE INDEX `idx_mod_log_lrs_invoice` ON `mod_logistics_lrs` (`tenant_id`,`invoice_id`);--> statement-breakpoint
UPDATE `core_ledger_entries` AS `e` INNER JOIN (SELECT `id`, ROW_NUMBER() OVER (PARTITION BY `tenant_id`, `party_id` ORDER BY `created_at` ASC, `id` ASC) AS `rn` FROM `core_ledger_entries`) AS `r` ON `r`.`id` = `e`.`id` SET `e`.`seq_no` = `r`.`rn` WHERE `e`.`seq_no` = 0;