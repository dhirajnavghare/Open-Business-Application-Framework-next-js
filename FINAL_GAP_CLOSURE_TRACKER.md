# FINAL GAP CLOSURE TRACKER — OBAF (`@obaf/platform`)

**Branch:** `security`  
**Date:** 2026-12-29  
**Method:** Independent 3-agent skeptical second-pass audit (Backend/Logic, UI/UX/A11y, QA/Perf/Docs) followed by root-cause fixes, real Server Action & dual-DB integration tests, Next.js production build, and live Playwright E2E verification.

## Gap Inventory & Status

| ID | Severity | Area | Confirmed Gap | Status |
|---|---|---|---|---|
| G01 | HIGH | `booking_units` | `confirmUnitHoldAction` threw inside `db.transaction`, rolling back its own `EXPIRED`/`AVAILABLE` updates; missed `emitHook("booking.confirmed")` | COMPLETE (verified on MySQL 8.4 + MariaDB 10.11) |
| G02 | HIGH | `billing` + `inventory` + `logistics` | `cancelInvoiceAction` did not restore `INVOICE_DEDUCT` stock batches, clear `modLogisticsLrs.invoiceId`/`BILLED` status, or enforce explicit `DRAFT`/`FINALIZED` allow-list | COMPLETE (verified on MySQL 8.4 + MariaDB 10.11) |
| G03 | HIGH | `billing` + `sequences` | Shared `INVOICE` series corrupted prefix between `INV/...` and `FRT/...` | COMPLETE (`FREIGHT_INVOICE: "FRT"` series; verified in DB tests) |
| G04 | HIGH | `billing` + `logistics` | `pod.verified` auto-drafted freight invoice on `PAID`/`TO_PAY` LRs, missed `invoice.created` audit log, and `finalizeInvoiceInsideTx` never transitioned LR → `BILLED` | COMPLETE (TBB-only, `NON_GST` review note, audit log; verified in DB tests) |
| G05 | HIGH | Concurrency | AB-BA lock-order deadlock risk (`tenants` row lock vs child table locks in `inventory`, `billing`, `logistics`, `booking_units`, `verticals`) | COMPLETE (canonical `tenants` `FOR UPDATE` lock order enforced) |
| G06 | HIGH | `logistics` | `verifyPodAction` validated `signatureDataUrl` then discarded it; UI bypassed `requirePodSignature` | COMPLETE (persisted + UI file input; verified in DB tests) |
| G07 | HIGH | Print & PDF | Cancelled invoices & LRs lacked `CANCELLED` watermark/banner and still rendered UPI QR + `"Quantum-Safe Verified"`; unsigned drafts showed verified seal; A4 PDF omitted `data.mandi`; `/print` ignored `enableThermal80mm` | COMPLETE (unit PDF buffer tests + typecheck/build verified) |
| G08 | HIGH | `logistics` UI | `cancelLrAction` had zero UI button; `CANCELLED` missing from filter, styled blue `info`, and showed `"Confirm Delivery"` | COMPLETE (wired `ConfirmDialog` + reason, filter, muted badge) |
| G09 | HIGH | `clinic_ipd` UI | WhatsApp share sent `"report ready"` on `PENDING` labs & marked `SHARED` even if popup blocked | COMPLETE (restricted to `REPORT_READY`, popup check, manual `"Mark Sent"`, `step="0.01"`) |
| G10 | HIGH | `billing` UI | KPI cards summed `CANCELLED`/`DRAFT` invoices; cancel dialog lacked reason input; form not reset on save; `COMPOSITION` offered `TAX_INVOICE`; `BILL_OF_SUPPLY` charged GST; `PATTI`/`mandi` uncoupled | COMPLETE (root-cause UI + schema fixes; stray `.refine()` bug caught & fixed) |
| G11 | HIGH | `verticals` UI | `device-key-card.tsx` rotated live device key without `ConfirmDialog` | COMPLETE (`ConfirmDialog` added before rotating existing key) |
| G12 | HIGH | `platform-admin` UI | `provision-tenant-form.tsx` placeholder said `"At least 8 characters"` for `minLength={12}` | COMPLETE (`"At least 12 characters"` + `maxLength={128}`) |
| G13 | HIGH | `inventory` + `portal` | `inventory/page.tsx` omitted `parties` prop so GRNs had `partyId=NULL`; UTC vs IST expiry; silent short-deduction when `allowNegativeStock: true` | COMPLETE (passed `parties`, switched to `todayIsoIst()`, shortfall deduction verified on dual DB) |
| G14 | HIGH | Perf / N+1 / Limits | N+1 queries in `daily-reminders`, `createInvoiceAction`, `createManifestAction`; unbounded `SELECT` across 9 vertical pages + admin/core queries | COMPLETE (batched `inArray` queries + `.limit(100)` / `.limit(200)` / `.limit(250)` caps) |
| G15 | HIGH | Docs Parity | Stale 8-char password in 3 docs; `docs/API.md` called `?token=` optional & omitted pruning/rate ceilings; `TROUBLESHOOTING.md` `/api/health`; `ARCHITECTURE.md` `runCryptoBootSelfTest`; `ROADMAP.md` preset sum; `.env.example` gaps | COMPLETE (`pnpm check:docs` passes) |
| G16 | HIGH | Testing | `modules-lifecycle.test.ts` had stale grep assertion; lacked behavioral DB tests for `cancelInvoiceAction`, `confirmUnitHoldAction`, `cancelLrAction`, `lab-watcher` `SHARED` preservation, `events` return state | COMPLETE (`tests/unit/gap-closure.test.ts` + `tests/integration/gap-closure-lifecycle.test.ts` passing on MySQL 8.4 & MariaDB 10.11 + live E2E) |
| G17 | MEDIUM | `verticals` API/Logic | `lab-watcher` regressed `SHARED` → `REPORT_READY` (and hardcoded response status); `events` flipped booking `RETURNED` on first item; `solar` used UTC date; `mill` avg yield unweighted; `gate` checkout lacked `ConfirmDialog`; `events` overlap missed multi-day ranges | COMPLETE (DB + E2E verified) |
| G18 | MEDIUM | `core/admin` | `updateModuleConfigAction` non-tx race with `rotateDeviceKeyAction`; `updateTenantQuotasAction` non-tx; audit logged on 0 affected rows; `exportTenantBlueprintAction` leaked `integrationTokenPrefix` | COMPLETE (tx-wrapped + row checks + verified hash preservation) |
| G19 | MEDIUM | MySQL 1062 Handling | Unhandled duplicate-key errors across catalog SKU, godown code, vehicle reg, custom field key, domain, lab sample code | COMPLETE (`src/lib/db-errors.ts` `isDuplicateKeyError()` verified on live MySQL/MariaDB) |
| G20 | MEDIUM | `whatsapp_recovery` | Raw epoch ms aging vs IST calendar days; `"0 days overdue"` on future bills | COMPLETE (IST calendar-day diff + EN/MR/HI wording; unit tested) |
| G21 | MEDIUM | UI/A11y/Validation | Missing `scope="col"` on `TableHead` & print `<th>`; missing `<h1>` on 4 standalone pages; `unit` occupied panel & SVG `focus-visible`; `portal` raw enums & small touch targets; float totals in vertical workspaces; offline queue head-of-line block; HTML5 `min`/`max`/`step` mismatches; `/module-disabled` link hidden for non-admins; Next.js 16.5 `Date.now()` prerender error on `/verify/[docId]`; HTTP local-prod `upgrade-insecure-requests` / HSTS in `src/proxy.ts` | COMPLETE (verified via live Playwright E2E with 0 console/page errors & clean server log) |
| G22 | MEDIUM | `logistics` UI | Hardcoded `hamali`/`docketCharge`, manifest vehicle + LR picker, editable cash reconciliation amount, POD phone/remarks/signature inputs | COMPLETE |
| G23 | LOW | Dead Code & Cleanup | Unused `client_portal/hooks.ts`, `whatsapp_recovery/hooks.ts`, `client_portal/actions.ts` `pingPortalSessionAction`, stale comment in `seed.ts:41`, `tenant-governance-panel` download revoke delay | COMPLETE |

