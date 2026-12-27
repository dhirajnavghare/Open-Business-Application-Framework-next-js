import { z } from "zod";

const DEV_MASTER_KEY_HEX =
  "0baf0baf0baf0baf0baf0baf0baf0baf0baf0baf0baf0baf0baf0baf0baf0baf";
const ALL_ZERO_KEY_HEX = "0".repeat(64);
const DEV_BETTER_AUTH_SECRET = "obaf-dev-only-better-auth-secret-replace-in-production-2026";
const DEV_CRON_SECRET = "obaf-dev-cron-secret-replace-in-prod";
const PLACEHOLDER_SECRET_MARKERS = [
  "replace-with-",
  "obaf-dev-only-",
  "obaf-dev-cron-",
  "build-only-placeholder-",
  "changeme",
];

function isPlaceholderSecret(val: string): boolean {
  const lower = val.toLowerCase();
  return PLACEHOLDER_SECRET_MARKERS.some((m) => lower.includes(m));
}

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  DEPLOYMENT_MODE: z.enum(["multi_tenant", "single_tenant"]).default("multi_tenant"),
  LOCKED_TENANT_ID: z.string().optional().default(""),
  NEXT_OUTPUT_MODE: z.string().optional().default(""),
  MYSQL_HOST: z.string().optional().default(""),
  MYSQL_PORT: z.preprocess(
    (v) => (v === "" || v === undefined ? undefined : v),
    z.coerce.number().int().min(1).max(65535).default(3306),
  ),
  MYSQL_USER: z.string().optional().default(""),
  MYSQL_PASSWORD: z.string().optional().default(""),
  MYSQL_DATABASE: z.string().optional().default(""),
  MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL: z
    .enum(["true", "false", "1", "0", ""])
    .optional()
    .default("false")
    .transform((v) => v === "true" || v === "1"),
  // Optional legacy fallback URI (used only when MYSQL_* variables are unset)
  DATABASE_URL: z.string().optional().default(""),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(5),
  DB_SSL: z
    .enum(["true", "false", "1", "0", ""])
    .optional()
    .default("false")
    .transform((v) => v === "true" || v === "1"),
  DB_SSL_REJECT_UNAUTHORIZED: z
    .enum(["true", "false", "1", "0", ""])
    .optional()
    .default("true")
    .transform((v) => v !== "false" && v !== "0"),
  TRUST_PROXY_HEADERS: z
    .enum(["true", "false", "1", "0", ""])
    .optional()
    .default("false")
    .transform((v) => v === "true" || v === "1"),
  TRUSTED_PROXY_COUNT: z.coerce.number().int().min(1).max(10).default(1),
  BETTER_AUTH_SECRET: z.string().min(16).optional(),
  BETTER_AUTH_URL: z.string().url().optional(),
  OBAF_MASTER_KEY_HEX: z.string().optional(),
  CRYPTO_PROVIDER: z.enum(["auto", "native", "noble"]).default("auto"),
  CRYPTO_REQUIRE_NATIVE: z
    .enum(["true", "false", "1", "0", ""])
    .optional()
    .default("false")
    .transform((v) => v === "true" || v === "1"),
  CRON_SECRET: z.string().optional(),
  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  UPLOAD_DIR: z.string().default("./storage/uploads"),
  S3_BUCKET: z.string().optional().default(""),
  S3_REGION: z.string().optional().default("auto"),
  S3_ENDPOINT: z.string().optional().default(""),
  S3_ACCESS_KEY_ID: z.string().optional().default(""),
  S3_SECRET_ACCESS_KEY: z.string().optional().default(""),
  S3_FORCE_PATH_STYLE: z
    .enum(["true", "false", "1", "0", ""])
    .optional()
    .default("false")
    .transform((v) => v === "true" || v === "1"),
  WHATSAPP_META_ACCESS_TOKEN: z.string().optional().default(""),
  WHATSAPP_META_PHONE_NUMBER_ID: z.string().optional().default(""),
  WHATSAPP_META_API_VERSION: z
    .string()
    .regex(/^v\d+\.\d+$/, "WHATSAPP_META_API_VERSION must match vXX.Y")
    .optional()
    .default("v21.0"),
});

