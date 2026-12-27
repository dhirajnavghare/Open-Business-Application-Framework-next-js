import "dotenv/config";
import { pool } from "./index";
import { runAutoMigrations } from "./auto-migrate";

async function main() {
  console.log("[db:migrate] Applying pending Drizzle migrations...");
  const res = await runAutoMigrations({ force: true });
  console.log(
    res.ran
      ? "[db:migrate] Migrations applied successfully."
      : `[db:migrate] Skipped: ${res.skippedReason}`,
  );
}

main()
  .catch((err) => {
    console.error("[db:migrate] Failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
