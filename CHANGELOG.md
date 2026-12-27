# Changelog

All notable changes to **Open Business Application Framework (OBAF)** will be documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- **41 Industry Presets** covering logistics, warehousing, real estate, study libraries/PGs, healthcare, hospitality, events, water-jar routes, solar EPC, agro-processing, mandi patti, jewellery, retail, manufacturing, and professional services, with a searchable category browser on `/platform-admin`.
- **9 Deep Vertical Modules** (14 new strict MariaDB 10.11 / MySQL 8.4 tables in migration `0001_watery_dreaming_celestial.sql`):
  - `vertical_dalali` (`/broker`) — Freight broker market-truck slips & line-haul fleet P&L
  - `warehouse_gate` (`/gate`) — Gate-in/out register, dock turnaround minutes & detention
  - `rmc_supply` (`/rmc`) — RMC concrete/material chalans & site confirmation
  - `clinic_ipd` (`/ipd`) — Nursing home IPD/TPA cashless desk, lab referrals & WhatsApp share
  - `events_catering` (`/events`) — Multi-item tent/catering bookings, damage summation & settlement
  - `route_deposits` (`/jars`) — 20L water jar route accounts, live balances & movement history
  - `solar_pipeline` (`/solar`) — Solar EPC pipeline, MSEDCL net-metering & AMC dates
  - `agro_mill` (`/mill`) — Grain/cotton yield runs, process loss & weighbridge bridge
  - `jewellery_ledger` (`/jewellery`) — Karigar fine-weight ledger & monthly gold schemes
- **Scoped Per-Tenant Device Bridge APIs & PC Watchers:** `/api/integrations/lab-watcher`, `/api/integrations/weighbridge`, `scripts/lab-watcher.ts`, `scripts/weighbridge-bridge.ts`, and in-app device key rotation.
- **Automatic Startup Migrations & Bootstrap:** Advisory-locked `runAutoMigrations()` with embedded SQL bundle (`src/db/embedded-migrations.ts`) and production-safe `auto-bootstrap.ts` (`AUTO_MIGRATE`, `AUTO_BOOTSTRAP`, `SEED_ADMIN_*`).
- **Open-Source Governance & Documentation:** `CODE_OF_CONDUCT.md`, `SUPPORT.md`, `ROADMAP.md`, `AUTHORS.md`, `CHANGELOG.md`, `docs/API.md`, `docs/DATABASE.md`, `docs/TROUBLESHOOTING.md`, `docs/FAQ.md`, `public/llms.txt`, GitHub issue/PR templates, Dependabot config, and `pnpm check:docs`.
- **PWA & UX Upgrades:** 512×512 maskable icon (`/icon-512`), offline fallback (`/offline`), precached SW manifest, loading skeleton (`src/app/loading.tsx`), QR code 2FA setup, formula-safe CSV export, policy-driven UI gating, and focus restoration.

### Changed
- **License:** Switched repository license from `Apache-2.0` to **`AGPL-3.0-only`** across `LICENSE`, `package.json`, `README.md`, `CONTRIBUTING.md`, and app metadata.
- **Database Environment Config:** Standardized on separate `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE`, and `MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL` env vars (`DATABASE_URL` retained as legacy fallback).
- **Hostinger Build Compatibility:** Renamed `build:sw` → `sw:build` and set Turbopack `forceWorkerThreads` default (with `TURBOPACK_RUNTIME_STRATEGY=childProcesses` opt-out).

### Security
- Extracted internal helpers (`reserveUnitAtomically`, `dispatchReminderRecord`, `listTenantGovernanceData`) out of `"use server"` modules so they cannot be called directly as unauthenticated Server Actions.
- Replaced shared `CRON_SECRET` on edge-PC ingest endpoints with SHA3-256-hashed per-tenant module-scoped device keys.
- Required `verifiedAt IS NOT NULL` on custom domain resolution (`resolveTenantIdByDomain`).
- Enforced live tenant status and live membership checks on attachment downloads even when `?token=` is supplied.
- Fixed outbound webhook DNS-pinned `lookup` compatibility with Node Happy Eyeballs (`opts.all`) and isolated per-hook decryption errors.
- Gated forwarded IP headers strictly on `TRUST_PROXY_HEADERS` via shared `getTrustedClientIp()`.
- Added symlink `realpath` checks on local storage targets, `DECIMAL(12,2)` / `DECIMAL(7,2)` overflow guards, BigInt math across verticals, and formula-injection neutralization in CSV exports.
- Fixed `Dockerfile` build-stage placeholders (using low-entropy dynamic generation to avoid secret-scanner false positives) and added `security-events: write` to `.github/workflows/release.yml`.
- Pinned `aquasecurity/trivy-action` by commit SHA (`v0.36.0`) and configured `GIT_DEFAULT_HASH: sha256` on `actions/checkout@v7`.

## [1.0.0] — Initial Platform Foundation
- Next.js 16.5 App Router + Drizzle ORM + MariaDB 10.11+ / MySQL 8.4 LTS + Better Auth + Node.js 24 LTS.
- Dual-provider NIST FIPS 203/204/205 post-quantum cryptography (`openssl-3.5-native` + `noble-pqc-audited`), per-tenant Hybrid X25519 + ML-KEM-768 DEK wrapping, Hybrid Ed25519 + ML-DSA-65 QR verification seals, SLH-DSA root anchors, and tamper-evident SHA3-256 audit chain.
- 6 core toggleable modules: `billing`, `inventory`, `booking_units`, `logistics_lr`, `whatsapp_recovery`, `client_portal`.
- Pure-JS `@react-pdf/renderer` (English + Devanagari fonts) and browser `@media print` views.
