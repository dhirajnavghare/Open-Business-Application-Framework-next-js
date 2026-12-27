import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { tenants } from "@/db/schema";
import { authorizeCronRequest } from "@/core/security/cron-auth";
import { pruneExpiredRateLimits } from "@/core/security/rate-limiter";
import { createAuditCheckpoint } from "@/core/audit/chain";

/**
 * Stateless POST-only HTTP Cron endpoint (Hostinger hPanel Cron or Docker cron).
 * Strictly requires `Authorization: Bearer <CRON_SECRET>` header (never query params).
 */
export async function POST(request: NextRequest) {
  const auth = await authorizeCronRequest(request, "audit-checkpoint");
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const prunedRateLimits = await pruneExpiredRateLimits();
  const activeTenants = await db
    .select({ id: tenants.id, slug: tenants.slug })
    .from(tenants)
    .where(eq(tenants.status, "ACTIVE"));

  const results = [];
  for (const t of activeTenants) {
    const res = await createAuditCheckpoint(t.id);
    results.push({ tenant: t.slug, ...res });
  }
  return NextResponse.json({
    ok: true,
    processed: results.length,
    prunedRateLimits,
    results,
  });
}
