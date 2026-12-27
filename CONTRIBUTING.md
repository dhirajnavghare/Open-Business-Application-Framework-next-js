# Contributing to OBAF

Thank you for contributing to **Open Business Application Framework (OBAF)**! We welcome contributions under **`AGPL-3.0-only`**.

## Prerequisites
- Node.js **24 LTS**
- pnpm **12.16+**
- Docker (recommended for testing both MySQL 8.4 and MariaDB 10.11 locally)

## Local Setup
```bash
git clone https://github.com/dhirajnavghare/Open-Business-Application-Framework-next-js.git
cd Open-Business-Application-Framework-next-js
cp .env.example .env
docker compose up -d mysql
pnpm install
pnpm db:migrate
pnpm db:seed
pnpm dev
```

## Contribution Workflow
1. Fork the repository and create a focused branch from `main` (e.g., `feat/my-change` or `fix/issue-123`).
2. Keep pull requests small and focused — avoid mixing unrelated refactors with bug fixes.
3. Follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `security:`, `test:`, `chore:`).
4. Add unit/integration/E2E tests for behavior changes and regression tests for fixed bugs.
5. Run all checks locally before opening your PR:
   ```bash
   pnpm typecheck
   pnpm lint
   pnpm test:unit
   pnpm test:integration
   pnpm build
   pnpm check:docs
   ```

## Adding a New Feature Module
```bash
pnpm create:module my_module
```
Every module lives under `src/modules/<key>/` with: `manifest.ts`, `schema.ts` (`mod_<key>_*`), `config.ts`, `queries.ts`, `hooks.ts`, `actions.ts`, and `components/*`.

## Mandatory Portability & Security Rules
- **Dual DB compatibility:** Every SQL table and migration must work on **both MariaDB 10.11+ and MySQL 8.4 LTS** (`utf8mb4_unicode_ci`).
- **No `TEXT`/`JSON` SQL defaults** — apply defaults in Drizzle/application code.
- **Short FK names** (≤ 64 characters) and explicit indexes on `(tenant_id, ...)`.
- **Money & weights:** `DECIMAL(12,2)` for money, `DECIMAL(12,4)` for weights/quantities, using `src/lib/decimal.ts` BigInt helpers.
- **Zero heavy runtime dependencies:** Never add Chromium/Playwright or Redis to production `dependencies`.
- **Four-gate isolation:** Every Server Action / Route Handler must call `requireActionContext(...)` (or `requirePlatformAdminAction(...)`) and scope every query explicitly by `tenantId`.
- **No unauthenticated exports in `"use server"` files:** Place internal DB helpers in non-`"use server"` `service.ts` / `queries.ts` files.
- **Safe CSV & files:** Use `src/lib/csv.ts` (`parseCsvObjects`, `downloadCsv`) and validate uploads with magic bytes.
- **Never commit secrets or `.env` files** — Gitleaks runs on every PR.

## Code of Conduct
All participants are expected to follow [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
