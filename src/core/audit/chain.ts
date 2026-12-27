import nodeCrypto from "node:crypto";
import { and, asc, desc, eq, gt } from "drizzle-orm";
import { db, type DbOrTx } from "@/db";
import { coreAuditCheckpoints, coreAuditLogs, tenants } from "@/db/schema";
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
const AUDIT_PAGE_SIZE = 500;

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
    // Lock parent tenant row to eliminate first-row gap-lock deadlocks on MariaDB & MySQL
    await conn
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.id, input.tenantId))
      .limit(1)
      .for("update");

    const lastRows = await conn
      .select({ seqNo: coreAuditLogs.seqNo, entryHash: coreAuditLogs.entryHash })
      .from(coreAuditLogs)
      .where(eq(coreAuditLogs.tenantId, input.tenantId))
      .orderBy(desc(coreAuditLogs.seqNo))
      .limit(1);

    const prevHash = lastRows[0]?.entryHash ?? GENESIS_HASH;
    const seqNo = (lastRows[0]?.seqNo ?? 0) + 1;
    const createdAt = new Date();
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
  tx?: DbOrTx,
): Promise<{
  created: boolean;
  checkpointId?: string;
  checkpointNo?: number;
  headHash?: string;
  entryCount?: number;
}> {
  const runner = async (conn: DbOrTx) => {
    // Lock tenant row inside transaction so concurrent checkpoint requests serialize cleanly
    await conn
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1)
      .for("update");

    const lastCheckpointRows = await conn
      .select()
      .from(coreAuditCheckpoints)
      .where(eq(coreAuditCheckpoints.tenantId, tenantId))
      .orderBy(desc(coreAuditCheckpoints.checkpointNo))
      .limit(1);

    const lastCp = lastCheckpointRows[0];
    const startAfterSeq = lastCp?.toSeq ?? 0;

    let entryCount = 0;
    let lastSeq = startAfterSeq;
    let headHash = "";

    while (true) {
      const batch = await conn
        .select({ seqNo: coreAuditLogs.seqNo, entryHash: coreAuditLogs.entryHash })
        .from(coreAuditLogs)
        .where(and(eq(coreAuditLogs.tenantId, tenantId), gt(coreAuditLogs.seqNo, lastSeq)))
        .orderBy(asc(coreAuditLogs.seqNo))
        .limit(AUDIT_PAGE_SIZE);
      if (batch.length === 0) break;
      entryCount += batch.length;
      const tail = batch[batch.length - 1]!;
      lastSeq = tail.seqNo;
      headHash = tail.entryHash;
      if (batch.length < AUDIT_PAGE_SIZE) break;
    }

    if (entryCount === 0) {
      return { created: false };
    }

    const fromSeq = startAfterSeq + 1;
    const checkpointNo = (lastCp?.checkpointNo ?? 0) + 1;
    const checkpointBody = {
      checkpointNo,
      entryCount,
      fromSeq,
      headHash,
      tenantId,
      toSeq: lastSeq,
    };

    const { signatureHybrid, anchorSlh } = signCheckpointWithPlatform(checkpointBody);
    const checkpointId = nodeCrypto.randomUUID();

    await conn.insert(coreAuditCheckpoints).values({
      id: checkpointId,
      tenantId,
      checkpointNo,
      fromSeq,
      toSeq: lastSeq,
      headHash,
      entryCount,
      signatureHybridJson: signatureHybrid as unknown as Record<string, unknown>,
      anchorSlhJson: anchorSlh as unknown as Record<string, unknown>,
    });

    return {
      created: true,
      checkpointId,
      checkpointNo,
      headHash,
      entryCount,
    };
  };

  if (tx) return runner(tx);
  return db.transaction(async (trx) => runner(trx));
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
  let prevHash = GENESIS_HASH;
  let lastSeq = 0;
  let entriesChecked = 0;
  const checkpoints = await conn
    .select()
    .from(coreAuditCheckpoints)
    .where(eq(coreAuditCheckpoints.tenantId, tenantId))
    .orderBy(asc(coreAuditCheckpoints.checkpointNo));
  const checkpointSeqs = new Set(checkpoints.map((cp) => cp.toSeq));
  const hashBySeq = new Map<number, string>();

  // Paginated scan prevents unbounded RAM spikes on shared hosting
  while (true) {
    const batch = await conn
      .select()
      .from(coreAuditLogs)
      .where(and(eq(coreAuditLogs.tenantId, tenantId), gt(coreAuditLogs.seqNo, lastSeq)))
      .orderBy(asc(coreAuditLogs.seqNo))
      .limit(AUDIT_PAGE_SIZE);
    if (batch.length === 0) break;

    for (const row of batch) {
      entriesChecked++;
      if (row.seqNo !== lastSeq + 1) {
        return {
          valid: false,
          tenantId,
          entriesChecked,
          checkpointsChecked: 0,
          brokenAtSeq: row.seqNo,
          brokenCheckpointNo: null,
          reason: `Sequence gap detected: expected seq ${lastSeq + 1}, got ${row.seqNo}`,
          signingKeyId: ring.signKid,
        };
      }
      if (row.prevHash !== prevHash) {
        return {
          valid: false,
          tenantId,
          entriesChecked,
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
          entriesChecked,
          checkpointsChecked: 0,
          brokenAtSeq: row.seqNo,
          brokenCheckpointNo: null,
          reason: `SHA3-256 hash mismatch at seq ${row.seqNo} (payload or timestamp tampered)`,
          signingKeyId: ring.signKid,
        };
      }
      if (checkpointSeqs.has(row.seqNo)) {
        hashBySeq.set(row.seqNo, row.entryHash);
      }
      prevHash = row.entryHash;
      lastSeq = row.seqNo;
    }

    if (batch.length < AUDIT_PAGE_SIZE) break;
  }

  let expectedCpNo = 1;
  let expectedFromSeq = 1;
  for (const cp of checkpoints) {
    if (cp.checkpointNo !== expectedCpNo) {
      return {
        valid: false,
        tenantId,
        entriesChecked,
        checkpointsChecked: checkpoints.length,
        brokenAtSeq: cp.fromSeq,
        brokenCheckpointNo: cp.checkpointNo,
        reason: `Checkpoint sequence gap: expected #${expectedCpNo}, got #${cp.checkpointNo}`,
        signingKeyId: ring.signKid,
      };
    }
    if (cp.fromSeq !== expectedFromSeq) {
      return {
        valid: false,
        tenantId,
        entriesChecked,
        checkpointsChecked: checkpoints.length,
        brokenAtSeq: cp.fromSeq,
        brokenCheckpointNo: cp.checkpointNo,
        reason: `Checkpoint #${cp.checkpointNo} range gap: expected fromSeq ${expectedFromSeq}, got ${cp.fromSeq}`,
        signingKeyId: ring.signKid,
      };
    }
    const seqHash = hashBySeq.get(cp.toSeq);
    if (seqHash !== cp.headHash) {
      return {
        valid: false,
        tenantId,
        entriesChecked,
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
    if (!sigCheck.hybridValid || sigCheck.slhValid !== true) {
      return {
        valid: false,
        tenantId,
        entriesChecked,
        checkpointsChecked: checkpoints.length,
        brokenAtSeq: cp.toSeq,
        brokenCheckpointNo: cp.checkpointNo,
        reason: `Checkpoint #${cp.checkpointNo} PQC signature/SLH anchor invalid (hybrid=${sigCheck.hybridValid}, slh=${sigCheck.slhValid})`,
        signingKeyId: ring.signKid,
      };
    }
    expectedCpNo++;
    expectedFromSeq = cp.toSeq + 1;
  }

  return {
    valid: true,
    tenantId,
    entriesChecked,
    checkpointsChecked: checkpoints.length,
    brokenAtSeq: null,
    brokenCheckpointNo: null,
    reason: null,
    signingKeyId: ring.signKid,
  };
}
