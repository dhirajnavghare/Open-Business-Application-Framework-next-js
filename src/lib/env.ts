import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  DEPLOYMENT_MODE: z.enum(["multi_tenant", "single_tenant"]).default("multi_tenant"),
  LOCKED_TENANT_ID: z.string().optional().default(""),
  NEXT_OUTPUT_MODE: z.string().optional().default(""),
  DATABASE_URL: z
    .string()
    .min(1)
    .default("mysql://obaf:obaf_dev_password@127.0.0.1:3306/obaf_db"),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(5),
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
  WHATSAPP_META_API_VERSION: z.string().optional().default("v21.0"),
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
  cachedEnv = parsed.data;
  return parsed.data;
}

export function resetEnvCache() {
  cachedEnv = null;
}

export function getMasterKeyBytes(): Buffer {
  const hex = process.env.OBAF_MASTER_KEY_HEX?.trim();
  if (hex) {
    if (!/^[0-9a-fA-F]{64,}$/.test(hex)) {
      throw new Error(
        "OBAF_MASTER_KEY_HEX must be at least 64 hex characters (32 bytes).",
      );
    }
    return Buffer.from(hex.slice(0, 64), "hex");
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "OBAF_MASTER_KEY_HEX is mandatory in production mode. Never run production without a master key.",
    );
  }
  // Deterministic non-secret dev/test fallback derived strictly when NODE_ENV !== 'production'
  return Buffer.from(
    "0baf0baf0baf0baf0baf0baf0baf0baf0baf0baf0baf0baf0baf0baf0baf0baf",
    "hex",
  );
}

export function getBetterAuthSecret(): string {
  const secret = process.env.BETTER_AUTH_SECRET?.trim();
  if (secret && secret.length >= 32) {
    return secret;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("BETTER_AUTH_SECRET (>= 32 chars) is required in production.");
  }
  return secret && secret.length >= 16
    ? secret
    : "obaf-dev-only-better-auth-secret-replace-in-production-2026";
}

export function getCronSecret(): string {
  const secret = process.env.CRON_SECRET?.trim();
  if (secret && secret.length >= 16) {
    return secret;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("CRON_SECRET (>= 16 chars) is required in production.");
  }
  return "obaf-dev-cron-secret-replace-in-prod";
}
