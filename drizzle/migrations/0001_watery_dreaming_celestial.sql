CREATE TABLE `mod_broker_loads` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`slip_number` varchar(48) NOT NULL,
	`truck_number` varchar(32) NOT NULL,
	`owner_party_id` varchar(36),
	`origin_city` varchar(100) NOT NULL,
	`destination_city` varchar(100) NOT NULL,
	`gross_freight` decimal(12,2) NOT NULL,
	`advance_paid` decimal(12,2) NOT NULL DEFAULT '0.00',
	`diesel_deduction` decimal(12,2) NOT NULL DEFAULT '0.00',
	`dalali_pct` decimal(6,2) NOT NULL DEFAULT '2.00',
	`dalali_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
	`balance_payable` decimal(12,2) NOT NULL,
	`status` varchar(24) NOT NULL DEFAULT 'OPEN',
	`created_by` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_broker_loads_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_broker_loads_slip` UNIQUE(`tenant_id`,`slip_number`)
);
--> statement-breakpoint
CREATE TABLE `mod_event_booking_items` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`booking_id` varchar(36) NOT NULL,
	`item_name` varchar(160) NOT NULL,
	`qty_issued` int NOT NULL DEFAULT 0,
	`qty_returned` int NOT NULL DEFAULT 0,
	`qty_damaged` int NOT NULL DEFAULT 0,
	`damage_rate` decimal(12,2) NOT NULL DEFAULT '0.00',
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_event_booking_items_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `mod_event_bookings` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`booking_number` varchar(48) NOT NULL,
	`event_name` varchar(180) NOT NULL,
	`client_name` varchar(160) NOT NULL,
	`client_phone` varchar(32),
	`venue` varchar(180) NOT NULL,
	`event_date` varchar(16) NOT NULL,
	`return_date` varchar(16) NOT NULL,
	`quoted_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
	`damage_charge` decimal(12,2) NOT NULL DEFAULT '0.00',
	`status` varchar(24) NOT NULL DEFAULT 'BOOKED',
	`created_by` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_event_bookings_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_event_bkg_num` UNIQUE(`tenant_id`,`booking_number`)
);
--> statement-breakpoint
CREATE TABLE `mod_fleet_trips` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`trip_number` varchar(48) NOT NULL,
	`vehicle_number` varchar(32) NOT NULL,
	`route_label` varchar(120) NOT NULL,
	`vendor_party_id` varchar(36),
	`revenue_amount` decimal(12,2) NOT NULL,
	`vendor_hire_cost` decimal(12,2) NOT NULL DEFAULT '0.00',
	`fuel_cost` decimal(12,2) NOT NULL DEFAULT '0.00',
	`toll_cost` decimal(12,2) NOT NULL DEFAULT '0.00',
	`other_cost` decimal(12,2) NOT NULL DEFAULT '0.00',
	`net_profit` decimal(12,2) NOT NULL,
	`reconciled` boolean NOT NULL DEFAULT false,
	`created_by` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_fleet_trips_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_fleet_trips_num` UNIQUE(`tenant_id`,`trip_number`)
);
--> statement-breakpoint
CREATE TABLE `mod_gate_entries` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`pass_number` varchar(48) NOT NULL,
	`vehicle_number` varchar(32) NOT NULL,
	`transporter_name` varchar(140) NOT NULL,
	`driver_phone` varchar(32),
	`purpose` varchar(24) NOT NULL DEFAULT 'INWARD',
	`dock_number` varchar(24),
	`free_hours` int NOT NULL DEFAULT 4,
	`detention_rate_per_hr` decimal(12,2) NOT NULL DEFAULT '250.00',
	`gate_in_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`gate_out_at` datetime(3),
	`tat_minutes` int,
	`detention_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
	`status` varchar(24) NOT NULL DEFAULT 'INSIDE',
	`notes` varchar(300),
	`created_by` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_gate_entries_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_gate_entries_pass` UNIQUE(`tenant_id`,`pass_number`)
);
--> statement-breakpoint
CREATE TABLE `mod_ipd_admissions` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`admission_number` varchar(48) NOT NULL,
	`patient_name` varchar(160) NOT NULL,
	`patient_phone` varchar(32),
	`ward_bed` varchar(48) NOT NULL,
	`doctor_name` varchar(140) NOT NULL,
	`diagnosis_or_ot` varchar(240),
	`tpa_insurer` varchar(140),
	`tpa_status` varchar(24) NOT NULL DEFAULT 'NONE',
	`estimated_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
	`approved_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
	`status` varchar(24) NOT NULL DEFAULT 'ADMITTED',
	`admitted_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`discharged_at` datetime(3),
	`created_by` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_ipd_admissions_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_ipd_adm_num` UNIQUE(`tenant_id`,`admission_number`)
);
--> statement-breakpoint
CREATE TABLE `mod_jar_accounts` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`customer_name` varchar(160) NOT NULL,
	`phone` varchar(32),
	`route_name` varchar(80) NOT NULL,
	`rate_per_jar` decimal(12,2) NOT NULL DEFAULT '30.00',
	`deposit_held` decimal(12,2) NOT NULL DEFAULT '0.00',
	`jars_balance` int NOT NULL DEFAULT 0,
	`total_billed` decimal(12,2) NOT NULL DEFAULT '0.00',
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_jar_accounts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `mod_jar_txns` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`account_id` varchar(36) NOT NULL,
	`jars_delivered` int NOT NULL DEFAULT 0,
	`empties_returned` int NOT NULL DEFAULT 0,
	`charge_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
	`balance_after` int NOT NULL,
	`notes` varchar(240),
	`created_by` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_jar_txns_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `mod_jewel_karigar_txns` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`karigar_name` varchar(140) NOT NULL,
	`metal` varchar(24) NOT NULL DEFAULT 'GOLD_22K',
	`txn_type` varchar(24) NOT NULL,
	`gross_weight_g` decimal(12,4) NOT NULL,
	`purity_pct` decimal(6,3) NOT NULL,
	`fine_weight_g` decimal(12,4) NOT NULL,
	`making_charge` decimal(12,2) NOT NULL DEFAULT '0.00',
	`notes` varchar(240),
	`created_by` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_jewel_karigar_txns_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `mod_jewel_schemes` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`passbook_no` varchar(48) NOT NULL,
	`customer_name` varchar(160) NOT NULL,
	`customer_phone` varchar(32),
	`monthly_amount` decimal(12,2) NOT NULL,
	`tenure_months` int NOT NULL DEFAULT 11,
	`paid_months` int NOT NULL DEFAULT 0,
	`total_collected` decimal(12,2) NOT NULL DEFAULT '0.00',
	`status` varchar(24) NOT NULL DEFAULT 'ACTIVE',
	`created_by` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_jewel_schemes_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_jewel_scheme_pb` UNIQUE(`tenant_id`,`passbook_no`)
);
--> statement-breakpoint
CREATE TABLE `mod_lab_referrals` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`sample_code` varchar(64) NOT NULL,
	`patient_name` varchar(160) NOT NULL,
	`patient_phone` varchar(32),
	`test_panel` varchar(180) NOT NULL,
	`referring_doctor` varchar(140) NOT NULL,
	`bill_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
	`referral_pct` decimal(6,2) NOT NULL DEFAULT '0.00',
	`referral_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
	`report_file_name` varchar(240),
	`report_ingest_source` varchar(32) NOT NULL DEFAULT 'MANUAL',
	`status` varchar(24) NOT NULL DEFAULT 'PENDING',
	`created_by` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_lab_referrals_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_lab_ref_sample` UNIQUE(`tenant_id`,`sample_code`)
);
--> statement-breakpoint
CREATE TABLE `mod_mill_runs` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`run_number` varchar(48) NOT NULL,
	`commodity` varchar(120) NOT NULL,
	`weighbridge_ticket` varchar(64),
	`source` varchar(24) NOT NULL DEFAULT 'MANUAL',
	`input_weight_kg` decimal(12,4) NOT NULL,
	`output_weight_kg` decimal(12,4) NOT NULL,
	`byproduct_weight_kg` decimal(12,4) NOT NULL DEFAULT '0.0000',
	`loss_weight_kg` decimal(12,4) NOT NULL DEFAULT '0.0000',
	`yield_pct` decimal(7,2) NOT NULL,
	`notes` varchar(240),
	`created_by` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_mill_runs_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_mill_runs_num` UNIQUE(`tenant_id`,`run_number`)
);
--> statement-breakpoint
CREATE TABLE `mod_rmc_chalans` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`chalan_number` varchar(48) NOT NULL,
	`party_id` varchar(36),
	`site_name` varchar(160) NOT NULL,
	`mix_grade` varchar(48) NOT NULL,
	`mixer_vehicle` varchar(32) NOT NULL,
	`qty_cum` decimal(12,4) NOT NULL,
	`rate_per_cum` decimal(12,2) NOT NULL,
	`total_amount` decimal(12,2) NOT NULL,
	`slump_mm` varchar(24),
	`status` varchar(24) NOT NULL DEFAULT 'DISPATCHED',
	`received_by` varchar(120),
	`received_at` datetime(3),
	`created_by` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_rmc_chalans_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_rmc_chalans_num` UNIQUE(`tenant_id`,`chalan_number`)
);
--> statement-breakpoint
CREATE TABLE `mod_solar_projects` (
	`id` varchar(36) NOT NULL,
	`tenant_id` varchar(36) NOT NULL,
	`project_code` varchar(48) NOT NULL,
	`owner_name` varchar(160) NOT NULL,
	`owner_phone` varchar(32),
	`city` varchar(100) NOT NULL DEFAULT 'Nagpur',
	`capacity_kw` decimal(12,4) NOT NULL,
	`discom_consumer_no` varchar(64) NOT NULL,
	`net_meter_ref` varchar(64),
	`project_value` decimal(12,2) NOT NULL DEFAULT '0.00',
	`subsidy_amount` decimal(12,2) NOT NULL DEFAULT '0.00',
	`stage` varchar(32) NOT NULL DEFAULT 'LEAD',
	`next_cleaning_due` varchar(16),
	`created_by` varchar(64),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mod_solar_projects_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_solar_proj_code` UNIQUE(`tenant_id`,`project_code`)
);
--> statement-breakpoint
ALTER TABLE `mod_broker_loads` ADD CONSTRAINT `mod_broker_loads_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_broker_loads` ADD CONSTRAINT `mod_broker_loads_owner_party_id_core_parties_id_fk` FOREIGN KEY (`owner_party_id`) REFERENCES `core_parties`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_event_booking_items` ADD CONSTRAINT `mod_event_booking_items_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_event_booking_items` ADD CONSTRAINT `fk_evt_item_bkg` FOREIGN KEY (`booking_id`) REFERENCES `mod_event_bookings`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_event_bookings` ADD CONSTRAINT `mod_event_bookings_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_fleet_trips` ADD CONSTRAINT `mod_fleet_trips_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_fleet_trips` ADD CONSTRAINT `mod_fleet_trips_vendor_party_id_core_parties_id_fk` FOREIGN KEY (`vendor_party_id`) REFERENCES `core_parties`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_gate_entries` ADD CONSTRAINT `mod_gate_entries_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_ipd_admissions` ADD CONSTRAINT `mod_ipd_admissions_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_jar_accounts` ADD CONSTRAINT `mod_jar_accounts_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_jar_txns` ADD CONSTRAINT `mod_jar_txns_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_jar_txns` ADD CONSTRAINT `fk_jar_txn_acc` FOREIGN KEY (`account_id`) REFERENCES `mod_jar_accounts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_jewel_karigar_txns` ADD CONSTRAINT `mod_jewel_karigar_txns_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_jewel_schemes` ADD CONSTRAINT `mod_jewel_schemes_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_lab_referrals` ADD CONSTRAINT `mod_lab_referrals_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_mill_runs` ADD CONSTRAINT `mod_mill_runs_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_rmc_chalans` ADD CONSTRAINT `mod_rmc_chalans_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_rmc_chalans` ADD CONSTRAINT `mod_rmc_chalans_party_id_core_parties_id_fk` FOREIGN KEY (`party_id`) REFERENCES `core_parties`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mod_solar_projects` ADD CONSTRAINT `mod_solar_projects_tenant_id_tenants_id_fk` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_broker_loads_tenant_status` ON `mod_broker_loads` (`tenant_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_evt_items_tenant_bkg` ON `mod_event_booking_items` (`tenant_id`,`booking_id`);--> statement-breakpoint
CREATE INDEX `idx_event_bkg_tenant_date` ON `mod_event_bookings` (`tenant_id`,`event_date`);--> statement-breakpoint
CREATE INDEX `idx_fleet_trips_tenant` ON `mod_fleet_trips` (`tenant_id`,`reconciled`);--> statement-breakpoint
CREATE INDEX `idx_gate_entries_tenant_status` ON `mod_gate_entries` (`tenant_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_ipd_adm_tenant_status` ON `mod_ipd_admissions` (`tenant_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_jar_acc_tenant_route` ON `mod_jar_accounts` (`tenant_id`,`route_name`);--> statement-breakpoint
CREATE INDEX `idx_jar_txn_tenant_acc` ON `mod_jar_txns` (`tenant_id`,`account_id`);--> statement-breakpoint
CREATE INDEX `idx_jewel_karigar_tenant` ON `mod_jewel_karigar_txns` (`tenant_id`,`karigar_name`,`metal`);--> statement-breakpoint
CREATE INDEX `idx_jewel_scheme_tenant` ON `mod_jewel_schemes` (`tenant_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_lab_ref_tenant_doc` ON `mod_lab_referrals` (`tenant_id`,`referring_doctor`);--> statement-breakpoint
CREATE INDEX `idx_mill_runs_tenant` ON `mod_mill_runs` (`tenant_id`,`commodity`);--> statement-breakpoint
CREATE INDEX `idx_rmc_chalans_tenant_site` ON `mod_rmc_chalans` (`tenant_id`,`site_name`);--> statement-breakpoint
CREATE INDEX `idx_solar_proj_tenant_stage` ON `mod_solar_projects` (`tenant_id`,`stage`);