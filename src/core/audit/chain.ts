import nodeCrypto from "node:crypto";
import { and, asc, desc, eq, gt } from "drizzle-orm";
import { db, type DbOrTx } from "@/db";
import { coreAuditCheckpoints, coreAuditLogs } from "@/db/schema";
import { canonicalJson } from "@/lib/canonical-json";
import {
  getPlatformMasterKeyring,
  hashIp,
  sha3Hex,
  signCheckpointWithPlatform,
  verifyPlatformSignedPayload,
} from "@/core/crypto/envelope";
import type { HybridSignatureV1, SlhDsaAnchorV1 } from "@/core/crypto/types";

export const GENESIS_HASH = "0".repeat(64);

export function computeAuditEntryHash(params: {
  prevHash: string;
  tenantId: string;
  payload: Record<string, unknown>;
  timestampIso: string;
}): string {
  const material = `${params.prevHash}||${params.tenantId}||${canonicalJson(params.payload)}||${params.timestampIso}`;
  return sha3Hex(material);
}

export async function appendAuditLog(
  input: {
    tenantId: string;
    actorUserId?: string | null;
    actorRole?: string | null;
    action: string;
    resourceType: string;
    resourceId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
    payload?: Record<string, unknown>;
  },
  tx?: DbOrTx,
): Promise<{ id: string; seqNo: number; entryHash: string }> {
  const runner = async (conn: DbOrTx) => {
    const lastRows = await conn
      .select({ seqNo: coreAuditLogs.seqNo, entryHash: coreAuditLogs.entryHash })
      .from(coreAuditLogs)
      .where(eq(coreAuditLogs.tenantId, input.tenantId))
      .orderBy(desc(coreAuditLogs.seqNo))
      .limit(1)
      .for("update");

    const prevHash = lastRows[0]?.entryHash ?? GENESIS_HASH;
    const seqNo = (lastRows[0]?.seqNo ?? 0) + 1;
    const createdAt = new Date();
    // Normalize milliseconds to match DATETIME(3) storage identically on MariaDB/MySQL
    const tsIso = new Date(Math.floor(createdAt.getTime())).toISOString();

    const payload = {
      action: input.action,
      actorRole: input.actorRole ?? null,
      actorUserId: input.actorUserId ?? null,
      data: input.payload ?? {},
      resourceId: input.resourceId ?? null,
      resourceType: input.resourceType,
      seqNo,
    };

    const entryHash = computeAuditEntryHash({
      prevHash,
      tenantId: input.tenantId,
      payload,
      timestampIso: tsIso,
    });

    const id = nodeCrypto.randomUUID();
    await conn.insert(coreAuditLogs).values({
      id,
      tenantId: input.tenantId,
      seqNo,
      actorUserId: input.actorUserId ?? null,
      actorRole: input.actorRole ?? null,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId ?? null,
      ipHash: hashIp(input.ipAddress),
      userAgent: input.userAgent?.slice(0, 250) ?? null,
      payloadJson: payload,
      prevHash,
      entryHash,
      createdAt: new Date(tsIso),
    });

    return { id, seqNo, entryHash };
  };

  if (tx) return runner(tx);
  return db.transaction(async (trx) => runner(trx));
}

export async function createAuditCheckpoint(
  tenantId: string,
  conn: DbOrTx = db,
): Promise<{
  created: boolean;
  checkpointId?: string;
  checkpointNo?: number;
  headHash?: string;
  entryCount?: number;
}> {
  const lastCheckpointRows = await conn
    .select()
    .from(coreAuditCheckpoints)
    .where(eq(coreAuditCheckpoints.tenantId, tenantId))
    .orderBy(desc(coreAuditCheckpoints.checkpointNo))
    .limit(1);

  const lastCp = lastCheckpointRows[0];
  const fromSeq = lastCp ? lastCp.toSeq + 1 : 1;

  const newEntries = await conn
    .select({ seqNo: coreAuditLogs.seqNo, entryHash: coreAuditLogs.entryHash })
    .from(coreAuditLogs)
    .where(and(eq(coreAuditLogs.tenantId, tenantId), gt(coreAuditLogs.seqNo, lastCp?.toSeq ?? 0)))
    .orderBy(asc(coreAuditLogs.seqNo));

  if (newEntries.length === 0) {
    return { created: false };
  }

  const head = newEntries[newEntries.length - 1]!;
  const checkpointNo = (lastCp?.checkpointNo ?? 0) + 1;
  const checkpointBody = {
    checkpointNo,
    entryCount: newEntries.length,
    fromSeq,
    headHash: head.entryHash,
    tenantId,
    toSeq: head.seqNo,
  };

  const { signatureHybrid, anchorSlh } = signCheckpointWithPlatform(checkpointBody);
  const checkpointId = nodeCrypto.randomUUID();

  await conn.insert(coreAuditCheckpoints).values({
    id: checkpointId,
    tenantId,
    checkpointNo,
    fromSeq,
    toSeq: head.seqNo,
    headHash: head.entryHash,
    entryCount: newEntries.length,
    signatureHybridJson: signatureHybrid as unknown as Record<string, unknown>,
    anchorSlhJson: anchorSlh as unknown as Record<string, unknown>,
  });

  return {
    created: true,
    checkpointId,
    checkpointNo,
    headHash: head.entryHash,
    entryCount: newEntries.length,
  };
}

