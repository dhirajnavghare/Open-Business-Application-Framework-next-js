# Deploying OBAF on Hostinger Shared / Cloud Web Hosting (hPanel)

OBAF runs cleanly on **Hostinger hPanel Managed Node.js** with **zero root access**, **zero Redis**, and **zero Chromium runtime**.

## 1. Prerequisites & Resources
- Hostinger Business or Cloud Web Hosting plan with **Managed Node.js 24 LTS** enabled (recommended: ≥ 2 vCPU, ≥ 1.5 GB RAM for smooth Next.js builds).
- A MariaDB database created in **hPanel → Databases → Management** (charset `utf8mb4`, collation `utf8mb4_unicode_ci`).
- Cloudflare Free Proxy (recommended) in front of your domain for `X25519MLKEM768` post-quantum edge TLS.

## 2. Configure Git Deployment in hPanel
1. Go to **hPanel → Websites → Manage → Advanced → Git** (or Managed Node.js App).
2. Connect `https://github.com/dhirajnavghare/Open-Business-Application-Framework-next-js` (branch `main`).
3. Select **Node.js version: 24 LTS** and package manager **pnpm**.
4. Build command: `pnpm run build` (runs `sw:build`, `db:embed`, and `next build`).
5. Output directory: `.next`.
6. Start command: `pnpm start`.
7. Leave `NEXT_OUTPUT_MODE` **unset** (uses standard `next start`).

## 3. Environment Variables (`.env`)
```env
NODE_ENV=production
DEPLOYMENT_MODE=multi_tenant
# Or lock to one client with zero code forks:
# DEPLOYMENT_MODE=single_tenant
# LOCKED_TENANT_ID=<tenant-uuid>

APP_URL=https://app.yourdomain.com
BETTER_AUTH_URL=https://app.yourdomain.com

# Separate database variables (never combined into DATABASE_URL)
MYSQL_HOST=localhost
MYSQL_PORT=3306
MYSQL_USER=<db_user>
MYSQL_PASSWORD=<db_pass>
MYSQL_DATABASE=<db_name>
MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL=false
DB_POOL_MAX=5

# Automatic advisory-locked embedded migrations & safe initial bootstrap on startup
AUTO_MIGRATE=true
AUTO_BOOTSTRAP=true
SEED_ADMIN_EMAIL=<your-admin-email>
SEED_ADMIN_PASSWORD=<min-12-char-strong-password>
TRUST_PROXY_HEADERS=true
TRUSTED_PROXY_COUNT=1
DB_SSL=false
DB_SSL_REJECT_UNAUTHORIZED=true

BETTER_AUTH_SECRET=<64-hex-chars>
OBAF_MASTER_KEY_HEX=<64-hex-chars>
CRON_SECRET=<min-32-chars>

# Dual-provider crypto automatically selects openssl-3.5-native on Node 24.7+
# or falls back transparently to audited @noble/post-quantum on older Node 24 minors.
CRYPTO_PROVIDER=auto
CRYPTO_REQUIRE_NATIVE=false

STORAGE_DRIVER=local
UPLOAD_DIR=./storage/uploads
```

Generate secrets via SSH/local terminal:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

> **Security note:** Once your initial `platform_admin` account exists, remove `SEED_ADMIN_PASSWORD` from `.env` (or rotate the password via the UI) and never commit `.env`.

## 4. Database Schema & Bootstrap
Because `pnpm build` embeds SQL migrations into `src/db/embedded-migrations.ts`, enabling `AUTO_MIGRATE=true` and `AUTO_BOOTSTRAP=true` initializes the 66-table schema, all 41 industry presets, and your initial `platform_admin` user automatically on first boot.

To run migrations manually over hPanel SSH Terminal instead (set `AUTO_MIGRATE=false`):
```bash
pnpm db:migrate
pnpm db:seed
```

## 5. Configure hPanel HTTP Cron Jobs
Go to **hPanel → Advanced → Cron Jobs** and add two HTTP jobs (no daemon required):
- **Daily WhatsApp Recovery Reminders (09:00 IST / 03:30 UTC):**
  ```bash
  curl -fsS -X POST -H "Authorization: Bearer YOUR_CRON_SECRET" https://app.yourdomain.com/api/cron/daily-reminders
  ```
- **Signed PQC Audit Chain Checkpoints (Every 6 hours):**
  ```bash
  curl -fsS -X POST -H "Authorization: Bearer YOUR_CRON_SECRET" https://app.yourdomain.com/api/cron/audit-checkpoint
  ```

## 6. Enable Post-Quantum Edge TLS (`X25519MLKEM768`) via Cloudflare
1. Point your domain DNS through **Cloudflare Proxy (Orange Cloud)**.
2. Set SSL/TLS mode to **Full (strict)**.
3. Verify hybrid post-quantum key exchange:
   ```bash
   ./scripts/verify-pqc-tls.sh app.yourdomain.com
   ```
   Confirm `X25519MLKEM768` appears in the TLS 1.3 handshake output.

## 7. Backups, Upgrades & Logs
- **Backups:** Periodically export MariaDB via hPanel or `mysqldump --single-transaction`, archive `./storage/uploads`, and store `OBAF_MASTER_KEY_HEX` + `BETTER_AUTH_SECRET` separately. See [docs/DATABASE.md](docs/DATABASE.md).
- **Upgrades:** Pull/redeploy `main` (or release tag) in hPanel; `pnpm run build` rebuilds embedded migrations and `AUTO_MIGRATE=true` applies new migrations safely under an advisory lock.
- **Logs & Health:** Monitor `https://app.yourdomain.com/api/health` and inspect hPanel Node.js application logs. For common build/DB errors, see [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md).
