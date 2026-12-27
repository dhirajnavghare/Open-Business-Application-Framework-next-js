import "dotenv/config";
import { defineConfig } from "drizzle-kit";
import { resolveDbConnectionConfig } from "./src/db/config";

const cfg = resolveDbConnectionConfig(process.env);

export default defineConfig({
  out: "./drizzle/migrations",
  schema: "./src/db/schema/index.ts",
  dialect: "mysql",
  dbCredentials:
    cfg.mode === "uri"
      ? { url: cfg.uri }
      : {
          host: cfg.host,
          port: cfg.port,
          user: cfg.user,
          password: cfg.password,
          database: cfg.database,
        },
  verbose: true,
  strict: true,
});
