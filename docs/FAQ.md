# Frequently Asked Questions (FAQ)

## Licensing & Commercial Use

### Can I use OBAF for my own business or SaaS?
Yes. OBAF is licensed under **[GNU AGPL-3.0-only](../LICENSE)**. You can run it privately or publicly, modify it, and sell services built on it. However, if you **modify OBAF and make it available to users over a network**, AGPL-3.0 requires you to provide the complete corresponding source code of your modified version to those users under AGPL-3.0.

### Are all production dependencies compatible with AGPL-3.0?
Yes. All 23 direct production dependencies use permissive licenses (`MIT`, `Apache-2.0`, `BSD-2-Clause`, or `ISC`), each compatible with AGPL-3.0. Run `pnpm check:docs` to print and verify the live dependency license summary.

### What if my company needs a non-AGPL license?
See [SUPPORT.md](../SUPPORT.md) for commercial licensing contact details.

## Hosting & Architecture

### Does OBAF require Redis, Kafka, or Chromium?
No. Rate limiting uses MariaDB/MySQL plus a bounded in-memory LRU cache. PDFs use pure-JS `@react-pdf/renderer` (with bundled Noto Sans + Devanagari) and OS-native `@media print` HTML views. Scheduled jobs run over stateless HTTP endpoints (`/api/cron/*`) authenticated with `CRON_SECRET`.

### Should I choose Hostinger Shared/Cloud Web Hosting or a KVM VPS?
- **Hostinger Shared / Cloud Web Hosting (`next start`):** Best for low-ops single or small multi-tenant installs. Keep `DB_POOL_MAX=5` and put Cloudflare Proxy in front for `X25519MLKEM768` edge TLS. See [DEPLOY_HOSTINGER_WEB.md](../DEPLOY_HOSTINGER_WEB.md).
- **KVM VPS with Docker Compose (`NEXT_OUTPUT_MODE=standalone`):** Best for larger multi-tenant SaaS, custom Caddy PQC TLS termination, higher DB pool sizes (`DB_POOL_MAX=15–25`), and full root control. See [DEPLOY_VPS.md](../DEPLOY_VPS.md).

### Can I run one dedicated instance for a single client without forking?
Yes. Set `DEPLOYMENT_MODE=single_tenant` and `LOCKED_TENANT_ID=<tenant-uuid>`. The codebase stays identical.

### Does OBAF support both MariaDB and MySQL?
Yes — MariaDB 10.11+ and MySQL 8.4 LTS are tested on every pull request in CI. See [docs/DATABASE.md](DATABASE.md) for portability rules.

## Post-Quantum Cryptography

### How does dual-provider PQC work?
On Node.js 24.7+ with OpenSSL 3.5.6+, `CRYPTO_PROVIDER=auto` selects native C/OpenSSL FIPS 203/204/205 primitives (`openssl-3.5-native`). On older Node 24 minors (such as managed shared hosting), it falls back transparently to audited `@noble/post-quantum`. Both providers emit byte-identical cross-verifiable envelopes. Set `CRYPTO_REQUIRE_NATIVE=true` on hardened VPS nodes to fail closed if native PQC is unavailable. See [CRYPTOGRAPHY.md](../CRYPTOGRAPHY.md).

### What happens if I lose `OBAF_MASTER_KEY_HEX`?
You will **not** be able to unwrap existing tenant data encryption keys (`tenant_crypto_keys`). Always back up `OBAF_MASTER_KEY_HEX` and `BETTER_AUTH_SECRET` separately from your SQL dumps in a secure secret manager.

## Customization & Operations

### How do I add a new vertical module?
Run `pnpm create:module <key>` to scaffold the manifest, schema stub, actions, and route shell under `src/modules/<key>/`, then register it in the module registry and follow [CONTRIBUTING.md](../CONTRIBUTING.md).

### What happens when I disable a module for a tenant?
Disabling a module hides its navigation/UI and blocks its routes and server actions immediately via server-side gates — **it does not delete tenant SQL data**. Re-enabling restores access immediately.

### How do backups and upgrades work?
Back up both the SQL database (`mysqldump --single-transaction`) and `UPLOAD_DIR` (`./storage/uploads`), plus your secrets. To upgrade, pull the release tag, run `pnpm install --frozen-lockfile && pnpm build` (or rebuild Docker images), and restart — `AUTO_MIGRATE=true` safely applies new embedded migrations under an advisory lock. See [docs/DATABASE.md](DATABASE.md).
