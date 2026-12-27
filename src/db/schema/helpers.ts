import { sql } from "drizzle-orm";
import { datetime, varchar } from "drizzle-orm/mysql-core";

/**
 * Shared MariaDB 10.11+ & MySQL 8.4 LTS portable column helpers.
 * - Uses DATETIME(3) UTC (avoids MariaDB TIMESTAMP Y2038 limit).
 * - Never wraps CURRENT_TIMESTAMP(3) in parens (required for MariaDB portability).
 * - Never places SQL DEFAULT values on TEXT or JSON columns.
 */
export function idCol(name = "id") {
  return varchar(name, { length: 36 });
}

export function tenantIdCol(name = "tenant_id") {
  return varchar(name, { length: 36 }).notNull();
}

export function createdAtCol(name = "created_at") {
  return datetime(name, { mode: "date", fsp: 3 })
    .notNull()
    .default(sql`CURRENT_TIMESTAMP(3)`);
}

export function updatedAtCol(name = "updated_at") {
  return datetime(name, { mode: "date", fsp: 3 })
    .notNull()
    .default(sql`CURRENT_TIMESTAMP(3)`);
}

export function nullableDatetimeCol(name: string) {
  return datetime(name, { mode: "date", fsp: 3 });
}
