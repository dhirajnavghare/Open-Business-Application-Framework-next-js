# ADR-003: MariaDB 10.11+ & MySQL 8.4 LTS Shared-Hosting Portability

- **Status:** Accepted
- **Context:** Hostinger Shared/Cloud Web Hosting provides MariaDB with low thread limits and no Redis or Chromium, whereas VPS/SaaS deployments often run MySQL 8.4 LTS.
- **Decision:** Use `utf8mb4_unicode_ci` exclusively, avoid SQL defaults on `TEXT`/`JSON`, cap FK identifier names ≤ 64 chars, use `DATETIME(3)` UTC, default `DB_POOL_MAX=5`, replace Redis rate limiting with MariaDB+LRU, replace worker daemons with `CRON_SECRET` HTTP endpoints, and render PDFs in pure JS (`@react-pdf/renderer`) with bundled Noto TTF fonts.
- **Consequences:** Identical codebase runs unmodified across shared hosting, KVM VPS Docker, and locked single-tenant installs.
