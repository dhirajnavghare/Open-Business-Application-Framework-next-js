import nodeCrypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { modLabReferrals } from "@/db/schema";
import { authorizeIntegrationRequest } from "@/core/security/integration-auth";
import { readJsonBodyWithLimit } from "@/core/security/request-body";
import { appendAuditLog } from "@/core/audit/chain";
import { percentOfMoney, toMoneyString } from "@/lib/decimal";

const ingestSchema = z.object({
  sampleCode: z.string().min(2).max(64),
  patientName: z.string().min(2).max(160),
  patientPhone: z.string().max(32).optional().default(""),
  testPanel: z.string().min(2).max(180),
  referringDoctor: z.string().min(2).max(140).default("Walk-In"),
  billAmount: z.coerce.number().min(0).max(1_000_000).default(0),
  referralPct: z.coerce.number().min(0).max(50).default(0),
  reportFileName: z.string().min(1).max(240),
}).strict();

/**
 * Authenticated local watcher ingest endpoint for Diagnostics Labs (#20).
 * Requires a tenant-scoped device integration key (`clinic_ipd`), NEVER `CRON_SECRET`.
 * Tenant scope is resolved strictly from the verified key.
 */
export async function POST(request: NextRequest) {
  const auth = await authorizeIntegrationRequest(request, "clinic_ipd");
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

  const sampleCode = input.sampleCode.toUpperCase();
  const safeFile = input.reportFileName.replace(/[\r\n\0/\\]/g, "_");
  const billStr = toMoneyString(input.billAmount);
  const referralAmount = percentOfMoney(billStr, input.referralPct);
  const id = nodeCrypto.randomUUID();

  await db.transaction(async (tx) => {
    await tx
      .insert(modLabReferrals)
      .values({
        id,
        tenantId: auth.tenantId,
        sampleCode,
        patientName: input.patientName,
        patientPhone: input.patientPhone || null,
        testPanel: input.testPanel,
        referringDoctor: input.referringDoctor,
        billAmount: billStr,
        referralPct: toMoneyString(input.referralPct),
        referralAmount,
        reportFileName: safeFile,
        reportIngestSource: "WATCHER",
        status: "REPORT_READY",
        createdBy: "lab-watcher",
      })
      .onDuplicateKeyUpdate({
        set: { reportFileName: safeFile, reportIngestSource: "WATCHER", status: "REPORT_READY" },
      });

    await appendAuditLog(
      {
        tenantId: auth.tenantId,
        actorUserId: "lab-watcher",
        actorRole: "system",
        action: "lab.watcher_ingested",
        resourceType: "mod_lab_referral",
        resourceId: sampleCode,
        payload: { sampleCode, reportFileName: safeFile },
      },
      tx,
    );
  });

  return NextResponse.json({ ok: true, sampleCode, status: "REPORT_READY" }, { status: 201 });
}
