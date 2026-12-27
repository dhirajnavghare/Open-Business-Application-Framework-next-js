import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type mysql from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";
import * as schema from "./schema";
import { pool } from "./index";
import { EMBEDDED_MIGRATIONS } from "./embedded-migrations";

const LOCK_NAME = "obaf_schema_migrate";
const LOCK_TIMEOUT_SEC = 30;

let migrationPromise: Promise<{ ran: boolean; source?: "disk" | "embedded"; skippedReason?: string }> | null = null;

function hasCompleteDiskMigrations(dir: string): boolean {
  try {
    const journalPath = path.join(dir, "meta/_journal.json");
    if (!fs.existsSync(journalPath)) return false;
    const journal = JSON.parse(fs.readFileSync(journalPath, "utf8")) as {
      entries?: Array<{ tag: string }>;
    };
    if (!Array.isArray(journal.entries) || journal.entries.length === 0) return false;
    return journal.entries.every((entry) => fs.existsSync(path.join(dir, `${entry.tag}.sql`)));
  } catch {
    return false;
  }
}

function materializeEmbeddedMigrations(): string {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "obaf-migrations-"));
  const metaDir = path.join(tmpDir, "meta");
  fs.mkdirSync(metaDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(metaDir, "_journal.json"), EMBEDDED_MIGRATIONS.journalJson, "utf8");
  for (const [filename, content] of Object.entries(EMBEDDED_MIGRATIONS.sqlFiles)) {
    fs.writeFileSync(path.join(tmpDir, filename), content, "utf8");
  }
  return tmpDir;
}

/**
 * Applies pending Drizzle SQL migrations idempotently under a session-level
 * MySQL/MariaDB advisory lock (`GET_LOCK`).
 * - Uses `drizzle/migrations` on disk when present.
 * - Automatically falls back to bundled `EMBEDDED_MIGRATIONS` when deployed to
 *   a host (such as Hostinger publish mode) that omits `drizzle/` at runtime.
 * - Runs migrations on the locked connection itself so `DB_POOL_MAX=1` works cleanly.
 */
export async function runAutoMigrations(options?: {
  force?: boolean;
}): Promise<{ ran: boolean; source?: "disk" | "embedded"; skippedReason?: string }> {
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

  const exec = async (): Promise<{ ran: boolean; source: "disk" | "embedded" }> => {
    const diskDir = path.resolve(
      /*turbopackIgnore: true*/ process.cwd(),
      "drizzle/migrations",
    );
    const hasDisk = hasCompleteDiskMigrations(diskDir);
    const tmpDir = hasDisk ? null : materializeEmbeddedMigrations();
    const migrationsFolder = hasDisk ? diskDir : tmpDir!;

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
      return { ran: true, source: hasDisk ? "disk" : "embedded" };
    } finally {
      if (lockAcquired) {
        await conn.query("SELECT RELEASE_LOCK(?)", [LOCK_NAME]).catch(() => {});
      }
      conn.release();
      if (tmpDir) {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }
  };

  if (force) {
    return exec();
  }
  migrationPromise = exec().catch((err) => {
    migrationPromise = null;
    throw err;
  });
  return migrationPromise;
}
