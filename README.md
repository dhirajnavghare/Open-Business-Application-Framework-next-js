# Open Business Application Framework (OBAF)

**AGPL-3.0 quantum-safe, capability-driven modular business application platform (`@obaf/*`)** built with **Next.js 16.5**, **Drizzle ORM**, **MariaDB 10.11+ / MySQL 8.4 LTS**, **Better Auth**, and **Node.js 24 LTS**.

[![License: AGPL-3.0-only](https://img.shields.io/badge/License-AGPL--3.0--only-0f766e.svg)](LICENSE)
[![Node.js >=24](https://img.shields.io/badge/Node.js-%3E%3D24_LTS-339933.svg)](https://nodejs.org/)
[![Database](https://img.shields.io/badge/DB-MariaDB_10.11%2B_%7C_MySQL_8.4-1d4ed8.svg)](docs/DATABASE.md)
[![PQC](https://img.shields.io/badge/PQC-FIPS_203_%7C_204_%7C_205-0f766e.svg)](CRYPTOGRAPHY.md)

One codebase powers focused single-module apps (such as GST Billing Only) and multi-module vertical suites (C&F Godown Portal, PTL Parcel Manifests, Abhyasika & PG Operations, NMRDA Plot Layout Portal, Freight Broker Dalali, Diagnostics Lab, Solar EPC, Agro Mill Yield, Jewellery Karigar Ledger, and Mandi Patti) with **zero forks**, **zero Redis**, and **zero Chromium runtime**.

---

## Key Differentiators
- **15 Toggleable Modules & 41 Industry Presets:** Configure every tenant dynamically via database-backed blueprints — disabling a module hides its UI and blocks its routes/actions without deleting tenant data.
- **Triple Deployment Compatibility (Exact Same Codebase):**
  - Hostinger Shared/Cloud Web Hosting (`next start`, `DB_POOL_MAX=5`, embedded startup migrations)
  - Docker KVM VPS (`NEXT_OUTPUT_MODE=standalone` + MySQL 8.4 + Caddy `X25519MLKEM768`)
  - Dedicated Single-Tenant Install (`DEPLOYMENT_MODE=single_tenant` + `LOCKED_TENANT_ID`)
- **Dual-Provider Post-Quantum Cryptography (NIST FIPS 203/204/205):** Automatically uses native Node.js/OpenSSL 3.5+ PQC when present, or falls back transparently to audited `@noble/post-quantum` with byte-identical cross-verifiable envelopes.
- **Pure-JS PDFs + Devanagari Print Views:** `@react-pdf/renderer` (bundled Noto Sans + Devanagari) plus OS-native `@media print` HTML views for A4 GST, 80mm thermal, A5 bilingual Patti, and 3-copy LR/Bilty.
- **Offline-Ready PWA:** Serwist service worker with precached offline fallback, IndexedDB trip-expense queue, and idempotency keys.
- **Strict MariaDB 10.11+ & MySQL 8.4 Dual Compatibility:** `utf8mb4_unicode_ci`, zero SQL defaults on `TEXT`/`JSON`, `DECIMAL(12,2)` money, `DECIMAL(12,4)` weights/quantities, and InnoDB `SELECT ... FOR UPDATE` locking.

## Modules Overview (15 Toggleable Modules)

| Category | Module Key | Route | Highlights |
|---|---|---|---|
| Finance | `billing` | `/billing` | GST/Non-GST invoicing, Mandi Patti, payments, PDFs, PQC QR seals |
| Finance | `jewellery_ledger` | `/jewellery` | Karigar fine-weight ledger & monthly gold savings schemes |
| Operations | `inventory` | `/inventory` | Godowns, batch/expiry FEFO, GRN, hamali logs, safe CSV import |
| Operations | `booking_units` | `/units` | Study seats, PG beds, SVG plot map, holds, sub-meter splits |
| Operations | `warehouse_gate` | `/gate` | Gate-in/out register, dock turnaround minutes & detention proof |
| Operations | `rmc_supply` | `/rmc` | RMC concrete/material chalans & site delivery confirmation |
| Operations | `clinic_ipd` | `/ipd` | IPD/OT/TPA cashless desk, lab referrals & WhatsApp share |
| Operations | `events_catering` | `/events` | Multi-item tent/catering bookings, overlap alerts & damage calc |
| Operations | `route_deposits` | `/jars` | 20L water jar routes, live empty-jar balances & deposits |
| Operations | `solar_pipeline` | `/solar` | Solar EPC pipeline, MSEDCL net-metering & AMC cleaning dates |
| Operations | `agro_mill` | `/mill` | Grain/cotton input-to-output yield %, loss kg & weighbridge bridge |
| Logistics | `logistics_lr` | `/logistics` | 3-copy LR/Bilty, PTL manifests, To-Pay reconciliation, offline expenses |
| Logistics | `vertical_dalali` | `/broker` | Market-truck hire slips, dalali commission & fleet trip P&L |
| Engagement | `whatsapp_recovery` | `/recovery` | Aging buckets, EN/MR/HI reminders, UPI links, cron outbox |
| External | `client_portal` | `/portal` | White-labeled external client portal scoped to linked party |

## Prerequisites
- **Node.js 24 LTS** (tested with `>= 24.0.0`)
- **pnpm 12.16+** (`packageManager` pinned in `package.json`)
- **MariaDB 10.11+** or **MySQL 8.4 LTS** (local, Docker, or managed host)

## Quick Start (Local Development)

```bash
git clone https://github.com/dhirajnavghare/Open-Business-Application-Framework-next-js.git
cd Open-Business-Application-Framework-next-js
cp .env.example .env

# Generate strong local secrets and paste them into .env:
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# Optional: start local MySQL 8.4 via Docker Compose
docker compose up -d mysql

pnpm install
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Open `http://localhost:3000`. Note: OBAF also runs advisory-locked migrations and preset/admin bootstrap automatically on server startup (`AUTO_MIGRATE=true`, `AUTO_BOOTSTRAP=true`).

### Demo Tenants (created by `pnpm db:seed` — development only)
| Tenant Slug | Preset | Owner Email | Password |
|---|---|---|---|
| `acme-billing` | `billing_only` | `owner@acme-billing.local` | `DemoUser!2026` |
| `vidarbha-cnf` | `cnf_godown_portal` | `owner@vidarbha-cnf.local` | `DemoUser!2026` |
| `nagpur-ptl` | `ptl_parcel_manifest` | `owner@nagpur-ptl.local` | `DemoUser!2026` |
| `dharampeth-spaces` | `abhyasika_pg_ops` | `owner@dharampeth-spaces.local` | `DemoUser!2026` |
| Platform Admin | Control Plane | `admin@obaf.local` | `ChangeMe!OBAF2026` |

## Testing & Verification

```bash
pnpm typecheck          # Next.js route types + TypeScript strict check
pnpm lint               # ESLint (0 errors, 0 warnings)
pnpm test:unit          # Unit tests (crypto interop, math, CSV, PDF, regressions)
pnpm test:integration   # InnoDB concurrency, isolation & portability tests
pnpm build              # Standard build (sw:build + db:embed + next build)
pnpm build:standalone   # Standalone Docker build
pnpm test:e2e           # Playwright E2E (desktop + tablet + mobile viewports)
pnpm check:docs         # Verify links, license consistency, and governance files
```

## Documentation Index
- **Architecture & Crypto:** [ARCHITECTURE.md](ARCHITECTURE.md) · [CRYPTOGRAPHY.md](CRYPTOGRAPHY.md) · [ADRs](docs/adr/)
- **Developers:** [API Reference](docs/API.md) · [Database & Schema](docs/DATABASE.md) · [AI Assistant Context](public/llms.txt)
- **Deployment:** [Hostinger Web Hosting](DEPLOY_HOSTINGER_WEB.md) · [VPS Docker Compose](DEPLOY_VPS.md)
- **Help:** [Troubleshooting](docs/TROUBLESHOOTING.md) · [FAQ](docs/FAQ.md) · [Support](SUPPORT.md)
- **Community & Governance:** [CONTRIBUTING.md](CONTRIBUTING.md) · [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) · [SECURITY.md](SECURITY.md) · [CHANGELOG.md](CHANGELOG.md) · [ROADMAP.md](ROADMAP.md) · [AUTHORS.md](AUTHORS.md)

## CLI & Companion Scripts
- `pnpm create:module <key>` — Scaffold a new module under `src/modules/<key>/`
- `pnpm crypto:rotate-keys [slug]` — Zero-downtime Hybrid X25519 + ML-KEM-768 DEK rotation
- `pnpm tsx scripts/lab-watcher.ts` — Local folder watcher for Diagnostics Lab PDF reports (`/api/integrations/lab-watcher`)
- `pnpm tsx scripts/weighbridge-bridge.ts` — Local ticket watcher for Agro Mill weighbridges (`/api/integrations/weighbridge`)
- `./scripts/verify-pqc-tls.sh <host>` — Verify TLS 1.3 `X25519MLKEM768` edge negotiation

## License
Licensed under the **[GNU Affero General Public License v3.0 (AGPL-3.0-only)](LICENSE)**. If you modify OBAF and provide it as a networked service, you must make the modified source code available under AGPL-3.0. For optional private/commercial licensing inquiries, see [SUPPORT.md](SUPPORT.md).

> **Status note:** OBAF is actively developed in the open. Contributions, bug reports, and real-world deployment feedback are warmly welcome!
