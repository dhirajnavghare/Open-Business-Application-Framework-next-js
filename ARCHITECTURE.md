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
    CronApi --> DB
```

## Directory Layout
- `src/core/crypto/` — Dual-provider FIPS 203/204/205 engine, boot self-test, hybrid KEM, hybrid signatures, envelope encryption
- `src/core/audit/` — SHA3-256 tamper-evident audit chain & signed checkpoints
- `src/core/config/` — Module manifests, dependency resolver, 12 industry presets, `'use cache'` Tenant Blueprint
- `src/core/hooks/` — Typed transactional hook bus (`invoice.finalized`, `payment.recorded`, `pod.verified`, `booking.confirmed`, `document.dispatched`)
- `src/core/security/` — Gate 3/4 guards, MariaDB/LRU rate limiter, SSRF guard, magic-byte upload validator
- `src/core/pdf/` — Pure-JS PDF templates (`a4_gst_invoice`, `thermal_80mm`, `a5_bilingual_patti`, `lr_3copy_bilty`)
- `src/core/storage/` — Pluggable local disk / S3 / Cloudflare R2 adapter
- `src/modules/` — 6 toggleable vertical modules (`billing`, `inventory`, `booking_units`, `logistics_lr`, `whatsapp_recovery`, `client_portal`)
- `src/db/schema/` — 51 dual-compatible InnoDB relational tables
