import "dotenv/config";
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  out: "./drizzle/migrations",
  schema: "./src/db/schema/index.ts",
  dialect: "mysql",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "mysql://obaf:obaf_dev_password@127.0.0.1:3306/obaf_db",
  },
  verbose: true,
  strict: true,
});
