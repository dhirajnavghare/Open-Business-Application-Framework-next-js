# PROJECT COMPLETION TRACKER — OBAF (`@obaf/platform`)

**Branch:** `security` (`8b1fe39` + current uncommitted module fixes)  
**Date:** 2026-12-29  
**Execution Rule:** Strict sequential module-by-module audit, fix, verification, and tracking (`M01 → M25`).

## Status Legend
`NOT STARTED` · `RESEARCHING` · `IN PROGRESS` · `IMPLEMENTATION COMPLETE` · `TESTING` · `BLOCKED` · `COMPLETE`

> **Verification Update (2026-12-29 — Final Gap Closure Complete):** Local Docker (`colima`) started cleanly with **MySQL 8.4 (`:3306`)** and **MariaDB 10.11 (`:3307`)**. All 25 modules (`M01–M25`) and confirmed gaps (`G01–G23`) passed `pnpm audit --audit-level=high`, `pnpm check:docs`, `pnpm typecheck`, `pnpm lint`, **55/55 unit tests**, **17/17 integration tests on MySQL 8.4**, **17/17 integration tests on MariaDB 10.11**, **Next.js production build (41/41 routes)**, and **2/2 Playwright E2E suites** against a live production server with zero console/page/server errors. See `FINAL_GAP_CLOSURE_TRACKER.md` for deferred (`G24`, custom-field UI, optional pruning indexes) and external items.

## Master Module Inventory (25 Modules)

