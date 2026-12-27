import nodeCrypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { modMillRuns } from "@/db/schema";
import { authorizeIntegrationRequest } from "@/core/security/integration-auth";
import { readJsonBodyWithLimit } from "@/core/security/request-body";
import { getNextDocumentNumber } from "@/core/sequences/next-number";
import { appendAuditLog } from "@/core/audit/chain";
import { computeMillYield } from "@/modules/verticals/math";

const ingestSchema = z.object({
  commodity: z.string().min(2).max(120),
  weighbridgeTicket: z.string().min(1).max(64),
  inputWeightKg: z.coerce.number().positive().max(1_000_000),
  outputWeightKg: z.coerce.number().min(0).max(1_000_000),
  byproductWeightKg: z.coerce.number().min(0).max(1_000_000).default(0),
  notes: z.string().max(240).optional().default(""),
}).strict();

/**
 * Authenticated weighbridge bridge endpoint for Agro Mills (#37).
 * Requires a tenant-scoped device integration key (`agro_mill`), NEVER `CRON_SECRET`.
 * Tenant scope is resolved strictly from the verified key.
 */
export async function POST(request: NextRequest) {
  const auth = await authorizeIntegrationRequest(request, "agro_mill");
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const bodyRes = await readJsonBodyWithLimit(request, 256 * 1024);
  if (!bodyRes.ok) return bodyRes.response;
  const parsed = ingestSchema.safeParse(bodyRes.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed.", issues: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }
  const input = parsed.data;

  let calc: ReturnType<typeof computeMillYield>;
  try {
    calc = computeMillYield(input);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid weights." },
      { status: 400 },
    );
  }

  const res = await db.transaction(async (tx) => {
    const id = nodeCrypto.randomUUID();
    const runNumber = await getNextDocumentNumber(auth.tenantId, "MIL", tx, { prefix: "MIL" });
    await tx.insert(modMillRuns).values({
      id,
      tenantId: auth.tenantId,
      runNumber,
      commodity: input.commodity,
      weighbridgeTicket: input.weighbridgeTicket,
      source: "WEIGHBRIDGE",
      ...calc,
      notes: input.notes || null,
      createdBy: "weighbridge-bridge",
    });
    await appendAuditLog(
      {
        tenantId: auth.tenantId,
        actorUserId: "weighbridge-bridge",
        actorRole: "system",
        action: "mill.weighbridge_ingested",
        resourceType: "mod_mill_run",
        resourceId: id,
        payload: { runNumber, weighbridgeTicket: input.weighbridgeTicket, yieldPct: calc.yieldPct },
      },
      tx,
    );
    return { id, runNumber, yieldPct: calc.yieldPct };
  });

  return NextResponse.json({ ok: true, ...res }, { status: 201 });
}
