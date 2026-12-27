# Database Schema & Portability Guide

OBAF supports **both MariaDB 10.11+ and MySQL 8.4 LTS** from the exact same Drizzle ORM schema (`src/db/schema/*.ts`) and SQL migrations (`drizzle/migrations/*.sql`).

## Dual-Engine Portability Rules

Every schema change and migration MUST follow these rules (also summarized in [ADR-003](adr/003-mariadb-mysql-shared-hosting-portability.md)):

1. **Charset & Collation:** `utf8mb4` and `utf8mb4_unicode_ci` only — never MySQL-8-only `utf8mb4_0900_ai_ci`.
2. **No SQL defaults on `TEXT` or `JSON`:** Apply defaults in Drizzle/application code (SQL defaults break strict MariaDB/MySQL compatibility).
3. **No functional/JSON expression indexes:** Keep indexes on standard typed columns with explicit names.
4. **Fixed-precision decimals:**
   - Money columns: `DECIMAL(12,2)` (max `9,999,999,999.99`)
   - Weights, quantities, and meter readings: `DECIMAL(12,4)`
   - Percentages/rates where bounded: `DECIMAL(7,2)` or `DECIMAL(12,4)`
   - Always validate upper bounds in application schemas to prevent silent clamping or overflow errors.
5. **No EAV anti-pattern:** Keep transactional ledgers, invoices, batches, and bookings in strict relational tables (`mod_<module>_*`). Reserve `JSON` for declarative config, terminology, policy flags, and custom field values.
6. **Atomic concurrency:** Number series assignment (`tenant_number_series`), stock deduction (`mod_inventory_batches`), unit holds (`mod_units_items`), and ledger balances run inside `db.transaction(...)` with InnoDB `SELECT ... FOR UPDATE`.
7. **Timestamps in UTC:** Run database servers with `--default-time-zone=+00:00`. Convert to IST/tenant timezone only for display or business-day boundary rules (such as daily reminders).
8. **Connection pooling:** Default `DB_POOL_MAX=5` for shared hosting; raise to `15–25` on VPS deployments.

## Migrations & Embedded Startup Bundle

OBAF keeps migrations in two synchronized locations:
- Source SQL files: `drizzle/migrations/*.sql` (generated via `pnpm db:generate`)
- Runtime TypeScript bundle: `src/db/embedded-migrations.ts` (generated via `pnpm db:embed`, which runs automatically inside `pnpm build`)

Embedding SQL migrations ensures **Hostinger Web Hosting** and **standalone Docker** deployments never fail because `.sql` files were omitted from the deploy artifact.

When the server starts (`AUTO_MIGRATE=true`, default), `runAutoMigrations()`:
1. Acquires a MySQL/MariaDB advisory lock (`GET_LOCK`).
2. Checks applied hashes in `__drizzle_migrations`.
3. Applies pending migrations inside the bundle (or falls back to reading `drizzle/migrations/`).
4. Releases the lock safely.

To generate and commit a new migration:
```bash
pnpm db:generate   # creates SQL file under drizzle/migrations/
pnpm db:embed      # regenerates src/db/embedded-migrations.ts
pnpm db:migrate    # applies locally
```

CI verifies `git diff --exit-code src/db/embedded-migrations.ts` after `pnpm build` to prevent migration drift.

## Schema Inventory (65 Application Tables + 1 Drizzle Metadata Table = 66 Total)

Verified directly against `drizzle/migrations/0000_brainy_paladin.sql` (51 tables) and `drizzle/migrations/0001_watery_dreaming_celestial.sql` (14 tables).

### Authentication & Better Auth (8)
- `account`, `invitation`, `member`, `organization`, `session`, `twoFactor`, `user`, `verification`

### Core Platform, Tenancy & Security (21)
- `core_attachments`, `core_audit_checkpoints`, `core_audit_logs`, `core_catalog_items`, `core_document_signatures`, `core_idempotency_keys`, `core_ledger_entries`, `core_parties`, `core_platform_state`, `core_rate_limits`, `core_webhook_deliveries`, `core_webhooks`
- `industry_presets`
- `tenant_crypto_keys`, `tenant_custom_fields`, `tenant_domains`, `tenant_modules`, `tenant_number_series`, `tenant_profiles`, `tenant_quotas`, `tenants`

### Billing (`billing` — 4)
- `mod_billing_invoice_lines`, `mod_billing_invoices`, `mod_billing_mandi_settlements`, `mod_billing_payments`

### Inventory (`inventory` — 5)
- `mod_inventory_batches`, `mod_inventory_godowns`, `mod_inventory_hamali_logs`, `mod_inventory_movements`, `mod_inventory_racks`

### Spaces & Booking Units (`booking_units` — 4)
- `mod_units_bookings`, `mod_units_groups`, `mod_units_items`, `mod_units_meter_readings`

### Logistics (`logistics_lr` — 6)
- `mod_logistics_lrs`, `mod_logistics_manifest_items`, `mod_logistics_manifests`, `mod_logistics_pods`, `mod_logistics_trip_expenses`, `mod_logistics_vehicles`

### Recovery & Client Portal (`whatsapp_recovery`, `client_portal` — 3)
- `mod_recovery_outbox`, `mod_recovery_templates`, `mod_portal_access_links`

### Deep Verticals (14)
- `mod_broker_loads`, `mod_fleet_trips` (`vertical_dalali`)
- `mod_gate_entries` (`warehouse_gate`)
- `mod_rmc_chalans` (`rmc_supply`)
- `mod_ipd_admissions`, `mod_lab_referrals` (`clinic_ipd`)
- `mod_event_booking_items`, `mod_event_bookings` (`events_catering`)
- `mod_jar_accounts`, `mod_jar_txns` (`route_deposits`)
- `mod_solar_projects` (`solar_pipeline`)
- `mod_mill_runs` (`agro_mill`)
- `mod_jewel_karigar_txns`, `mod_jewel_schemes` (`jewellery_ledger`)

### Internal Metadata (1)
- `__drizzle_migrations` (created by Drizzle / `runAutoMigrations()`)

## Backup & Restore

### Backup (Docker or Managed MySQL/MariaDB)
```bash
# Docker VPS
docker exec obaf-mysql mysqldump --single-transaction --routines --triggers \
  -u root -p"$MYSQL_ROOT_PASSWORD" obaf_db | gzip > obaf-backup-$(date +%F).sql.gz

# Hostinger / Managed DB (via SSH)
mysqldump --single-transaction -h "$MYSQL_HOST" -P "${MYSQL_PORT:-3306}" \
  -u "$MYSQL_USER" -p"$MYSQL_PASSWORD" "$MYSQL_DATABASE" | gzip > obaf-backup-$(date +%F).sql.gz
```

Always back up your persistent uploads directory (`UPLOAD_DIR`, default `./storage/uploads`) **and** store `OBAF_MASTER_KEY_HEX` and `BETTER_AUTH_SECRET` separately in a secure secret manager (losing `OBAF_MASTER_KEY_HEX` prevents unwrapping tenant crypto keys!).

### Restore
```bash
# Restore into an empty UTF-8 database
gunzip -c obaf-backup-YYYY-MM-DD.sql.gz | mysql -h "$MYSQL_HOST" -P "${MYSQL_PORT:-3306}" \
  -u "$MYSQL_USER" -p"$MYSQL_PASSWORD" "$MYSQL_DATABASE"
```

After restoring, test `/api/health` and verify an invoice PQC seal via `/verify/<doc-id>`.
