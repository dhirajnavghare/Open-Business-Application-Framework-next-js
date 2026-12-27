import "dotenv/config";
import path from "node:path";
import { migrate } from "drizzle-orm/mysql2/migrator";
import { db, pool } from "./index";

async function main() {
  const migrationsFolder = path.resolve(process.cwd(), "drizzle/migrations");
  console.log(`[db:migrate] Applying migrations from ${migrationsFolder}`);
  await migrate(db, { migrationsFolder });
  console.log("[db:migrate] Migrations applied successfully.");
}

main()
  .catch((err) => {
    console.error("[db:migrate] Failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
