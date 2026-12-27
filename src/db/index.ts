import mysql from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import * as schema from "./schema";

type GlobalWithDb = typeof globalThis & {
  __obafPool?: mysql.Pool;
  __obafDb?: ReturnType<typeof createDrizzle>;
};

function createPool(): mysql.Pool {
  const uri = process.env.DATABASE_URL?.trim();
  if (!uri && process.env.NODE_ENV === "production") {
    throw new Error("DATABASE_URL must be configured in production.");
  }
  const connectionUri =
    uri || "mysql://obaf:obaf_dev_password@127.0.0.1:3306/obaf_db";
  // Keep DB_POOL_MAX=5 by default to stay inside Hostinger Shared/Cloud Web Hosting thread limits.
  const connectionLimit = Math.max(1, Math.min(100, Number(process.env.DB_POOL_MAX ?? 5)));
  const useSsl = process.env.DB_SSL === "true" || process.env.DB_SSL === "1";
  const rejectUnauthorized =
    process.env.DB_SSL_REJECT_UNAUTHORIZED !== "false" &&
    process.env.DB_SSL_REJECT_UNAUTHORIZED !== "0";

  return mysql.createPool({
    uri: connectionUri,
    connectionLimit,
    waitForConnections: true,
    queueLimit: 50,
    timezone: "Z",
    charset: "utf8mb4",
    enableKeepAlive: true,
    keepAliveInitialDelay: 10_000,
    decimalNumbers: false,
    ...(useSsl ? { ssl: { rejectUnauthorized } } : {}),
  });
}

function createDrizzle(pool: mysql.Pool) {
  return drizzle(pool, { schema, mode: "default" });
}

const g = globalThis as GlobalWithDb;

export const pool: mysql.Pool = g.__obafPool ?? createPool();
export const db = g.__obafDb ?? createDrizzle(pool);

if (process.env.NODE_ENV !== "production") {
  g.__obafPool = pool;
  g.__obafDb = db;
}

export type DbInstance = typeof db;
export type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type DbOrTx = DbInstance | DbTransaction;

export async function pingDatabase(): Promise<{ ok: boolean; version: string; collation: string }> {
  const [rows] = await pool.query<mysql.RowDataPacket[]>(
    "SELECT VERSION() AS version, @@collation_database AS collation",
  );
  const row = rows[0];
  return {
    ok: true,
    version: String(row?.version ?? "unknown"),
    collation: String(row?.collation ?? "unknown"),
  };
}
