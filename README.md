# Open Business Application Framework (OBAF)

**Quantum-safe, capability-driven modular business application platform (`@obaf/*`)** built with **Next.js 16.5**, **Drizzle ORM**, **MariaDB 10.11+ / MySQL 8.4 LTS**, **Better Auth**, and **Node.js 24 LTS**. Licensed under **Apache-2.0**.

One codebase powers focused single-module apps (e.g., GST Billing Only) and full multi-module vertical SaaS suites (C&F Godown Portal, PTL Parcel Manifests, Abhyasika & PG Operations, NMRDA Plot Layout Portal, Mandi Credit Patti, and more) with **zero forks**, **zero Redis**, and **zero Chromium runtime**.

## Quick Start

```bash
cp .env.example .env
# Generate BETTER_AUTH_SECRET, OBAF_MASTER_KEY_HEX, CRON_SECRET
pnpm install
pnpm db:migrate
pnpm db:seed
pnpm dev
```

### Demo Tenants (seeded by `pnpm db:seed`)
| Tenant Slug | Preset | Owner Email | Password |
|---|---|---|---|
| `acme-billing` | `billing_only` | `owner@acme-billing.local` | `DemoUser!2026` |
| `vidarbha-cnf` | `cnf_godown_portal` | `owner@vidarbha-cnf.local` | `DemoUser!2026` |
| `nagpur-ptl` | `ptl_parcel_manifest` | `owner@nagpur-ptl.local` | `DemoUser!2026` |
| `dharampeth-spaces` | `abhyasika_pg_ops` | `owner@dharampeth-spaces.local` | `DemoUser!2026` |
| Platform Admin | Control Plane | `admin@obaf.local` | `ChangeMe!OBAF2026` |

## Documentation
- [Hostinger Shared/Cloud Web Hosting Deployment](DEPLOY_HOSTINGER_WEB.md)
- [Hostinger KVM VPS / Docker Deployment](DEPLOY_VPS.md)
- [Post-Quantum Cryptography Specification](CRYPTOGRAPHY.md)
- [Security Architecture & Reporting](SECURITY.md)
- [System Architecture](ARCHITECTURE.md)
- [Contributing Guide](CONTRIBUTING.md)
- [Architecture Decision Records](docs/adr/)

## CLI Commands
- `pnpm create:module <key>` — Scaffold a compliant feature module under `src/modules/<key>/`
- `pnpm crypto:rotate-keys [slug]` — Zero-downtime Hybrid X25519 + ML-KEM-768 DEK rotation
- `pnpm build` — Standard Next.js build (Hostinger Web Hosting `next start`)
- `NEXT_OUTPUT_MODE=standalone pnpm build` — Standalone Docker VPS build
- `./scripts/verify-pqc-tls.sh <host>` — Verify TLS 1.3 `X25519MLKEM768` edge negotiation
