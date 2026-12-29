# Troubleshooting Guide

Common build, database, deployment, and security issues encountered with OBAF and their verified fixes.

## Build & Hostinger Web Hosting Issues

### `Missing script: build:sw`
Older Hostinger hPanel build presets referenced `pnpm run build:sw`. The script was renamed to `sw:build` and runs automatically inside `pnpm build`.
- **Fix:** Set the hPanel build command to `pnpm run build` (which runs `pnpm sw:build && pnpm db:embed && next build`).

### `connect ECONNREFUSED 127.0.0.1:<port>` during Turbopack CSS/PostCSS build
Shared-hosting build sandboxes often block loopback TCP connections between Turbopack and child PostCSS worker processes.
- **Fix:** OBAF configures `experimental.turbopackPluginRuntimeStrategy` / `workerThreads` in `next.config.ts`. Pull the latest `main` branch and re-run `pnpm run build`.

### `ERROR: No output directory found after build`
Happens when the build command only generated `public/sw.js` instead of running `next build` (leaving `.next/` missing).
- **Fix:** Use `pnpm run build` with Output directory `.next`. Leave `NEXT_OUTPUT_MODE` unset on hPanel Git deploys (set `NEXT_OUTPUT_MODE=standalone` only for Docker builds).

## Database & Startup Bootstrap Issues

### Database remains blank after deploy
Verify:
1. `AUTO_MIGRATE` is **not** set to `false` or `0` (it defaults to enabled).
2. `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, and `MYSQL_DATABASE` are all set in `.env` (leave `MYSQL_PORT=3306` or empty for default `3306`; avoid invalid strings).
3. The application actually booted and received a request (or started `instrumentation.ts`). Check `/api/health` (returns `{ "status": "ok", "timestamp": "..." }`) and inspect server logs for database connectivity or migration status.
4. For manual execution over SSH:
   ```bash
   pnpm db:migrate
   pnpm db:seed
   ```

### Tables exist, but `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` user was not created
`runAutoBootstrap()` creates the initial `platform_admin` account **only** when all four conditions hold:
1. `AUTO_BOOTSTRAP` is not `false` or `0`.
2. **Zero** `platform_admin` users exist in `user`.
3. **Both** `SEED_ADMIN_EMAIL` (valid email format) and `SEED_ADMIN_PASSWORD` (at least 12 characters) are set.
4. No existing non-admin user already owns `SEED_ADMIN_EMAIL`.

Check startup logs for `adminSkippedReason` or run `pnpm db:seed` manually in development.

### MySQL 8.4 `Public Key Retrieval is not allowed`
Occurs on non-TLS local/Docker MySQL 8.4 connections using `caching_sha2_password`.
- **Fix:** Set `MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL=true` **only** for private/non-TLS Docker or local links. Keep it `false` for TLS-enabled managed databases and MariaDB.

### `Invalid environment` or startup `MYSQL_PORT` error
If a hosting panel writes `MYSQL_PORT=""` (empty string), ensure you are on the latest commit where empty port strings fall back cleanly to `3306`, or set `MYSQL_PORT=3306` explicitly.

## Edge Bridges & Cron Security

### `401 Unauthorized` on `/api/integrations/lab-watcher` or `/api/integrations/weighbridge`
Edge PC companion scripts (`scripts/lab-watcher.ts`, `scripts/weighbridge-bridge.ts`) **do not** use the global `CRON_SECRET`.
- **Fix:** Generate a scoped, per-tenant device key in the tenant's settings UI (`Device Key` card), paste it into the watcher's env config, and send it in the request header expected by the endpoint. See [docs/API.md](API.md).

### `401 Unauthorized` on `/api/cron/*`
Ensure Hostinger hPanel Cron or VPS `crontab` sends `Authorization: Bearer <CRON_SECRET>` matching the server's `CRON_SECRET` environment variable (minimum 32 chars recommended).

## Local Development & CI Issues

### Port `3000` already serving stale chunks during E2E tests
If an existing `next dev` process is running on port `3000`, Playwright tests targeting `localhost:3000` can hit dev chunks or fail hydration.
- **Fix:** Run Playwright against a dedicated production server port:
  ```bash
  PLAYWRIGHT_BASE_URL=http://127.0.0.1:3020 pnpm test:e2e
  ```

### Gitleaks flags `OBAF_MASTER_KEY_HEX` in `Dockerfile` history
Older commits used a literal 64-char dummy hex string (`0123...`) during the Docker build stage, triggering Gitleaks `generic-api-key`. Current `Dockerfile` generates an ephemeral build-only placeholder via Node (`node -e "process.stdout.write('ab'.repeat(32))"`).
- **Fix:** If a PR still fails Gitleaks on an ancestor commit, squash the PR branch commits into a single commit on top of `main` (never force-push shared branches without team coordination).

### Git `fatal: mismatched algorithms: client sha1; server sha256`
This repository uses **SHA-256 Git object format**. Older Git clients or `actions/checkout@v4` default to SHA-1.
- **Fix:** Use Git 2.42+ locally and `actions/checkout@v7` with `GIT_DEFAULT_HASH: sha256` in GitHub Actions workflows.

### `pnpm check:docs` reports a broken link or license mismatch
Run `pnpm check:docs` locally after editing Markdown files, `package.json`, or `LICENSE`. It validates relative links (ignoring fenced/inline code), required governance files, `AGPL-3.0-only` consistency, and production dependency licenses.
