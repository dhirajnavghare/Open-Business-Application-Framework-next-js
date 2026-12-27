## Summary
Describe what changed and why.

## Type of Change
- [ ] Bug fix
- [ ] New feature or module (`pnpm create:module`)
- [ ] Security hardening
- [ ] Documentation / Governance
- [ ] Refactor / Performance

## Verification Checklist
- [ ] `pnpm typecheck` passes
- [ ] `pnpm lint` passes (0 errors, 0 warnings)
- [ ] `pnpm test:unit` passes
- [ ] `pnpm test:integration` passes (MySQL 8.4 and/or MariaDB 10.11 if DB code changed)
- [ ] `pnpm build` passes
- [ ] `pnpm check:docs` passes
- [ ] New SQL migrations keep MariaDB 10.11 + MySQL 8.4 compatibility (`utf8mb4_unicode_ci`, zero `TEXT`/`JSON` SQL defaults, FK names ≤ 64 chars)
- [ ] No secrets, credentials, or `.env` files committed
- [ ] Every Server Action / Route Handler enforces `requireActionContext(...)` and explicit `tenantId` scoping
- [ ] License & docs updated where relevant (`AGPL-3.0-only`)

## Screenshots (if UI changed)
Include desktop and mobile (`390px`) screenshots when modifying UI screens.
