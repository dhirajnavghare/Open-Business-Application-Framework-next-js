/**
 * Resolves MySQL / MariaDB connection options from separate environment variables:
 *   MYSQL_HOST, MYSQL_PORT, MYSQL_USER, MYSQL_PASSWORD, MYSQL_DATABASE
 *
 * Keeps optional fallback support for legacy `DATABASE_URL` when none of the
 * `MYSQL_*` variables are set. Never falls back to dev credentials in production.
 */
export type ResolvedDbConfig =
  | {
      mode: "fields";
      host: string;
      port: number;
      user: string;
      password: string;
      database: string;
      allowPublicKeyRetrieval: boolean;
    }
  | {
      mode: "uri";
      uri: string;
      allowPublicKeyRetrieval: boolean;
    };

export function resolveDbConnectionConfig(
  env: NodeJS.ProcessEnv = process.env,
): ResolvedDbConfig {
  const host = env.MYSQL_HOST?.trim();
  const portRaw = env.MYSQL_PORT?.trim();
  const user = env.MYSQL_USER?.trim();
  const password = env.MYSQL_PASSWORD;
  const database = env.MYSQL_DATABASE?.trim();
  const allowPublicKeyRetrieval =
    env.MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL === "true" ||
    env.MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL === "1";

  const hasAnyMysqlVar = Boolean(
    host || user || database || (password !== undefined && password !== ""),
  );

  if (hasAnyMysqlVar) {
    const missing: string[] = [];
    if (!host) missing.push("MYSQL_HOST");
    if (!user) missing.push("MYSQL_USER");
    if (!database) missing.push("MYSQL_DATABASE");
    if (env.NODE_ENV === "production" && !password) missing.push("MYSQL_PASSWORD");
    if (missing.length > 0) {
      throw new Error(
        `Incomplete MySQL configuration. Missing: ${missing.join(", ")}`,
      );
    }
    const port = portRaw ? Number(portRaw) : 3306;
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(`Invalid MYSQL_PORT: "${portRaw}". Expected an integer between 1 and 65535.`);
    }
    return {
      mode: "fields",
      host: host!,
      port,
      user: user!,
      password: password ?? "",
      database: database!,
      allowPublicKeyRetrieval,
    };
  }

  const uri = env.DATABASE_URL?.trim();
  if (uri) {
    return { mode: "uri", uri, allowPublicKeyRetrieval };
  }

  if (env.NODE_ENV === "production") {
    throw new Error(
      "Database configuration required in production. Set MYSQL_HOST, MYSQL_PORT, MYSQL_USER, MYSQL_PASSWORD, and MYSQL_DATABASE.",
    );
  }

  return {
    mode: "fields",
    host: "127.0.0.1",
    port: 3306,
    user: "obaf",
    password: "obaf_dev_password",
    database: "obaf_db",
    allowPublicKeyRetrieval: true,
  };
}
