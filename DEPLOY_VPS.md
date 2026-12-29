# Deploying OBAF on Hostinger KVM VPS (Docker Compose + Caddy PQC)

## 1. Server Setup & Resource Recommendations
Provision a Hostinger **KVM 2+ VPS** (Ubuntu 24.04 LTS, minimum 2 vCPU / 4 GB RAM / 40 GB SSD recommended) with Docker Engine and the Docker Compose plugin installed.

## 2. Clone & Configure Environment
```bash
git clone https://github.com/dhirajnavghare/Open-Business-Application-Framework-next-js.git
cd Open-Business-Application-Framework-next-js
cp .env.example .env
```

Fill in strong values in `.env`:
- `MYSQL_ROOT_PASSWORD`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_DATABASE` (defaults to `obaf_db`)
- `BETTER_AUTH_SECRET` (64 hex chars via `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`)
- `OBAF_MASTER_KEY_HEX` (64 hex chars — **back up separately**; losing it prevents unwrapping tenant DEKs)
- `CRON_SECRET` (minimum 32 random chars)
- `OBAF_DOMAIN=app.yourdomain.com`, `OBAF_ACME_EMAIL=<ops-email>`
- `APP_URL=https://app.yourdomain.com`, `BETTER_AUTH_URL=https://app.yourdomain.com`
- `AUTO_MIGRATE=true`, `AUTO_BOOTSTRAP=true`
- `SEED_ADMIN_EMAIL=<admin-email>`, `SEED_ADMIN_PASSWORD=<strong-min-12-char-password>` (remove password from `.env` after initial login)
- `TRUST_PROXY_HEADERS=true`, `TRUSTED_PROXY_COUNT=1` (behind Caddy/Nginx reverse proxy)
- `DB_SSL=true`, `DB_SSL_REJECT_UNAUTHORIZED=true` (when using TLS-enabled MySQL)
- `DB_POOL_MAX=15` (raise to `25` on larger nodes)
- `CRYPTO_REQUIRE_NATIVE=true` (recommended on hardened VPS with Node 24.7+ / OpenSSL 3.5.6+ to fail closed)

## 3. Launch Production Stack
```bash
docker compose --profile prod up -d --build
```

This launches:
- `obaf-mysql` — MySQL 8.4 LTS (`utf8mb4_unicode_ci`, UTC)
- `obaf-app` — OBAF standalone Next.js 16.5 container (`obaf/platform:latest`, `DB_POOL_MAX=15`)
- `obaf-caddy` — Caddy 2.11+ (Go 1.26+) automatic TLS 1.3 with `X25519MLKEM768` hybrid post-quantum key exchange

## 4. Verify Health, Migrations & Bootstrap
With `AUTO_MIGRATE=true` and `AUTO_BOOTSTRAP=true`, the container automatically applies all embedded SQL migrations under a MySQL advisory lock, seeds the 41 industry presets, and creates your initial `platform_admin` account if zero admins exist.

```bash
docker compose exec app node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>r.text()).then(console.log)"
docker compose logs -f --tail=100 app
```

To manage migrations manually instead (`AUTO_MIGRATE=false`):
```bash
MYSQL_HOST=127.0.0.1 MYSQL_PORT=3306 MYSQL_USER=obaf MYSQL_PASSWORD="$MYSQL_PASSWORD" \
  MYSQL_DATABASE=obaf_db MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL=true pnpm db:migrate
```

## 5. Automated Backups, Restore & Cron
Add to host `crontab -e`:
```cron
30 3 * * * curl -fsS -X POST -H "Authorization: Bearer YOUR_CRON_SECRET" https://app.yourdomain.com/api/cron/daily-reminders
0 */6 * * * curl -fsS -X POST -H "Authorization: Bearer YOUR_CRON_SECRET" https://app.yourdomain.com/api/cron/audit-checkpoint
0 2 * * * docker exec obaf-mysql mysqldump --single-transaction -u root -p"$MYSQL_ROOT_PASSWORD" obaf_db | gzip > /backups/obaf-$(date +\%F).sql.gz
```

Also back up the `uploads_data` Docker volume regularly. To restore a dump into an empty database:
```bash
gunzip -c /backups/obaf-YYYY-MM-DD.sql.gz | docker exec -i obaf-mysql mysql -u root -p"$MYSQL_ROOT_PASSWORD" obaf_db
```

## 6. Upgrades & Monitoring
```bash
git pull origin main
docker compose --profile prod up -d --build
docker compose ps
docker compose logs -f --tail=50 app caddy
```
Keep external uptime monitors pointed at `https://app.yourdomain.com/api/health`. For errors or recovery details, see [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) and [docs/DATABASE.md](docs/DATABASE.md).

## 7. Verify Post-Quantum Edge TLS
```bash
./scripts/verify-pqc-tls.sh app.yourdomain.com
```
If preferring Nginx over Caddy, see `docker/nginx/nginx.conf` (requires Nginx compiled against OpenSSL 3.5.6+).
