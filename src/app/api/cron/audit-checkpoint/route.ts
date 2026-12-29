import { NextResponse, type NextRequest } from "next/server";
import { eq, lt } from "drizzle-orm";
import { db } from "@/db";
import {
  coreIdempotencyKeys,
  coreWebhookDeliveries,
  session,
  tenants,
  verification,
} from "@/db/schema";
import { authorizeCronRequest } from "@/core/security/cron-auth";
import { pruneExpiredRateLimits } from "@/core/security/rate-limiter";
import { createAuditCheckpoint } from "@/core/audit/chain";
import { logger } from "@/lib/logger";

/**
 * Stateless POST-only HTTP Cron endpoint (Hostinger hPanel Cron or Docker cron).
 * Strictly requires `Authorization: Bearer <CRON_SECRET>` header (never query params).
 * Also executes routine data-retention pruning of expired auth/rate/idempotency/webhook records.
 */
export async function POST(request: NextRequest) {
  const auth = await authorizeCronRequest(request, "audit-checkpoint");
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const now = new Date();
  const idempotencyCutoff = new Date(Date.now() - 7 * 86_400_000);
  const webhookCutoff = new Date(Date.now() - 90 * 86_400_000);

  const prunedRateLimits = await pruneExpiredRateLimits();
  const [sesDel] = await db.delete(session).where(lt(session.expiresAt, now));
  const [verDel] = await db.delete(verification).where(lt(verification.expiresAt, now));
  const [idemDel] = await db
    .delete(coreIdempotencyKeys)
    .where(lt(coreIdempotencyKeys.createdAt, idempotencyCutoff));
  const [whDel] = await db
    .delete(coreWebhookDeliveries)
    .where(lt(coreWebhookDeliveries.createdAt, webhookCutoff));

  const activeTenants = await db
    .select({ id: tenants.id, slug: tenants.slug })
    .from(tenants)
    .where(eq(tenants.status, "ACTIVE"));

  const results = [];
  const failures = [];
  for (const t of activeTenants) {
    try {
      const res = await createAuditCheckpoint(t.id);
      results.push({ tenant: t.slug, ...res });
    } catch (err) {
      failures.push({
        tenant: t.slug,
        error: err instanceof Error ? err.message : "Checkpoint failed",
      });
      logger.error({ err, tenantId: t.id }, "audit-checkpoint failed for tenant");
    }
  }
  return NextResponse.json({
    ok: failures.length === 0,
    processed: results.length,
    failed: failures.length,
    failures,
    pruned: {
      rateLimits: prunedRateLimits,
      expiredSessions: Number((sesDel as { affectedRows?: number })?.affectedRows ?? 0),
      expiredVerifications: Number((verDel as { affectedRows?: number })?.affectedRows ?? 0),
      idempotencyKeys: Number((idemDel as { affectedRows?: number })?.affectedRows ?? 0),
      webhookDeliveries: Number((whDel as { affectedRows?: number })?.affectedRows ?? 0),
    },
    results,
  });
}
