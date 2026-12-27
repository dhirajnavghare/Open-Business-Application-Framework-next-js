# Deploying OBAF on Hostinger Shared / Cloud Web Hosting (hPanel)

OBAF runs cleanly on **Hostinger hPanel Managed Node.js** with **zero root access**, **zero Redis**, and **zero Chromium runtime**.

## 1. Prerequisites
- Hostinger Business or Cloud Web Hosting plan with **Managed Node.js 24 LTS** enabled.
- A MariaDB database created in **hPanel → Databases → Management** (use `utf8mb4` / `utf8mb4_unicode_ci`).
- Cloudflare Free Proxy (recommended) in front of your domain for `X25519MLKEM768` post-quantum edge TLS.

## 2. Configure Git Deployment in hPanel
1. Go to **hPanel → Websites → Manage → Advanced → Git** (or Managed Node.js App).
2. Connect your repository branch (`main`).
3. Select **Node.js version: 24 LTS**.
4. Build command: `pnpm install && pnpm build`
5. Start command: `pnpm start`
6. Leave `NEXT_OUTPUT_MODE` **unset** (uses standard `next start`).

## 3. Environment Variables (`.env`)
```env
NODE_ENV=production
DEPLOYMENT_MODE=multi_tenant
# Or lock to one client with zero code forks:
# DEPLOYMENT_MODE=single_tenant
# LOCKED_TENANT_ID=<tenant-uuid>

APP_URL=https://app.yourdomain.com
BETTER_AUTH_URL=https://app.yourdomain.com
MYSQL_HOST=localhost
MYSQL_PORT=3306
MYSQL_USER=<db_user>
MYSQL_PASSWORD=<db_pass>
MYSQL_DATABASE=<db_name>
DB_POOL_MAX=5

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

## 4. Initialize Database Schema & Seed
Run once over hPanel SSH Terminal:
```bash
pnpm db:migrate
pnpm db:seed
```
Immediately change the seeded `admin@obaf.local` password (or set `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` before running `pnpm db:seed`).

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
