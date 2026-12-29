import nodeCrypto from "node:crypto";
import type mysql from "mysql2/promise";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import * as schema from "./schema";
import {
  account,
  corePlatformState,
  industryPresets,
  user as userTable,
} from "./schema";
import { pool, type DbOrTx } from "./index";
import { INDUSTRY_PRESETS } from "@/core/config/presets";
import { ensurePlatformCryptoMetadata, getActiveCryptoProvider } from "@/core/crypto";

const LOCK_NAME = "obaf_bootstrap";
const LOCK_TIMEOUT_SEC = 30;

export type BootstrapResult = {
  ran: boolean;
  skippedReason?: string;
  presetsUpserted?: number;
  adminCreated?: boolean;
  adminEmail?: string;
  adminSkippedReason?: string;
};

let bootstrapPromise: Promise<BootstrapResult> | null = null;

/**
 * Production-safe, idempotent startup bootstrap (runs under `GET_LOCK` on a single connection
 * so it works even when `DB_POOL_MAX=1` and never races across workers):
 * - Registers platform PQC key metadata and updates `core_platform_state`
 * - Upserts all built-in Industry Presets (keeping template fields synchronized on upgrade)
 * - Creates the initial `platform_admin` account ONLY when BOTH `SEED_ADMIN_EMAIL` and
 *   `SEED_ADMIN_PASSWORD` (>= 12 chars) are explicitly set AND no `platform_admin` exists yet.
 * - Never creates demo tenants or falls back to default passwords.
 */
export async function runAutoBootstrap(cryptoProviderName: string): Promise<BootstrapResult> {
  if (process.env.AUTO_BOOTSTRAP === "false" || process.env.AUTO_BOOTSTRAP === "0") {
    return { ran: false, skippedReason: "AUTO_BOOTSTRAP disabled" };
  }
  if (process.env.NEXT_PHASE === "phase-production-build") {
    return { ran: false, skippedReason: "build phase" };
  }
  if (process.env.NODE_ENV === "test") {
    return { ran: false, skippedReason: "test environment" };
  }
  if (bootstrapPromise) {
    return bootstrapPromise;
  }

  bootstrapPromise = (async (): Promise<BootstrapResult> => {
    const conn = await pool.getConnection();
    let lockAcquired = false;
    try {
      const [lockRows] = await conn.query<mysql.RowDataPacket[]>(
        "SELECT GET_LOCK(?, ?) AS locked",
        [LOCK_NAME, LOCK_TIMEOUT_SEC],
      );
      lockAcquired = Number(lockRows[0]?.locked) === 1;
      if (!lockAcquired) {
        throw new Error(`Timed out waiting for bootstrap lock "${LOCK_NAME}".`);
      }

      const lockedDb = drizzle(conn, { schema, mode: "default" });

      await ensurePlatformCryptoMetadata(lockedDb as unknown as DbOrTx);

      await lockedDb
        .insert(corePlatformState)
        .values({
          id: "singleton",
          schemaVersion: "1.0.0",
          cryptoProvider: cryptoProviderName,
          bootSelfTestAt: new Date(),
          bootSelfTestStatus: "PASS",
        })
        .onDuplicateKeyUpdate({
          set: {
            cryptoProvider: cryptoProviderName,
            bootSelfTestAt: new Date(),
            bootSelfTestStatus: "PASS",
          },
        });

      for (const p of INDUSTRY_PRESETS) {
        await lockedDb
          .insert(industryPresets)
          .values({
            id: nodeCrypto.randomUUID(),
            key: p.key,
            name: p.name,
            category: p.category,
            description: p.description,
            modulesJson: p.modules,
            terminologyJson: p.terminology,
            defaultPoliciesJson: p.defaultPolicies as Record<string, Record<string, unknown>>,
            customFieldsJson: p.customFields,
            defaultPrintTemplate: p.defaultPrintTemplate,
            defaultLandingPath: p.defaultLandingPath,
            taxMode: p.taxMode,
            primaryColor: p.primaryColor,
            accentColor: p.accentColor,
          })
          .onDuplicateKeyUpdate({
            set: {
              name: p.name,
              category: p.category,
              description: p.description,
              modulesJson: p.modules,
              terminologyJson: p.terminology,
              defaultPoliciesJson: p.defaultPolicies as Record<string, Record<string, unknown>>,
              customFieldsJson: p.customFields,
              defaultPrintTemplate: p.defaultPrintTemplate,
              defaultLandingPath: p.defaultLandingPath,
              taxMode: p.taxMode,
              primaryColor: p.primaryColor,
              accentColor: p.accentColor,
            },
          });
      }

      const rawEmail = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase() ?? "";
      const rawPassword = process.env.SEED_ADMIN_PASSWORD ?? "";

      if (!rawEmail || !rawPassword) {
        return {
          ran: true,
          presetsUpserted: INDUSTRY_PRESETS.length,
          adminCreated: false,
          adminSkippedReason: "SEED_ADMIN_EMAIL or SEED_ADMIN_PASSWORD not set",
        };
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
        return {
          ran: true,
          presetsUpserted: INDUSTRY_PRESETS.length,
          adminCreated: false,
          adminSkippedReason: "SEED_ADMIN_EMAIL is not a valid email address",
        };
      }
      if (rawPassword.length < 12 || rawPassword.length > 128) {
        return {
          ran: true,
          presetsUpserted: INDUSTRY_PRESETS.length,
          adminCreated: false,
          adminSkippedReason: "SEED_ADMIN_PASSWORD must be between 12 and 128 characters",
        };
      }

      const [existingAdmin] = await lockedDb
        .select({ id: userTable.id, email: userTable.email })
        .from(userTable)
        .where(eq(userTable.role, "platform_admin"))
        .limit(1);

      if (existingAdmin) {
        return {
          ran: true,
          presetsUpserted: INDUSTRY_PRESETS.length,
          adminCreated: false,
          adminEmail: existingAdmin.email,
          adminSkippedReason: "platform_admin already exists",
        };
      }

      const [existingEmail] = await lockedDb
        .select({ id: userTable.id })
        .from(userTable)
        .where(eq(userTable.email, rawEmail))
        .limit(1);

      if (existingEmail) {
        return {
          ran: true,
          presetsUpserted: INDUSTRY_PRESETS.length,
          adminCreated: false,
          adminEmail: rawEmail,
          adminSkippedReason: "user with SEED_ADMIN_EMAIL already exists with non-admin role",
        };
      }

      const id = nodeCrypto.randomUUID();
      const hash = await getActiveCryptoProvider().argon2idHash(rawPassword);

      await lockedDb.transaction(async (tx) => {
        await tx.insert(userTable).values({
          id,
          name: process.env.SEED_ADMIN_NAME?.trim() || "OBAF Platform Admin",
          email: rawEmail,
          emailVerified: true,
          role: "platform_admin",
        });
        await tx.insert(account).values({
          id: nodeCrypto.randomUUID(),
          accountId: id,
          providerId: "credential",
          userId: id,
          password: hash,
        });
      });

      return {
        ran: true,
        presetsUpserted: INDUSTRY_PRESETS.length,
        adminCreated: true,
        adminEmail: rawEmail,
      };
    } finally {
      if (lockAcquired) {
        await conn.query("SELECT RELEASE_LOCK(?)", [LOCK_NAME]).catch(() => {});
      }
      conn.release();
    }
  })().catch((err) => {
    bootstrapPromise = null;
    throw err;
  });

  return bootstrapPromise;
}
