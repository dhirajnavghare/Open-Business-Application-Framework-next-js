# OBAF Security Engineering & Audit Report

**Project:** Open Business Application Framework (OBAF) (`@obaf/platform`)  
**License:** `AGPL-3.0-only`  
**Branch Audited:** `dependabot/npm_and_yarn/types/node-26.6.12` (working tree)  
**Assessment Date:** 2026-12-27  
**Standards Target:** OWASP Top 10:2025, OWASP ASVS 5.0.0 Level 2 (with Level 3 rigor for cryptography, auth, and multi-tenant isolation), OWASP API Security Top 10, NIST SSDF, CWE Top 25  

> **Scope disclaimer:** This is an internal engineering security audit, remediation, and automated verification pass performed directly against the repository source and local MySQL 8.4 / MariaDB 10.11 containers. It is **not** a third-party certification, SOC 2/ISO attestation, or independent external penetration test.

---

## 1. Security Assessment Scope

Full review across:
- Identity, authentication, 2FA, sessions, RBAC, ABAC, and multi-tenant / `portal_client` isolation (`src/proxy.ts`, `src/lib/auth*.ts`, `src/core/security/**`, `src/app/api/auth/**`, `src/app/login/**`, all 9 `"use server"` action modules, 66 exported Server Actions)
- API routes & cron/device-bridge endpoints (`src/app/api/**`)
- Cryptography, key wrapping/rotation, audit hash chains, and canonical JSON (`src/core/crypto/**`, `src/core/audit/**`)
- File storage, upload validation, downloads, print views, PDFs, and CSV handling (`src/core/storage/**`, `src/core/security/upload-validation.ts`, `src/app/print/**`, `src/app/api/pdf/**`, `src/lib/csv.ts`)
- Outbound SSRF / webhooks & companion PC watchers (`src/core/webhooks/**`, `src/core/security/ssrf.ts`, `scripts/lab-watcher.ts`, `scripts/weighbridge-bridge.ts`)
- Database pooling, advisory locks, migrations, bootstrap, and retention (`src/db/**`)
- Browser security headers, CSP, Service Worker/PWA caching (`src/proxy.ts`, `next.config.ts`, `src/sw/service-worker.ts`, `scripts/build-sw.ts`)
- Infrastructure, containerization, reverse proxies, secrets & CI/CD supply chain (`Dockerfile`, `docker-compose.yml`, `docker/caddy/Caddyfile`, `docker/nginx/nginx.conf`, `.gitignore`, `.github/workflows/**`, `.github/dependabot.yml`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`)

## 2. Application Architecture & Attack Surface

OBAF is a **modular monolith** built on **Next.js 16.5 (App Router)**, **Drizzle ORM**, **MariaDB 10.11+ / MySQL 8.4 LTS**, **Better Auth 1.7.32**, and **Node.js 24 LTS** with zero Redis and zero Chromium runtime.

**Primary Entry Points:**
1. Browser SSR pages (`/` public, `/login`, `/verify/[docId]`, authenticated workspace modules, `/portal`, `/print/[type]/[id]`, `/platform-admin/**`)
2. Auth endpoints (`/api/auth/[...all]`)
3. Internal Server Actions (66 actions across 9 `"use server"` files)
4. File/document APIs (`/api/attachments`, `/api/attachments/[id]`, `/api/pdf/[type]/[id]`)
5. Stateless cron HTTP endpoints (`/api/cron/daily-reminders`, `/api/cron/audit-checkpoint`)
6. Edge PC bridge endpoints (`/api/integrations/lab-watcher`, `/api/integrations/weighbridge`)
7. Health probe (`/api/health`) and offline PWA assets (`/sw.js`, `/offline`, `/manifest.webmanifest`)

## 3. Threat Model

| Asset | Trust Boundary | Threat Actors & Abuse Cases | Key Controls | Residual Risk |
|---|---|---|---|---|
| Cross-tenant business/financial data | Browser → `proxy.ts` → Server Action/API → InnoDB | Malicious tenant user or `portal_client` attempting IDOR/BOLA, header spoofing, or stale cache reads | Unconditional `x-obaf-tenant-id` stripping, live `tenants.status === "ACTIVE"` + `member` checks, explicit `tenantId` scoping on every query, `portal_client` blocked on internal attachment APIs & scoped to `partyId` | Requires ongoing test coverage for future modules |
| Auth sessions, 2FA, Platform Admin | Public internet → `/api/auth/[...all]` & `/login` | Credential stuffing, IP spoofing, Better Auth org-plugin bypass, 2FA lockout | `disableSignUp: true`, Argon2id, `httpOnly`/`sameSite: lax`/HTTPS cookies, persistent DB rate limiter on `/api/auth/*`, blocked `/api/auth/organization/*` mutations, TOTP + backup-code login UI | Better Auth internal `rateLimit` still defaults to memory; mitigated by outer MariaDB limiter |
| Cryptographic keys & audit chain | App runtime → `tenant_crypto_keys` / `OBAF_MASTER_KEY_HEX` | Key loss, concurrent DEK rotation race, log tampering | Hybrid X25519 + ML-KEM-768 DEK wrapping, AES-256-GCM + AAD, dual Ed25519 + ML-DSA-65 + SLH-DSA audit anchors, transactional `FOR UPDATE` in `ensureTenantDek`/`rotateTenantDek`, startup self-test | External KMS/HSM not integrated by default; secrets rely on host vault/env |
| Uploaded files & PDFs | Authenticated client → `/api/attachments*` / `UPLOAD_DIR` | OOM via oversized bodies, symlink escape, polyglot HTML/SVG XSS, unauthorized download | Streaming byte ceiling (`readBytesWithLimit`), quota checked pre-write, magic-byte validation + late CSV HTML/SVG scan, ancestor `realpath` + `lstat` symlink checks, mandatory signed `?token=`, `attachment` + `nosniff` | No integrated antivirus/ClamAV scanning (files never executed server-side) |
| Outbound network & edge bridges | Tenant webhook config / local PC watcher → internal network | SSRF (DNS rebinding, IPv6 transition prefixes), slow-drip hang, symlink exfiltration from watcher PC, cleartext device keys | DNS-pinned IP validation (incl. `::ffff:0:0:0/96`, `64:ff9b:1::/48`, `fec0::/10`), wall-clock timeout + `res.destroy()`, HTTPS-only non-local watchers, `lstatSync` + size cap + atomic `0o600` state | Companion scripts rely on OS permissions of the watcher PC |
| Supply chain & container runtime | GitHub Actions / Docker / npm → host runtime | Compromised action tag, CVEs in OS/JS deps, writable `/app`, lateral DB access | `pnpm audit`, Trivy `HIGH,CRITICAL` FS + pre-push image scan, CodeQL, Gitleaks, CycloneDX SBOM from signed digest, root-owned `/app`, `read_only: true`, `cap_drop: [ALL]`, `internal: true` DB network | Most non-Trivy GH Actions still use major tags rather than SHAs; base images not digest-pinned |

## 4. Standards & Verification Requirements

Mapped against:
- **OWASP Top 10:2025:** A01 Broken Access Control (incl. SSRF), A02 Security Misconfiguration, A03 Software Supply Chain Failures, A04 Cryptographic Failures, A05 Injection, A06 Insecure Design, A07 Authentication Failures, A08 Software or Data Integrity Failures, A09 Security Logging and Alerting Failures, A10 Mishandling of Exceptional Conditions.
- **OWASP ASVS 5.0.0:** Chapters V1–V16 at Level 2 (Level 3 rigor applied to V6/V7/V8/V11). **Justified Exclusion:** **V17 (WebRTC)** — OBAF has no WebRTC functionality.
- **OWASP API Security Top 10:** BOLA, Broken Authentication, Broken Object Property Level Authorization, Unrestricted Resource Consumption, Broken Function Level Authorization, SSRF, Security Misconfiguration, Improper Inventory Management.

## 5. Vulnerabilities Discovered & Remediated

| # | Severity | Category (Top 10:2025) | Finding & Root Cause | Status |
|---|---|---|---|---|
| 1 | **High** | A01 / API1 BOLA | Attachments API (`GET`/`POST`/`DELETE`) did not block `portal_client`; `GET /api/attachments/[id]` only checked `?token=` when present; `GET`/`DELETE` lacked rate limits | **Fixed** |
| 2 | **High** | A10 Exceptional Conditions | `daily-reminders` cron executed `GET_LOCK`/`RELEASE_LOCK` on pooled `db.execute` rather than a pinned connection, risking stranded locks or duplicate reminders | **Fixed** |
| 3 | **High** | A01 / A07 Rate-Limit Bypass | `getTrustedClientIp()` trusted leftmost `X-Forwarded-For`; `docker/nginx/nginx.conf` used `$proxy_add_x_forwarded_for` and wildcard `server_name _` | **Fixed** |
| 4 | **High** | A02 Misconfiguration | `env.ts` accepted `.env.example` / dev placeholder strings for `BETTER_AUTH_SECRET` & `CRON_SECRET` in prod, allowed 16-char `CRON_SECRET`, allowed `DB_SSL_REJECT_UNAUTHORIZED=false` when `DB_SSL=true`, and did not validate eagerly at startup; Compose `prod` had default DB password / URL fallbacks | **Fixed** |
| 5 | **High** | A03 Supply Chain | `pnpm-workspace.yaml` pinned `overrides.esbuild: "^0.25.12"`, leaving `esbuild@0.25.12` in `pnpm-lock.yaml` after PR #12 | **Fixed** (`^0.28.2`, zero `0.25.12` entries) |
| 6 | **Medium** | A07 Authentication | Missing 2FA sign-in challenge UI in `src/app/login/page.tsx` locked out users who enabled TOTP | **Fixed** (TOTP + backup-code challenge added) |
| 7 | **Medium** | A01 / A08 Access & Integrity | Better Auth `organization` plugin left `/api/auth/organization/delete`, `update`, `invite-member`, `update-member-role`, `remove-member`, etc. exposed; Better Auth `rateLimit` defaulted to in-memory storage & spoofable XFF | **Fixed** (`disableOrganizationDeletion: true`, blocked org mutation paths, MariaDB-backed `/api/auth/*` rate limiter, `ipAddressHeaders` gated on `TRUST_PROXY_HEADERS`) |
| 8 | **Medium** | A01 / V5 Files | `assertSafeLocalKey` swallowed `ENOENT` when leaf parent dir did not yet exist, skipping ancestor symlink checks | **Fixed** (walks upward to nearest existing ancestor + `lstat` check) |
| 9 | **Medium** | A04 / A08 Concurrency | `ensureTenantDek` and `rotateTenantDek` ran `SELECT ... FOR UPDATE` on default pool (autocommit) when caller omitted `tx` | **Fixed** (wraps in `db.transaction` when `conn` omitted) |
| 10 | **Medium** | A06 / API4 DoS | `POST /api/attachments` buffered `formData()`/`arrayBuffer()` before checking 8 MB limit & wrote to storage before quota check; integration `POST` routes called unbounded `request.json()` | **Fixed** (`readBytesWithLimit` / `readJsonBodyWithLimit` streaming caps; quota checked before `storage.put`) |
| 11 | **Medium** | A10 / Availability | Outbound webhook dispatcher used idle-only socket timeout (vulnerable to slow-drip hangs); `verifyAuditChain` stored every audit row hash in memory | **Fixed** (wall-clock hard timeout + `res.destroy()`; `checkpointSeqs` filter set) |
| 12 | **Medium** | A01 / A04 Companion Scripts | `lab-watcher.ts` & `weighbridge-bridge.ts` allowed HTTP non-localhost URLs, lacked `lstatSync`/symlink/size checks, risked `NaN` poll loops, truncated sent-state at 5000 entries non-atomically, and had no retry backoff | **Fixed** |
| 13 | **Medium** | A02 / A08 Browser & SW | `service-worker.ts` cached nonce-bearing SSR HTML (`obaf-public-pages`) & allowed opaque cross-origin responses without expiration; `build-sw.ts` emitted `sw.js.map` when `NODE_ENV` was unset; `proxy.ts` lacked COOP/CORP/`upgrade-insecure-requests`, `/api/*` `no-store`, and anchored matcher exclusions; `connect-src 'self' https:` was overbroad | **Fixed** |
| 14 | **Medium** | A02 / A03 Containers & CI | `Dockerfile` chowned `/app` to `obaf` & used `pnpm-lock.yaml*`; Compose lacked `read_only`, `cap_drop: [ALL]`, `no-new-privileges`, `tmpfs`, resource limits, internal DB network, and CLI-safe healthcheck; `Caddyfile` lacked `request_body max_size`, timeouts, COOP/CORP/`Permissions-Policy`; CI lacked `persist-credentials: false`, `HIGH` Trivy/secret scan, pre-push image scan, job-scoped `release.yml` perms, and `docker` Dependabot | **Fixed** |
| 15 | **Low** | A01 / A04 / A09 / Hygiene | `integrationTokenHash` included in RSC blueprint/audit/exports; Print/PDF policy flag gaps (`allowInvoicePdfDownload`, `allowPodTrackingView`, `enableThermal80mm`); SSRF omitted `::ffff:0:0:0/96`, `64:ff9b:1::/48`, `fec0::/10`; CSV check only checked leading 2 KB; raw `bucket`/`adminEmail` logged + missing redaction keys & retention pruning; missing `connectTimeout`; `create-module.ts` omitted `moduleKey`; `seed.ts` allowed default prod admin password; `auto-bootstrap.ts`/`auth.ts` password min was 8; `.gitignore` missed `.env.production`/`.env.staging` | **Fixed** |

## 6. Dependency & Supply-Chain Findings

- `pnpm audit --audit-level=high`: **0 known vulnerabilities**.
- `esbuild` override aligned to **`^0.28.2`** in [pnpm-workspace.yaml](pnpm-workspace.yaml) and regenerated [pnpm-lock.yaml](pnpm-lock.yaml) (`0` references to `0.25.12` remain; resolves Hostinger's withdrawn `GHSA-gv7w-rqvm-qjhr` alert).
- `src/core/crypto/provider.ts`: Updated for **`@types/node@26.6.12`** + **`typescript@6.0.3`** compatibility (`GeneratedKeyPair` structural type).
- `pnpm check:docs`: All **23 direct production dependencies** verified AGPL-3.0 compatible (`MIT: 17`, `Apache-2.0: 4`, `BSD-2-Clause: 1`, `ISC: 1`).
- CI gates: `pnpm audit --audit-level=high`, `pnpm check:docs`, `git diff --exit-code src/db/embedded-migrations.ts`, CodeQL, Gitleaks, Trivy FS (`vuln,misconfig,secret`, `HIGH,CRITICAL`), Trivy Container Image pre-push scan, Cosign keyless digest signing, `provenance: mode=max`, and CycloneDX SBOM from the signed digest.
- **Note:** `pnpm peers check` reports pre-existing `eslint@10.17.0` peer warnings from `eslint-config-next`'s transitive plugins (left unchanged as `pnpm lint` passes cleanly).

## 7. Automated Testing & Verification Results

Executed directly on this branch after all fixes:
- `pnpm audit --audit-level=high` — **PASS** (`No known vulnerabilities found`)
- `pnpm typecheck` — **PASS** (0 errors under TypeScript 6.0.3 & `@types/node@26.6.12`)
- `pnpm lint` — **PASS** (0 errors, 0 warnings)
- `pnpm check:docs` — **PASS** (25 required files, 20 Markdown docs, 23 prod deps compatible)
- `pnpm test:unit` — **PASS** (5 files, **42/42 tests**, incl. 14 security regression guards in [tests/unit/security-regressions.test.ts](tests/unit/security-regressions.test.ts))
- `pnpm test:integration` (MySQL 8.4 `:3306`) — **PASS** (2 files, **9/9 tests**)
- `pnpm test:integration` (MariaDB 10.11 `:3307`) — **PASS** (2 files, **9/9 tests**)
- `pnpm build` (with local build-time env vars) — **PASS** (41/41 routes, `public/sw.js` minified, `public/sw.js.map` absent: `SW_MAP_ABSENT_OK`, `embedded-migrations.ts` clean)
- `docker compose` CLI unavailable in local shell — YAML syntax & prod `:?` guards reviewed manually (live Compose runtime check pending).

## 8. OWASP ASVS 5.0.0 Verification Matrix

| ASVS Chapter | Key Controls Verified | Primary Evidence | Test / Check Status |
|---|---|---|---|
| **V1** Encoding & Sanitization | Zero `dangerouslySetInnerHTML`/`eval`, safe CSV formula neutralization, late CSV HTML/SVG rejection, escaped JSON/URLs | `src/lib/csv.ts`, `src/core/security/upload-validation.ts` | PASS (unit + audit) |
| **V2** Validation & Business Logic | Zod `.strict()` schemas, `DECIMAL` overflow guards, BigInt math, impossible-date rejection, transactional `FOR UPDATE` | `src/modules/**`, `src/lib/decimal.ts`, `src/lib/date-utils.ts` | PASS (unit + integration) |
| **V3** Web Frontend Security | Per-request CSP nonce (`strict-dynamic`, `connect-src 'self'`, `upgrade-insecure-requests`), COOP/CORP, `X-Frame-Options: DENY`, `Permissions-Policy`, non-cached SSR HTML in SW | `src/proxy.ts`, `next.config.ts`, `src/sw/service-worker.ts`, `Caddyfile` | PASS (build + unit) |
| **V4** API & Web Service | Streaming byte limits (`readBytesWithLimit`/`readJsonBodyWithLimit`), rate limits on auth/attachments/cron/integrations, `Cache-Control: no-store, private` | `src/core/security/request-body.ts`, `src/app/api/**` | PASS (unit + integration) |
| **V5** File Handling | Magic-byte validation, UUID keys, ancestor `realpath` + `lstat` symlink checks, mandatory signed `?token=`, `attachment` + `nosniff`, pre-write quota lock | `src/core/storage/index.ts`, `src/app/api/attachments/**` | PASS (unit + audit) |
| **V6** Authentication | `disableSignUp: true`, Argon2id (m=19 MiB, t=2, p=1), 12-char min password policy, TOTP 2FA + backup-code challenge, persistent rate limit on `/api/auth/*`, placeholder-secret rejection | `src/lib/auth.ts`, `src/app/login/page.tsx`, `src/lib/env.ts` | PASS (unit + typecheck) |
| **V7** Session Management | Opaque `httpOnly`/`sameSite: lax`/HTTPS cookies, 7d expiry / 24h refresh, `cookieCache: false`, expired session pruning, logout clears SW caches + IDB | `src/lib/auth.ts`, `src/app/api/cron/audit-checkpoint/route.ts` | PASS (code review + build) |
| **V8** Authorization | All 66 Server Actions enforce `requireActionContext`/`requirePlatformAdminAction`, `portal_client` blocked on attachments & party-scoped in portal/PDF/print, Better Auth org mutation endpoints blocked | `src/app/api/auth/[...all]/route.ts`, `src/app/api/attachments/**`, `src/app/print/**` | PASS (unit + integration) |
| **V9** Self-Contained Tokens | HMAC-SHA256 user+tenant-bound download tokens (HKDF-derived key, constant-time compare), SHA3-256 hashed 192-bit device keys | `src/core/security/upload-validation.ts`, `src/core/security/integration-auth.ts` | PASS (unit) |
| **V10** OAuth & OIDC | N/A — local Better Auth credentials + TOTP only (no external OAuth providers enabled) | `src/lib/auth.ts` | N/A (documented) |
| **V11** Cryptography | Dual-provider FIPS 203/204/205 (X25519+ML-KEM-768, Ed25519+ML-DSA-65, SLH-DSA), AES-256-GCM + AAD, transactional DEK rotation, boot self-test | `src/core/crypto/**`, `CRYPTOGRAPHY.md` | PASS (unit cross-interop) |
| **V12** Secure Communication | TLS 1.3 + `X25519MLKEM768` in Caddy/Nginx, HSTS preload, `DB_SSL_REJECT_UNAUTHORIZED=false` rejected in prod, HTTPS enforced in non-local watchers | `docker/caddy/Caddyfile`, `docker/nginx/nginx.conf`, `scripts/*.ts` | Local config PASS; live TLS unverified |
| **V13** Configuration | Fail-closed prod env validation at boot, Compose `:?` prod guards, `internal: true` DB network, root-owned `/app`, `read_only`, `cap_drop: [ALL]`, `.gitignore` `.env*` | `src/instrumentation.ts`, `Dockerfile`, `docker-compose.yml`, `.gitignore` | PASS (unit + review); live Compose pending |
| **V14** Data Protection | Minimal PII in logs + expanded Pino redaction, `integrationTokenHash` stripped from RSC/audit/exports, routine retention pruning (sessions, verifications, idempotency, webhook deliveries) | `src/lib/logger.ts`, `src/core/config/tenant-blueprint.ts`, `audit-checkpoint/route.ts` | PASS (unit + review) |
| **V15** Secure Coding & Architecture | `pnpm audit`, CodeQL, Gitleaks, Trivy FS + Image, SBOM from signed digest, `persist-credentials: false`, job-scoped perms, `docker` Dependabot | `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `.github/dependabot.yml` | Local checks PASS; live GH run pending |
| **V16** Logging & Error Handling | Generic error boundaries + digest only, structured redacted Pino logs, tamper-evident hash-chained audit logs, `GET_LOCK` on pinned connection | `src/app/error.tsx`, `src/core/audit/chain.ts`, `daily-reminders/route.ts` | PASS (unit + review) |
| **V17** WebRTC | N/A — no WebRTC components in OBAF | Repository-wide | N/A (excluded) |

## 9. Remaining Risks, Limitations & Recommended Ongoing Practices

1. **GitHub Actions SHA pinning & base-image digests:** Third-party actions other than `aquasecurity/trivy-action` still track major tags (e.g., `@v7`, `@v4`, `@v0`), and Docker base images (`node:24-bookworm-slim`, `mysql:8.4`, `mariadb:10.11`, `caddy:2.11-alpine`) are not yet pinned by verified `@sha256:` digests. Resolve via `pinact`/Dependabot PRs once merged.
2. **External / live checks not runnable locally:** Live GitHub Actions runs (CodeQL, Gitleaks, Trivy image scan, Cosign), production `X25519MLKEM768` TLS verification (`./scripts/verify-pqc-tls.sh`), automated DAST baseline (e.g., OWASP ZAP against a staging URL), and PR #6 Gitleaks history squash on `initial_fixes` (if still open).
3. **Database TLS & least-privilege accounts:** Enable `DB_SSL=true` in production Compose with managed/TLS MySQL certs, split DDL migration credentials from a DML-only runtime app user, and encrypt backups at rest (`age`/`gpg`/KMS).
4. **Operational placeholders & monitoring:** Replace `[INSERT PRIVATE SECURITY EMAIL]` in `SECURITY.md`, configure alerting for repeated 401/403/429 spikes and failed `audit-checkpoint` runs, and rotate `SEED_ADMIN_PASSWORD`, `BETTER_AUTH_SECRET`, and `OBAF_MASTER_KEY_HEX` per documented procedures in `SECURITY.md` and `CRYPTOGRAPHY.md`.
5. **Independent penetration testing:** Schedule an authorized external penetration test before handling high-value regulated production workloads.
