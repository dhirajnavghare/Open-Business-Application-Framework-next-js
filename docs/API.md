# OBAF Machine & HTTP API Reference

All API endpoints return JSON (except `/api/pdf/*` and `/api/attachments/[id]` binary downloads) and set `X-Content-Type-Options: nosniff` + `Cache-Control: no-store`.

---

## Health & Authentication

### `GET /api/health`
Public liveness check. Returns minimal payload with zero runtime/version leakage:
```json
{ "status": "ok", "timestamp": "2026-12-27T13:30:00.000Z" }
```

### `ALL /api/auth/[...all]`
Managed by **Better Auth** (sign-in, sign-out, session check, TOTP 2FA setup/verify/disable). Public self-signup is disabled (`disableSignUp: true`); users are provisioned by Platform Admins or Tenant Owners.

---

## Documents & Attachments (Session Auth + 4-Gate Isolation)

### `GET /api/pdf/[type]/[id]?template=...`
Generates pure-JS PDF (`@react-pdf/renderer`, English + Devanagari fonts).
- `type`: `invoice` | `lr`
- `template` (optional for `invoice`): `a4_gst_invoice` | `thermal_80mm` | `a5_bilingual_patti` | `lr_3copy_bilty`
- Auth: Authenticated session + tenant membership + module enabled (`billing` or `logistics_lr`) + portal party ownership check for `portal_client`.

### `GET /api/exports/gstr1?month=YYYY-MM&format=json|csv`
Generates GST-portal-ready GSTR-1 export (`b2b`, `b2cs`, `exempt`, `hsn`, summary, and pre-flight validation warnings) with exact BigInt math, excluding `DRAFT` and `CANCELLED` bills.
- Auth: Requires `finalize` permission on `billing` (`owner`, `admin`, `accountant`, `platform_admin`). Never accessible to `portal_client`.
- Audit & Privacy: Decrypts supplier/buyer GSTIN strictly server-side, logs `billing.gstr1_exported` in `core_audit_logs`, neutralizes CSV formula injection, sets `Cache-Control: no-store, private`. Rate-limited to `20/min` per tenant/user.

### `GET /api/attachments?entityType=<type>&entityId=<uuid>`
Lists attachments for a tenant-scoped entity. Returns `401` if unauthenticated.

### `POST /api/attachments` (`multipart/form-data`)
Uploads a validated file (magic-byte MIME check, randomized storage key, SHA3-256 hash, tenant row-locked storage quota check). Fields: `file`, `entityType`, `entityId`.

### `GET /api/attachments/[id]?token=<hmac>`
Downloads file as `attachment`. Strictly requires a **valid, user-bound HMAC download token** (`?token=`) and always verifies `tenants.status === "ACTIVE"` and live non-portal tenant membership (`403` if missing, expired, or mismatched). Rate-limited to `120/min` per tenant/user.

### `DELETE /api/attachments/[id]`
Deletes file record (with audit log) and removes object from storage. Requires `delete` permission or original uploader inside active tenant.

---

## Scheduled HTTP Cron Jobs (`CRON_SECRET` Bearer Auth, POST-only)

> `GET` returns `405`. Missing/invalid `Authorization: Bearer <CRON_SECRET>` returns `401`. Rate-limited per trusted IP (`30/min`, or `180/min` shared local bucket when `TRUST_PROXY_HEADERS=false`; `429`).

### `POST /api/cron/audit-checkpoint`
Computes and signs a Hybrid `Ed25519 + ML-DSA-65` + `SLH-DSA` checkpoint over the SHA3-256 audit chain for active tenants, and executes routine retention pruning: expired rate-limit windows, expired `session` & `verification` rows, `core_idempotency_keys` older than 7 days, and `core_webhook_deliveries` older than 90 days.

### `POST /api/cron/daily-reminders`
Advisory-locked (`GET_LOCK`), idempotent per `Asia/Kolkata` day. Queues/sends overdue reminders for active tenants with `whatsapp_recovery` enabled and isolates per-invoice failures.

---

## Edge-PC Device Bridge APIs (Per-Tenant Scoped Device Key, POST-only)

> **Never uses `CRON_SECRET`.** Generate a module-scoped key inside `/ipd` or `/mill` (`owner`/`admin`/`platform_admin`). Tenant scope is derived solely from the SHA3-256-hashed Bearer token (`obaf_dev_<tenantId>_<secret>`). Rate-limited at `60/min` per trusted IP (`240/min` shared local bucket when `TRUST_PROXY_HEADERS=false`) plus `60/min` per tenant.

### `POST /api/integrations/lab-watcher` (`clinic_ipd` key)
```json
{
  "sampleCode": "LAB-101",
  "patientName": "Patient Name",
  "patientPhone": "98XXXXXXXX",
  "testPanel": "CBC + Lipid Profile",
  "referringDoctor": "Dr. Kulkarni",
  "billAmount": 1200,
  "referralPct": 15,
  "reportFileName": "LAB-101.pdf"
}
```
Returns `201 { "ok": true, "sampleCode": "LAB-101", "status": "REPORT_READY" }`.

### `POST /api/integrations/weighbridge` (`agro_mill` key)
```json
{
  "commodity": "Tur Dal",
  "weighbridgeTicket": "WB-401",
  "inputWeightKg": 1200,
  "outputWeightKg": 860,
  "byproductWeightKg": 260,
  "notes": "Moisture 11%"
}
```
Rejects `outputWeightKg + byproductWeightKg > inputWeightKg` with `400`. Returns `201 { "ok": true, "id": "...", "runNumber": "MIL/...", "yieldPct": "71.67" }`.

---

## Outbound Webhooks
Signed with `X-OBAF-Sig-PQC` (HMAC-SHA256 + Hybrid Ed25519 + ML-DSA-65). Events: `invoice.finalized`, `payment.recorded`, `pod.verified`, `booking.confirmed`. Targets are SSRF-validated and DNS-pinned before sending.
