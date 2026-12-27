# OBAF System Architecture

```mermaid
flowchart TD
    Client["Web Browser / Offline PWA"] --> Edge["Cloudflare / Caddy X25519MLKEM768 TLS 1.3"]
    Edge --> Proxy["src/proxy.ts (CSP Nonce + Deployment Mode)"]
    Proxy --> Shell["Workspace Shell (Gate 1: Active Modules & Terminology)"]
    Shell --> Layouts["Module Layouts (Gate 3: requireModule)"]
    Layouts --> Actions["Server Actions & Route Handlers (Gate 4: requireActionContext)"]
    Actions --> Hooks["Transactional Hook Bus (InnoDB tx)"]
    Actions --> Crypto["Dual-Provider PQC Engine (Native / Noble)"]
    Actions --> Pdf["Pure-JS @react-pdf/renderer (Noto Sans + Devanagari)"]
    Actions --> DB["MariaDB 10.11+ / MySQL 8.4 LTS (utf8mb4_unicode_ci)"]
    Cron["Hostinger hPanel Cron / Docker Cron"] --> CronApi["/api/cron/* (CRON_SECRET)"]
    Device["Lab PC / Weighbridge Bridge"] --> IntApi["/api/integrations/* (Per-Tenant Device Key)"]
    CronApi --> DB
    IntApi --> DB
```

## Directory Layout
- `src/core/admin/` — Platform Admin tenant provisioning, module matrix, governance actions, and server-only queries
- `src/core/audit/` — SHA3-256 tamper-evident audit chain & signed PQC checkpoints
- `src/core/config/` — 15 module manifests, dependency resolver, **41 industry presets**, `'use cache'` Tenant Blueprint
- `src/core/crypto/` — Dual-provider FIPS 203/204/205 engine, boot self-test, hybrid KEM, hybrid signatures, envelope encryption
- `src/core/custom-fields/` — Strict dynamic Zod schemas for tenant-defined custom fields
- `src/core/hooks/` — Typed transactional hook bus (`invoice.finalized`, `payment.recorded`, `pod.verified`, `booking.confirmed`, `document.dispatched`)
- `src/core/pdf/` — Pure-JS PDF templates (`a4_gst_invoice`, `thermal_80mm`, `a5_bilingual_patti`, `lr_3copy_bilty`)
- `src/core/security/` — Gate 3/4 guards, trusted client-IP helper, per-tenant device key auth, MariaDB/LRU rate limiter, SSRF/DNS-pinning guard, magic-byte upload validator
- `src/core/sequences/` — Row-locked gap-free document numbering
- `src/core/storage/` — Pluggable local disk / S3 / Cloudflare R2 adapter with symlink protection
- `src/core/webhooks/` — DNS-pinned outbound webhook dispatcher signed with `X-OBAF-Sig-PQC`
- `src/modules/` — 6 core modules (`billing`, `inventory`, `booking_units`, `logistics_lr`, `whatsapp_recovery`, `client_portal`) + 9 vertical modules under `src/modules/verticals/`
- `src/db/` — Dual-compatible InnoDB schema (`schema/*.ts`), advisory-locked `auto-migrate.ts` (with embedded SQL bundle), and `auto-bootstrap.ts`
- `scripts/` — `build-sw.ts`, `embed-migrations.ts`, `create-module.ts`, `rotate-keys.ts`, `lab-watcher.ts`, `weighbridge-bridge.ts`, `verify-pqc-tls.sh`, `verify-repo-docs.ts`

## Startup Lifecycle
1. `src/instrumentation.ts` runs at Node.js server startup (skipped during `phase-production-build`).
2. `runCryptoBootSelfTest()` verifies `ML-KEM-768`, `ML-DSA-65`, `SLH-DSA`, `AES-256-GCM`, `SHA3-256`, and `Argon2id` fail-closed.
3. `runAutoMigrations()` acquires a `GET_LOCK` advisory lock, runs pending SQL migrations from disk or embedded `src/db/embedded-migrations.ts`, and clears cached promise on transient error.
4. `runAutoBootstrap()` registers crypto metadata, upserts all **41 industry presets**, and creates the initial `platform_admin` account **only** when zero admins exist and both `SEED_ADMIN_EMAIL` & `SEED_ADMIN_PASSWORD` are provided.

See [docs/adr/](docs/adr/) for key architectural decisions.
