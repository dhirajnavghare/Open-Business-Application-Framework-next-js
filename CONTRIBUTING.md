# Contributing to OBAF

We welcome Apache-2.0 contributions!

## Adding a New Feature Module
```bash
pnpm create:module my_module
```
Every module MUST live under `src/modules/<key>/` with:
`manifest.ts`, `schema.ts` (`mod_<key>_*`), `config.ts`, `queries.ts`, `hooks.ts`, `actions.ts`, and `components/*`.

## Portability Rules (Mandatory)
- Every SQL table must work on **both MariaDB 10.11+ and MySQL 8.4 LTS** (`utf8mb4_unicode_ci`).
- Never set SQL `DEFAULT` values on `TEXT` or `JSON` columns.
- Keep FK constraint names ≤ 64 characters.
- Never add Chromium/Playwright or Redis to production `dependencies`.
- Every Server Action / Route Handler must call `requireActionContext(...)` at line 1 and scope every query by `tenantId`.

## Verification Before PR
```bash
pnpm typecheck && pnpm lint && pnpm test:unit && pnpm build
```