## Verification Evidence (`2026-12-29`)
- `pnpm audit --audit-level=high` — **PASS** (`No known vulnerabilities found`)
- `pnpm check:docs` — **PASS** (25 required files, 23 Markdown docs checked, 23 prod deps verified)
- `pnpm typecheck` — **PASS** (0 errors)
- `pnpm lint` — **PASS** (0 errors, 0 warnings)
- `pnpm test:unit` — **PASS** (8 files, **55/55 tests**)
- `pnpm test:integration` on **MySQL 8.4 (`:3306`)** — **PASS** (`pnpm db:migrate` OK, 3 files, **17/17 tests**)
- `pnpm test:integration` on **MariaDB 10.11 (`:3307`)** — **PASS** (`pnpm db:migrate` OK, 3 files, **17/17 tests**)
- `pnpm build` — **PASS** (`41/41` routes, `SW_MAP_ABSENT_OK`, `EMBEDDED_MIGRATIONS_CLEAN`)
- `PLAYWRIGHT_BASE_URL=http://127.0.0.1:3020 pnpm test:e2e` — **PASS** (**2/2 suites, 14.3s**, 0 page errors, 0 console errors, `SERVER_LOG_CLEAN`)

## Deferred / External Scope (Documented Transparently)
- **G24 (Now Closed via `W06`):** Admin UI for creating/pausing/revoking `modPortalAccessLinks` portal-client onboarding accounts shipped in `src/core/admin/portal-access-actions.ts` and `src/components/admin/tenant-governance-panel.tsx` (verified via E2E).
- **Additional DB cleanup/lookup indexes (Now Closed via `W07`):** All 8 indexes shipped in `drizzle/migrations/0002_performance_indexes.sql` and verified live in `information_schema.STATISTICS` on both MySQL 8.4 and MariaDB 10.11.
- **Custom field UI rendering (Deferred):** Dynamic rendering of admin-defined custom fields inside invoice/LR/unit forms.
- **External checks (Blocked outside local environment):** Live GitHub Actions/CodeQL/Trivy/Cosign runs, production `X25519MLKEM768` TLS verification, optional Meta WhatsApp API credentials, and `[INSERT ...]` contact placeholders in `SECURITY.md`, `CODE_OF_CONDUCT.md`, and `SUPPORT.md`.