| ID | Module | Primary Paths / Routes | Status | Evidence / Fixes Applied |
|---|---|---|---|---|
| M01 | Core Config, Env & Shared Libs | `src/lib/*`, `src/core/config/*`, `src/instrumentation.ts`, `next.config.ts` | COMPLETE | Fixed IST timezone bug in `getIndianFinancialYear()` (April 1 midnight–05:30 IST rollover) & control-char filter in `safeRedirectPath()`; added `tests/unit/m01-core-libs.test.ts` (4/4 pass incl. 41+ preset integrity check) |
| M02 | Database Layer, Migrations & Bootstrap | `src/db/*`, `drizzle/*`, `scripts/embed-migrations.ts` | COMPLETE | Verified 0 MariaDB/MySQL portability issues in both SQL migrations; updated preset `onDuplicateKeyUpdate` sync in `src/db/auto-bootstrap.ts` & `src/db/seed.ts`; `embedded-migrations.ts` drift clean |
| M03 | Post-Quantum Cryptography & Key Management | `src/core/crypto/*`, `scripts/rotate-keys.ts` | COMPLETE | Wrapped `verifyHybrid()` and `verifySlhAnchor()` in malformed-base64 safe `try/catch`; verified 6/6 PQC interop/self-tests + malformed-envelope regression test |
| M04 | Identity, Auth, Sessions & 2FA | `src/lib/auth*.ts`, `src/app/api/auth/*`, `src/app/login`, `src/app/account`, `src/components/account/*` | COMPLETE | Added self-service **Change Password** card (12-char min, revokes other sessions) & `autoComplete` on `/account`; verified 2FA login challenge & org mutation route blocks |
| M05 | Security Gateway, Rate Limit, SSRF & Attachments | `src/proxy.ts`, `src/core/security/*`, `src/core/storage/*`, `src/app/api/attachments/*`, `src/app/api/health` | COMPLETE | Hardened shared-bucket DoS ceilings in `cron-auth.ts` (`180/min` untrusted) and `integration-auth.ts` (`240/min` untrusted + `60/min` per-tenant); 14/14 security regression tests pass |
| M06 | Audit Chain, Webhooks, Hooks, Sequences & Custom Fields | `src/core/audit/*`, `src/core/webhooks/*`, `src/core/hooks/*`, `src/core/sequences/*`, `src/core/custom-fields/*`, `src/app/api/cron/audit-checkpoint` | COMPLETE | Verified in-tx DB active-module hook filtering, canonical parent-row locked sequences (now IST FY), strict custom-field Zod, filtered checkpoint hash map, DNS-pinned webhooks with wall-clock timeout, retention pruning |
| M07 | Platform Admin Control Plane & Governance | `src/core/admin/*`, `src/app/platform-admin/**`, `src/components/admin/*` | COMPLETE | Aligned `provisionTenantAction` + `provision-tenant-form.tsx` password minimum to 12 chars; fixed `updateModuleConfigAction` to strip incoming & preserve existing `integrationTokenHash`/`integrationTokenPrefix` |
| M08 | UI Shell, Design System, PWA, Offline Queue & Public Pages | `src/components/ui/*`, `src/components/shell/*`, `src/app/*` core pages, `src/sw/*`, `scripts/build-sw.ts`, `src/lib/offline-queue.ts` | COMPLETE | Aligned `/dashboard` module icons with sidebar manifests; verified SW `NetworkOnly` nav, nonce safety, logout cache/IDB wipe, and `public/sw.js.map` omitted |
| M09 | PDF Engine, Print Views & Public Verification | `src/core/pdf/*`, `src/app/api/pdf/*`, `src/app/print/*`, `src/app/verify/*` | COMPLETE | Raised `/verify` `anon` shared-bucket ceiling to `240/min` & switched wrapper to semantic `<main>`; verified Print/PDF portal & `enableThermal80mm` policy parity |
| M10 | Billing & Mandi Patti (`billing`) | `src/modules/billing/*`, `src/app/billing/**` | COMPLETE | `cancelInvoiceAction` restores `INVOICE_DEDUCT` stock, reverts linked LR `BILLED→POD_VERIFIED`, reverses ledger & revokes PQC seal; IST quota boundary; `FREIGHT_INVOICE` series; KPI/form/CSV fixes; verified on MySQL 8.4 + MariaDB 10.11 + E2E |
| M11 | Inventory, Godowns & Batches (`inventory`) | `src/modules/inventory/*`, `src/app/inventory/**` | COMPLETE | `todayIsoIst()` expiry checks, `allowNegativeStock` full shortfall deduction, Brand Principal `partyId` selector on GRN, dispatch dialog, `1062` guard, CSV input reset; verified on MySQL 8.4 + MariaDB 10.11 + E2E |
| M12 | Spaces & Booking Units (`booking_units`) | `src/modules/booking_units/*`, `src/app/units/**` | COMPLETE | `confirmUnitHoldAction` commits expired hold cleanup before throwing & emits `booking.confirmed`; occupied panel, Confirm/Release controls, SVG `focus-visible`; verified on MySQL 8.4 + MariaDB 10.11 |
| M13 | Logistics, LR/Bilty, PTL Manifests & POD (`logistics_lr`) | `src/modules/logistics_lr/*`, `src/app/logistics/**` | COMPLETE | `cancelLrAction` wired with `ConfirmDialog` & reason, `CANCELLED` filter/badge, `signatureDataUrl` persisted, editable hamali/docket/cash reconcile, vehicle+LR picker, network-only offline queue + discard; verified on MySQL 8.4 + MariaDB 10.11 |
| M14 | WhatsApp Recovery & Daily Cron (`whatsapp_recovery`) | `src/modules/whatsapp_recovery/*`, `src/app/recovery/**`, `src/app/api/cron/daily-reminders` | COMPLETE | Audited server-derived reminder fields (zero phishing relay), bounded Devanagari UPI link, hardcoded Meta API host, pinned `GET_LOCK` cron & IST day dedupe |
| M15 | External Client Portal (`client_portal`) | `src/modules/client_portal/*`, `src/app/portal/**` | COMPLETE | Audited strict `portalScope.partyId`, active parent module & policy flag gating, non-`DRAFT` invoice isolation |
| M16 | Freight Broker Dalali & Fleet P&L (`vertical_dalali`) | `src/modules/verticals/*` (broker/fleet), `src/app/broker/**` | COMPLETE | Audited `createBrokerLoadAction`/`settleBrokerLoadAction`, `createFleetTripAction`/`reconcileFleetTripAction`, FK scoping, `assertMoneyFitsDecimal12`, status guards |
| M17 | Warehouse Gate-In & Dock-TAT (`warehouse_gate`) | `src/modules/verticals/*` (gate), `src/app/gate/**` | COMPLETE | Audited `gateCheckInAction`/`gateCheckOutAction`, `computeGateDetention`, row locks & status checks |
| M18 | RMC & Building Material Chalans (`rmc_supply`) | `src/modules/verticals/*` (rmc), `src/app/rmc/**` | COMPLETE | Audited `createRmcChalanAction`/`confirmRmcDeliveryAction`, `partyId` tenant scoping, `assertMoneyFitsDecimal12`, status checks |
| M19 | Nursing Home IPD, OT, TPA & Lab Watcher (`clinic_ipd`) | `src/modules/verticals/*` (ipd/lab), `src/app/ipd/**`, `/api/integrations/lab-watcher`, `scripts/lab-watcher.ts` | COMPLETE | Audited IPD/TPA/lab actions, device-key rotation, bounded JSON ingest, watcher HTTPS/symlink/backoff hardening |
| M20 | Tent House, Decor & Catering Events (`events_catering`) | `src/modules/verticals/*` (events), `src/app/events/**` | COMPLETE | Audited parent-booking-first lock order, `returnDate >= eventDate`, `qtyReturned + qtyDamaged <= qtyIssued`, settled guards |
| M21 | 20L Water Jar & Tanker Deposit Routes (`route_deposits`) | `src/modules/verticals/*` (jars), `src/app/jars/**` | COMPLETE | Added zero-movement guard (`jarsDelivered === 0 && emptiesReturned === 0`) in `logJarMovementAction`; audited balance/overflow caps |
| M22 | Solar EPC Pipeline & MSEDCL Net-Metering (`solar_pipeline`) | `src/modules/verticals/*` (solar), `src/app/solar/**` | COMPLETE | Audited stage enum transitions, `isoDateSchema` validation & audit logs |
| M23 | Agro Mill Yield & Weighbridge Bridge (`agro_mill`) | `src/modules/verticals/*` (mill), `src/app/mill/**`, `/api/integrations/weighbridge`, `scripts/weighbridge-bridge.ts` | COMPLETE | Audited `computeMillYield` BigInt guards, bounded weighbridge ingest & hardened companion script |
| M24 | Jewellery Karigar Fine-Weight & Gold Schemes (`jewellery_ledger`) | `src/modules/verticals/*` (jewellery), `src/app/jewellery/**` | COMPLETE | Aligned `computeFineWeightG` input to stored 3-decimal `purityPct` so DB purity & fine weight reconcile exactly; audited scheme maturity lock |
| M25 | Tooling, Infrastructure, CI/CD & Documentation | `scripts/*`, `Dockerfile`, `docker-compose.yml`, `docker/**`, `.github/**`, `docs/**`, root `*.md`, `public/llms.txt` | COMPLETE | `pnpm check:docs` passes (25 required files, 22 Markdown docs, 23 prod deps compatible); `pnpm audit --audit-level=high` reports 0 vulns; `pnpm build` clean |

