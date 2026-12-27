# Security Policy (OWASP ASVS 5.0 Alignment)

## Four-Gate Isolation Model
1. **Gate 1 — Dynamic Workspace Shell:** Renders only enabled tenant modules & permitted navigation items.
2. **Gate 2 — Edge Proxy (`src/proxy.ts`):** Per-request cryptographic CSP nonce, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS (production), single-tenant lock enforcement.
3. **Gate 3 — Module Layout Guard (`requireModule`):** Every module layout & page verifies session, tenant membership, and live DB module enablement.
4. **Gate 4 — Mandatory DAL Guard (`requireActionContext`):** Every Server Action & Route Handler enforces auth, tenant membership, RBAC, DB/LRU sliding-window rate limits, live module state, and explicit `tenant_id` query scoping.

## Hardening Controls
- Strict Zod schemas (`.strict()` rejects unexpected keys).
- Magic-byte upload validation + path-traversal blocking + randomized storage keys + HMAC expiring download tokens (`crypto.timingSafeEqual`).
- SSRF IP-range & DNS resolution blocker on outbound webhooks (`redirect: "manual"`).
- `CRON_SECRET` verified using `crypto.timingSafeEqual`.
- Zero `dangerouslySetInnerHTML`, zero raw SQL string interpolation.

## Reporting Vulnerabilities
Please report security findings privately via GitHub Security Advisories or email the maintainers. Do not open public issues for exploitable vulnerabilities.
