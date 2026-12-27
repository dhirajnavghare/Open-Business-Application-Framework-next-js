import fs from "node:fs";
import path from "node:path";
import type mysql from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";
import * as schema from "./schema";
import { pool } from "./index";

const LOCK_NAME = "obaf_schema_migrate";
const LOCK_TIMEOUT_SEC = 30;

let migrationPromise: Promise<{ ran: boolean; skippedReason?: string }> | null = null;

/**
 * Applies pending Drizzle SQL migrations idempotently under a session-level
 * MySQL/MariaDB advisory lock (`GET_LOCK`). Runs migrations on the locked
 * connection itself so it works safely even when `DB_POOL_MAX=1`.
 */
export async function runAutoMigrations(options?: {
  force?: boolean;
}): Promise<{ ran: boolean; skippedReason?: string }> {
  const force = Boolean(options?.force);

  if (!force) {
    if (process.env.AUTO_MIGRATE === "false" || process.env.AUTO_MIGRATE === "0") {
      return { ran: false, skippedReason: "AUTO_MIGRATE disabled" };
    }
    if (process.env.NEXT_PHASE === "phase-production-build") {
      return { ran: false, skippedReason: "build phase" };
    }
    if (process.env.NODE_ENV === "test") {
      return { ran: false, skippedReason: "test environment" };
    }
  }

  if (migrationPromise && !force) {
    return migrationPromise;
  }

  const exec = async (): Promise<{ ran: boolean; skippedReason?: string }> => {
    const migrationsFolder = path.resolve(
      /*turbopackIgnore: true*/ process.cwd(),
      "drizzle/migrations",
    );
    if (!fs.existsSync(migrationsFolder)) {
      return { ran: false, skippedReason: `migrations folder not found: ${migrationsFolder}` };
    }

    const conn = await pool.getConnection();
    let lockAcquired = false;
    try {
      const [lockRows] = await conn.query<mysql.RowDataPacket[]>(
        "SELECT GET_LOCK(?, ?) AS locked",
        [LOCK_NAME, LOCK_TIMEOUT_SEC],
      );
      lockAcquired = Number(lockRows[0]?.locked) === 1;
      if (!lockAcquired) {
        throw new Error(`Timed out waiting for migration lock "${LOCK_NAME}".`);
      }

      const lockedDb = drizzle(conn, { schema, mode: "default" });
      await migrate(lockedDb, { migrationsFolder });
      return { ran: true };
    } finally {
      if (lockAcquired) {
        await conn.query("SELECT RELEASE_LOCK(?)", [LOCK_NAME]).catch(() => {});
      }
      conn.release();
    }
  };

  if (force) {
    return exec();
  }
  migrationPromise = exec();
  return migrationPromise;
}