export type AuditChainVerificationResult = {
  valid: boolean;
  tenantId: string;
  entriesChecked: number;
  checkpointsChecked: number;
  brokenAtSeq: number | null;
  brokenCheckpointNo: number | null;
  reason: string | null;
  signingKeyId: string;
};

export async function verifyAuditChain(
  tenantId: string,
  conn: DbOrTx = db,
): Promise<AuditChainVerificationResult> {
  const ring = getPlatformMasterKeyring();
  const entries = await conn
    .select()
    .from(coreAuditLogs)
    .where(eq(coreAuditLogs.tenantId, tenantId))
    .orderBy(asc(coreAuditLogs.seqNo));

  let prevHash = GENESIS_HASH;
  const hashBySeq = new Map<number, string>();

  for (const row of entries) {
    if (row.prevHash !== prevHash) {
      return {
        valid: false,
        tenantId,
        entriesChecked: entries.length,
        checkpointsChecked: 0,
        brokenAtSeq: row.seqNo,
        brokenCheckpointNo: null,
        reason: `Broken prevHash link at seq ${row.seqNo}`,
        signingKeyId: ring.signKid,
      };
    }
    const tsIso = new Date(row.createdAt).toISOString();
    const expected = computeAuditEntryHash({
      prevHash: row.prevHash,
      tenantId: row.tenantId,
      payload: row.payloadJson,
      timestampIso: tsIso,
    });
    if (expected !== row.entryHash) {
      return {
        valid: false,
        tenantId,
        entriesChecked: entries.length,
        checkpointsChecked: 0,
        brokenAtSeq: row.seqNo,
        brokenCheckpointNo: null,
        reason: `SHA3-256 hash mismatch at seq ${row.seqNo} (payload or timestamp tampered)`,
        signingKeyId: ring.signKid,
      };
    }
    hashBySeq.set(row.seqNo, row.entryHash);
    prevHash = row.entryHash;
  }

  const checkpoints = await conn
    .select()
    .from(coreAuditCheckpoints)
    .where(eq(coreAuditCheckpoints.tenantId, tenantId))
    .orderBy(asc(coreAuditCheckpoints.checkpointNo));

  for (const cp of checkpoints) {
    const seqHash = hashBySeq.get(cp.toSeq);
    if (seqHash !== cp.headHash) {
      return {
        valid: false,
        tenantId,
        entriesChecked: entries.length,
        checkpointsChecked: checkpoints.length,
        brokenAtSeq: cp.toSeq,
        brokenCheckpointNo: cp.checkpointNo,
        reason: `Checkpoint #${cp.checkpointNo} headHash mismatch at seq ${cp.toSeq}`,
        signingKeyId: ring.signKid,
      };
    }
    const body = {
      checkpointNo: cp.checkpointNo,
      entryCount: cp.entryCount,
      fromSeq: cp.fromSeq,
      headHash: cp.headHash,
      tenantId: cp.tenantId,
      toSeq: cp.toSeq,
    };
    const sigCheck = verifyPlatformSignedPayload(
      body,
      cp.signatureHybridJson as unknown as HybridSignatureV1,
      cp.anchorSlhJson as unknown as SlhDsaAnchorV1,
    );
    if (!sigCheck.hybridValid || sigCheck.slhValid === false) {
      return {
        valid: false,
        tenantId,
        entriesChecked: entries.length,
        checkpointsChecked: checkpoints.length,
        brokenAtSeq: cp.toSeq,
        brokenCheckpointNo: cp.checkpointNo,
        reason: `Checkpoint #${cp.checkpointNo} PQC signature invalid (hybrid=${sigCheck.hybridValid}, slh=${sigCheck.slhValid})`,
        signingKeyId: ring.signKid,
      };
    }
  }

  return {
    valid: true,
    tenantId,
    entriesChecked: entries.length,
    checkpointsChecked: checkpoints.length,
    brokenAtSeq: null,
    brokenCheckpointNo: null,
    reason: null,
    signingKeyId: ring.signKid,
  };
}