## Verification Evidence (`2026-12-29` Final)
- `pnpm audit --audit-level=high` — **PASS** (`No known vulnerabilities found`)
- `pnpm check:docs` — **PASS** (`25 required files, 23 Markdown docs checked, 23 prod deps compatible`)
- `pnpm typecheck` — **PASS** (0 errors)
- `pnpm lint` — **PASS** (0 errors, 0 warnings)
- `pnpm test:unit` — **PASS** (8 files, **55/55 tests**)
- `pnpm test:integration` on **MySQL 8.4 (`:3306`)** — **PASS** (`pnpm db:migrate` OK, 3 files, **17/17 tests**)
- `pnpm test:integration` on **MariaDB 10.11 (`:3307`)** — **PASS** (`pnpm db:migrate` OK, 3 files, **17/17 tests**)
- `pnpm build` (with local build-time env vars) — **PASS** (`41/41` routes, `public/sw.js` minified, `SW_MAP_ABSENT_OK`, `git diff --exit-code src/db/embedded-migrations.ts` clean)
- `PLAYWRIGHT_BASE_URL=http://127.0.0.1:3020 pnpm test:e2e` — **PASS** (**2/2 suites**, 0 page errors, 0 console errors, `SERVER_LOG_CLEAN`)

## Remaining Deferred / External Items
1. **External / deployment checks:** Live GitHub Actions CI/CodeQL/Trivy/Cosign run, `docker compose --profile prod up` on a Docker host, live `X25519MLKEM768` edge TLS check, optional WhatsApp Meta API credentials, and `[INSERT ...]` contact placeholders in `SECURITY.md`, `CODE_OF_CONDUCT.md`, and `SUPPORT.md`.
2. **Deferred enhancements:** `G24` portal-client onboarding UI (`modPortalAccessLinks`), dynamic custom-field UI rendering in entity forms, and 8 optional cleanup/lookup DB indexes (see `FINAL_GAP_CLOSURE_TRACKER.md`).
