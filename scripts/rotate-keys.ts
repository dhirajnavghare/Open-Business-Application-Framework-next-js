import "dotenv/config";
import { eq } from "drizzle-orm";
import { db, pool } from "@/db";
import { tenants } from "@/db/schema";
import { rotateTenantDek } from "@/core/crypto";
import { appendAuditLog } from "@/core/audit/chain";

/**
 * Zero-downtime Tenant DEK rotation CLI: `pnpm crypto:rotate-keys [tenant-slug]`
 * Marks old DEKs as DECRYPT_ONLY and issues new Hybrid X25519 + ML-KEM-768 wrapped DEKs.
 */
async function main() {
  const targetSlug = process.argv[2]?.trim();
  const rows = targetSlug
    ? await db.select().from(tenants).where(eq(tenants.slug, targetSlug))
    : await db.select().from(tenants).where(eq(tenants.status, "ACTIVE"));

  if (rows.length === 0) {
    console.log("[crypto:rotate-keys] No matching tenants found.");
    return;
  }

  for (const t of rows) {
    const res = await rotateTenantDek(t.id);
    await appendAuditLog({
      tenantId: t.id,
      actorUserId: "cli:rotate-keys",
      actorRole: "platform_admin",
      action: "crypto.dek_rotated_cli",
      resourceType: "tenant_crypto_key",
      resourceId: res.newKid,
      payload: res,
    });
    console.log(
      `[crypto:rotate-keys] ${t.slug}: ${res.previousKid ?? "none"} -> ${res.newKid} (v${res.newVersion})`,
    );
  }
}

main()
  .catch((err) => {
    console.error("[crypto:rotate-keys] Failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
