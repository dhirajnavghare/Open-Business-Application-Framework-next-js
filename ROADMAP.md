# Roadmap

This roadmap tracks shipped capabilities separately from planned future work. Dates and priorities may shift based on community feedback.

## Shipped (Current Codebase)
- Core platform: 4-gate tenant/module isolation, dual-provider NIST FIPS 203/204/205 PQC engine, SHA3-256 audit chain, signed blueprint exports, custom fields, custom domains, quotas, signed webhooks, attachments, 2FA self-service (`/account`).
- Deployment: Hostinger Shared/Cloud Web Hosting (`next start`, `DB_POOL_MAX=5`, embedded auto-migrations), Hostinger VPS Docker Compose (`standalone` + MySQL 8.4 + Caddy `X25519MLKEM768`), and dedicated `single_tenant` lock mode.
- **15 toggleable modules** (`66` relational MariaDB/MySQL tables) and **41 industry presets** spanning 16 business categories (all `EXECUTE NOW` apps and `EXISTING OBAF` presets from the 46-App Master List, excluding the 7 future 2027–2030 apps listed below).
- Companion scripts: `scripts/lab-watcher.ts`, `scripts/weighbridge-bridge.ts`, `scripts/create-module.ts`, `scripts/rotate-keys.ts`, `scripts/verify-pqc-tls.sh`.

## Planned — Future Verticals (2027–2030)
These 7 items from the 46-App Master List are **not yet implemented**:
1. `#08` Container Detention & CHA Export Tracker (`container_cha_tracker`)
2. `#09` Export, Container & Cold-Chain Yard Manager (`cold_chain_yard_yms`)
3. `#15` EV Sub-Metering & Smart Township Facility OS (`smart_township_ev`)
4. `#35` Post-Subsidy Solar O&M, Cleaning & Fault-Alert Platform (`solar_om_amc`)
5. `#38` MSME Vendor Quality & Traceability QMS (`msme_qms_traceability`)
6. `#39` Foundry, Casting & Auto-Ancillary Die/Melt OS (`foundry_die_melt`)
7. `#46` Contract Workforce, Gatepass & Compliance OS (`workforce_gatepass_os`)

## Planned — Platform Enhancements
- Dedicated `tenant_api_tokens` table supporting multiple named, revocable tokens per module/device with expiry and last-used timestamps.
- Automated Playwright E2E job in GitHub Actions against containerized MySQL 8.4 / MariaDB 10.11.
- Full keyboard focus trap inside mobile drawer and `ConfirmDialog`, plus heading-level audit refinements.
- Configurable multi-currency & tax engine presets beyond INR/GST (for broader global adoption).
- Optional OpenAPI / JSON Schema export for machine integration endpoints.
- Formal `openingBalance` and `creditLimit` policy enforcement in `billing` (after community/business-rule alignment).

## Explicitly Out of Scope
- Enterprise logistics control towers (SAP TM / Shipsy / Locus territory)
- Generic GPS hardware / SIM resale platforms
- Unprofitable free single-truck khata apps