export type ObafEnv = z.infer<typeof envSchema>;

let cachedEnv: ObafEnv | null = null;

export function getEnv(): ObafEnv {
  if (cachedEnv && process.env.NODE_ENV !== "test") {
    return cachedEnv;
  }
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(
      `Invalid environment configuration: ${JSON.stringify(parsed.error.flatten().fieldErrors)}`,
    );
  }
  if (parsed.data.DEPLOYMENT_MODE === "single_tenant" && !parsed.data.LOCKED_TENANT_ID) {
    throw new Error(
      "DEPLOYMENT_MODE=single_tenant requires LOCKED_TENANT_ID to be configured.",
    );
  }
  // Fail closed in production when neither MYSQL_* fields nor DATABASE_URL are configured
  const hasMysqlFields = Boolean(
    process.env.MYSQL_HOST?.trim() &&
      process.env.MYSQL_USER?.trim() &&
      process.env.MYSQL_DATABASE?.trim() &&
      process.env.MYSQL_PASSWORD,
  );
  if (parsed.data.NODE_ENV === "production" && !hasMysqlFields && !process.env.DATABASE_URL?.trim()) {
    throw new Error(
      "Set MYSQL_HOST, MYSQL_PORT, MYSQL_USER, MYSQL_PASSWORD, and MYSQL_DATABASE in production mode.",
    );
  }
  if (
    parsed.data.NODE_ENV === "production" &&
    parsed.data.DB_SSL &&
    !parsed.data.DB_SSL_REJECT_UNAUTHORIZED
  ) {
    throw new Error(
      "DB_SSL_REJECT_UNAUTHORIZED=false is disallowed in production when DB_SSL=true.",
    );
  }
  cachedEnv = parsed.data;
  return parsed.data;
}

export function resetEnvCache() {
  cachedEnv = null;
}

export function isLocalUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "::1";
  } catch {
    return false;
  }
}

export function getMasterKeyBytes(): Buffer {
  const hex = process.env.OBAF_MASTER_KEY_HEX?.trim().toLowerCase();
  if (hex) {
    if (!/^[0-9a-f]{64}$/.test(hex)) {
      throw new Error(
        "OBAF_MASTER_KEY_HEX must be exactly 64 hex characters (32 bytes).",
      );
    }
    if (
      process.env.NODE_ENV === "production" &&
      (hex === DEV_MASTER_KEY_HEX || hex === ALL_ZERO_KEY_HEX)
    ) {
      throw new Error(
        "OBAF_MASTER_KEY_HEX must not use the dev fallback or all-zero value in production.",
      );
    }
    return Buffer.from(hex, "hex");
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "OBAF_MASTER_KEY_HEX is mandatory in production mode. Never run production without a master key.",
    );
  }
  return Buffer.from(DEV_MASTER_KEY_HEX, "hex");
}

export function getBetterAuthSecret(): string {
  const secret = process.env.BETTER_AUTH_SECRET?.trim();
  if (secret && secret.length >= 32) {
    if (process.env.NODE_ENV === "production" && isPlaceholderSecret(secret)) {
      throw new Error(
        "BETTER_AUTH_SECRET must not use a dev fallback or placeholder value in production.",
      );
    }
    return secret;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("BETTER_AUTH_SECRET (>= 32 chars) is required in production.");
  }
  return secret && secret.length >= 16 ? secret : DEV_BETTER_AUTH_SECRET;
}

export function getCronSecret(): string {
  const secret = process.env.CRON_SECRET?.trim();
  if (process.env.NODE_ENV === "production") {
    if (!secret || secret.length < 32) {
      throw new Error("CRON_SECRET (>= 32 chars) is required in production.");
    }
    if (isPlaceholderSecret(secret)) {
      throw new Error(
        "CRON_SECRET must not use a dev fallback or placeholder value in production.",
      );
    }
    return secret;
  }
  return secret && secret.length >= 16 ? secret : DEV_CRON_SECRET;
}
