# Deploying OBAF on Hostinger KVM VPS (Docker Compose + Caddy PQC)

## 1. Server Setup
Provision a Hostinger KVM 2+ VPS (Ubuntu 24.04 LTS) with Docker Engine & Compose plugin installed.

## 2. Configure Environment
```bash
git clone https://github.com/<org>/obaf.git
cd obaf
cp .env.example .env
# Fill in strong values for:
# - MYSQL_ROOT_PASSWORD, MYSQL_PASSWORD
# - BETTER_AUTH_SECRET (64 hex chars)
# - OBAF_MASTER_KEY_HEX (64 hex chars)
# - CRON_SECRET
# - OBAF_DOMAIN=app.yourdomain.com
# - APP_URL=https://app.yourdomain.com
# - BETTER_AUTH_URL=https://app.yourdomain.com
# - CRYPTO_REQUIRE_NATIVE=true (Node 24.7+ / OpenSSL 3.5.6+ enforced fail-closed)
```

## 3. Launch Production Stack
```bash
docker compose --profile prod up -d --build
```
This launches:
- `obaf-mysql` — MySQL 8.4 LTS (`utf8mb4_unicode_ci`, UTC)
- `obaf-app` — OBAF standalone Next.js 16.5 container (`obaf/platform:latest`, `DB_POOL_MAX=15`)
- `obaf-caddy` — Caddy 2.11+ (Go 1.26+) automatic TLS 1.3 with `X25519MLKEM768` hybrid post-quantum key exchange

## 4. Run Migrations & Initial Seed
```bash
docker compose exec app node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>r.text()).then(console.log)"
# From host (or a one-off container with network access):
MYSQL_HOST=127.0.0.1 MYSQL_PORT=3306 MYSQL_USER=obaf MYSQL_PASSWORD="$MYSQL_PASSWORD" MYSQL_DATABASE=obaf_db MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL=true pnpm db:migrate
MYSQL_HOST=127.0.0.1 MYSQL_PORT=3306 MYSQL_USER=obaf MYSQL_PASSWORD="$MYSQL_PASSWORD" MYSQL_DATABASE=obaf_db MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL=true pnpm db:seed
```

## 5. Automated Backups & Cron
Add to host `crontab -e`:
```cron
30 3 * * * curl -fsS -X POST -H "Authorization: Bearer YOUR_CRON_SECRET" https://app.yourdomain.com/api/cron/daily-reminders
0 */6 * * * curl -fsS -X POST -H "Authorization: Bearer YOUR_CRON_SECRET" https://app.yourdomain.com/api/cron/audit-checkpoint
0 2 * * * docker exec obaf-mysql mysqldump -u root -p"$MYSQL_ROOT_PASSWORD" obaf_db | gzip > /backups/obaf-$(date +\%F).sql.gz
```

## 6. Verify Post-Quantum Edge TLS
```bash
./scripts/verify-pqc-tls.sh app.yourdomain.com
```
If preferring Nginx over Caddy, see `docker/nginx/nginx.conf` (requires Nginx compiled against OpenSSL 3.5.6+).
