import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { tenants } from "@/db/schema";
import { getCronSecret } from "@/lib/env";
import { timingSafeEqualStr } from "@/core/crypto/signatures";
import { createAuditCheckpoint } from "@/core/audit/chain";

function authorizeCron(req: NextRequest): boolean {
  const expected = getCronSecret();
  const authHeader = req.headers.get("authorization") ?? "";
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const querySecret = req.nextUrl.searchParams.get("secret") ?? "";
  const provided = bearer || querySecret;
  if (!provided) return false;
  return timingSafeEqualStr(provided, expected);
}

/**
 * Stateless HTTP Cron endpoint for Hostinger hPanel Cron or Docker cron.
 * Signs tamper-evident SHA3-256 audit checkpoints with Hybrid Ed25519 + ML-DSA-65 + SLH-DSA.
 */
export async function POST(request: NextRequest) {
  if (!authorizeCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const activeTenants = await db
    .select({ id: tenants.id, slug: tenants.slug })
    .from(tenants)
    .where(eq(tenants.status, "ACTIVE"));

  const results = [];
  for (const t of activeTenants) {
    const res = await createAuditCheckpoint(t.id);
    results.push({ tenant: t.slug, ...res });
  }
  return NextResponse.json({ ok: true, processed: results.length, results });
}

export async function GET(request: NextRequest) {
  return POST(request);
}
