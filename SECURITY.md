# Security Policy & Threat Model

OBAF aligns with **OWASP ASVS 5.0** and applies defense-in-depth across authentication, tenant isolation, cryptography, file handling, and outbound integrations.

## Supported Versions
| Version | Security Updates |
|---|---|
| `main` / `1.x` | Supported |
| Older snapshots | Upgrade to latest `main` |

## Four-Gate Isolation Model
1. **Gate 1 — Dynamic Workspace Shell:** Renders only enabled tenant modules & role-permitted navigation.
2. **Gate 2 — Edge Proxy (`src/proxy.ts`):** Per-request cryptographic CSP nonce, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `no-store` cache headers on private routes, and `single_tenant` lock enforcement. Strips spoofed `x-obaf-tenant-id` outside `single_tenant` mode.
3. **Gate 3 — Module Layout Guard (`requireModule`):** Every module layout & page verifies active session, live `tenants.status === "ACTIVE"`, live tenant membership, and DB module enablement.
4. **Gate 4 — Mandatory DAL Guard (`requireActionContext`):** Every Server Action & Route Handler enforces auth, tenant membership, RBAC, DB/LRU sliding-window rate limits, live module state, and explicit `tenant_id` scoping on every Drizzle query.

## Threat Model Summary
| Asset / Boundary | Threat | Mitigation |
|---|---|---|
| Tenant data | Cross-tenant IDOR / accidental omission | Mandatory `tenantId` filters, `AAD`-bound AES-256-GCM ciphertexts, cross-tenant integration tests |
| Server Actions | Direct calls to internal exported helpers | Privileged helpers (`reserveUnitAtomically`, `dispatchReminderRecord`, `listTenantGovernanceData`) live outside `"use server"` files |
| Custom domains | Host-header tenant hijacking | `resolveTenantIdByDomain` strictly requires `verifiedAt IS NOT NULL` |
| Edge PC bridges | Secret sprawl across lab/weighbridge PCs | SHA3-256-hashed, per-tenant, module-scoped device keys; global `CRON_SECRET` never accepted on `/api/integrations/*` |
| Outbound webhooks | SSRF & DNS rebinding | Private/mapped IPv4/IPv6 blocking + DNS-pinned sockets (`opts.all` Happy Eyeballs safe) + manual redirects |
| File uploads & CSV | Malware polyglots, path traversal, symlink escape, formula injection | Magic-byte MIME validation, randomized keys, parent & target `realpath` checks, live membership checks even with `?token=`, RFC-4180 parser (`Object.create(null)`), formula-prefix escaping |
| Rate limits & audit IP | Spoofed `X-Forwarded-For` / `X-Real-IP` | Shared `getTrustedClientIp()` strictly gated on `TRUST_PROXY_HEADERS=true` |
| Concurrency & math | Double-booking, quota races, decimal overflow | InnoDB `FOR UPDATE` row locks, consistent lock ordering, BigInt fixed-point decimal helpers, `DECIMAL(12,2)` / `DECIMAL(7,2)` bounds |
| Auth & cookies | Credential stuffing, cookie bloat, replay | Public signup disabled, Argon2id hashing, opaque CSPRNG session tokens, optional TOTP 2FA with QR setup & backup codes |

## Reporting a Vulnerability
**Do NOT open a public GitHub issue for security vulnerabilities.**

Please report privately via:
1. **GitHub Security Advisories** (preferred): [Report a vulnerability](https://github.com/dhirajnavghare/Open-Business-Application-Framework-next-js/security/advisories/new)
2. **Private maintainer contact:** `[INSERT PRIVATE SECURITY EMAIL]`

Please include reproduction steps, affected route/module, and potential impact. Maintainers will acknowledge receipt on a best-effort basis and coordinate disclosure once a fix is verified.
