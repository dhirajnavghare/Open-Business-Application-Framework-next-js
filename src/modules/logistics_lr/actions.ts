"use server";

import nodeCrypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  coreDocumentSignatures,
  coreParties,
  modLogisticsLrs,
  modLogisticsManifestItems,
  modLogisticsManifests,
  modLogisticsPods,
  modLogisticsTripExpenses,
  modLogisticsVehicles,
  tenantModules,
  tenantProfiles,
  tenants,
} from "@/db/schema";
import { requireActionContext } from "@/core/security/guard";
import { getNextDocumentNumber } from "@/core/sequences/next-number";
import { emitHook } from "@/core/hooks/registry";
import { dispatchTenantWebhooks } from "@/core/webhooks/dispatcher";
import { signCheckpointWithPlatform } from "@/core/crypto";
import { appendAuditLog } from "@/core/audit/chain";
import { isDuplicateKeyError } from "@/lib/db-errors";
import { logger } from "@/lib/logger";
import { addMoney, addQty, compareMoney, toMoneyString, toQtyString } from "@/lib/decimal";
import { parseLogisticsConfig } from "./config";

const createLrSchema = z
  .object({
    consignorId: z.string().uuid(),
    consigneeId: z.string().uuid(),
    originCity: z.string().min(2).max(100),
    destinationCity: z.string().min(2).max(100),
    paymentType: z.enum(["PAID", "TO_PAY", "TBB"]).default("TO_PAY"),
    descriptionOfGoods: z.string().min(2).max(240),
    packagesCount: z.coerce.number().int().min(1).max(100_000).default(1),
    actualWeightKg: z.coerce.number().min(0.0001).max(1_000_000),
    chargedWeightKg: z.coerce.number().min(0.0001).max(1_000_000),
    freightAmount: z.coerce.number().min(0).max(100_000_000),
    hamaliAmount: z.coerce.number().min(0).max(10_000_000).default(0),
    docketCharge: z.coerce.number().min(0).max(10_000_000).optional(),
  })
  .strict();

export async function createLrAction(raw: unknown) {
  const ctx = await requireActionContext({
    moduleKey: "logistics_lr",
    permission: "write",
    rateLimitBucket: "logistics:lr",
  });
  const input = createLrSchema.parse(raw);

  const res = await db.transaction(async (tx) => {
    const [modRow] = await tx
      .select({ configJson: tenantModules.configJson })
      .from(tenantModules)
      .where(and(eq(tenantModules.tenantId, ctx.tenantId), eq(tenantModules.moduleKey, "logistics_lr")))
      .limit(1);
    const logCfg = parseLogisticsConfig(modRow?.configJson);

    // Strictly verify BOTH consignor and consignee belong to ctx.tenantId
    const [consignor] = await tx
      .select({ id: coreParties.id, name: coreParties.name })
      .from(coreParties)
      .where(and(eq(coreParties.id, input.consignorId), eq(coreParties.tenantId, ctx.tenantId)))
      .limit(1);
    if (!consignor) throw new Error("Consignor not found in current tenant.");

    const [consignee] = await tx
      .select({ id: coreParties.id, name: coreParties.name })
      .from(coreParties)
      .where(and(eq(coreParties.id, input.consigneeId), eq(coreParties.tenantId, ctx.tenantId)))
      .limit(1);
    if (!consignee) throw new Error("Consignee not found in current tenant.");

    const docketCharge = input.docketCharge ?? logCfg.defaultDocketCharge ?? 50;
    const totalFreight = addMoney(
      addMoney(input.freightAmount, input.hamaliAmount),
      docketCharge,
    );

    const lrNumber = await getNextDocumentNumber(ctx.tenantId, "LR", tx);
    const lrId = nodeCrypto.randomUUID();
    const now = new Date(Math.floor(Date.now()));

    const [profile] = await tx
      .select({ legalName: tenantProfiles.legalName })
      .from(tenantProfiles)
      .where(eq(tenantProfiles.tenantId, ctx.tenantId))
      .limit(1);

    const docId = `LR-${nodeCrypto.randomBytes(7).toString("hex").toUpperCase()}`;
    const sigPayload = {
      currency: "INR",
      docId,
      docType: "LR",
      issuedAt: now.toISOString(),
      issuerName: profile?.legalName ?? "OBAF Transport",
      recipientName: consignee.name,
      refId: lrId,
      refNumber: lrNumber,
      tenantId: ctx.tenantId,
      totalAmount: totalFreight,
    };
    const { payloadHash, signatureHybrid, anchorSlh } = signCheckpointWithPlatform(sigPayload);

    await tx.insert(coreDocumentSignatures).values({
      id: nodeCrypto.randomUUID(),
      tenantId: ctx.tenantId,
      docId,
      docType: "LR",
      refNumber: lrNumber,
      refId: lrId,
      issuerName: sigPayload.issuerName,
      recipientName: sigPayload.recipientName,
      totalAmount: totalFreight,
      currency: "INR",
      issuedAt: now,
      canonicalPayloadHash: payloadHash,
      signatureHybridJson: signatureHybrid as unknown as Record<string, unknown>,
      anchorSlhJson: anchorSlh as unknown as Record<string, unknown>,
      keyId: signatureHybrid.kid,
    });

    await tx.insert(modLogisticsLrs).values({
      id: lrId,
      tenantId: ctx.tenantId,
      lrNumber,
      consignorId: consignor.id,
      consigneeId: consignee.id,
      originCity: input.originCity,
      destinationCity: input.destinationCity,
      paymentType: input.paymentType,
      descriptionOfGoods: input.descriptionOfGoods,
      packagesCount: input.packagesCount,
      actualWeightKg: toQtyString(input.actualWeightKg),
      chargedWeightKg: toQtyString(input.chargedWeightKg),
      freightAmount: toMoneyString(input.freightAmount),
      hamaliAmount: toMoneyString(input.hamaliAmount),
      docketCharge: toMoneyString(docketCharge),
      totalFreight,
      status: "BOOKED",
      docSignatureId: docId,
      customFieldsJson: {},
      lrDate: now,
      createdBy: ctx.userId,
    });

    await appendAuditLog(
      {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        actorRole: ctx.tenantRole,
        action: "lr.created",
        resourceType: "mod_logistics_lr",
        resourceId: lrId,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        payload: { lrNumber, totalFreight, paymentType: input.paymentType, docId },
      },
      tx,
    );

    return { ok: true, lrId, lrNumber, docSignatureId: docId };
  });

  revalidatePath("/logistics");
  return res;
}

const createVehicleSchema = z
  .object({
    regNumber: z.string().min(4).max(32),
    vehicleType: z.string().min(2).max(48),
    capacityTon: z.coerce.number().positive().max(200),
    driverName: z.string().max(120).optional().default(""),
    driverPhone: z.string().max(32).optional().default(""),
  })
  .strict();

export async function createVehicleAction(raw: unknown) {
  const ctx = await requireActionContext({
    moduleKey: "logistics_lr",
    permission: "write",
    rateLimitBucket: "logistics:vehicle",
  });
  const input = createVehicleSchema.parse(raw);
  const id = nodeCrypto.randomUUID();
  try {
    await db.transaction(async (tx) => {
      await tx.insert(modLogisticsVehicles).values({
        id,
        tenantId: ctx.tenantId,
        regNumber: input.regNumber.toUpperCase(),
        vehicleType: input.vehicleType,
        capacityTon: toQtyString(input.capacityTon),
        driverName: input.driverName || null,
        driverPhone: input.driverPhone || null,
        active: true,
      });
      await appendAuditLog(
        {
          tenantId: ctx.tenantId,
          actorUserId: ctx.userId,
          actorRole: ctx.tenantRole,
          action: "logistics.vehicle_created",
          resourceType: "mod_logistics_vehicle",
          resourceId: id,
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
          payload: { regNumber: input.regNumber.toUpperCase() },
        },
        tx,
      );
    });
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw new Error(`Vehicle "${input.regNumber.toUpperCase()}" is already registered.`);
    }
    throw err;
  }
  revalidatePath("/logistics");
  return { ok: true, id };
}

const createManifestSchema = z
  .object({
    vehicleId: z.string().uuid().optional().nullable(),
    originHub: z.string().min(2).max(100),
    destinationHub: z.string().min(2).max(100),
    lrIds: z.array(z.string().uuid()).min(1).max(200),
  })
  .strict();

const SIGNATURE_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

function assertValidSignatureDataUrl(dataUrl: string): void {
  const match = SIGNATURE_DATA_URL_RE.exec(dataUrl.trim());
  if (!match) {
    throw new Error("Signature must be a valid PNG, JPEG, or WEBP base64 image data URL.");
  }
  const format = match[1]!;
  const bytes = Buffer.from(match[2]!, "base64");
  if (bytes.length < 12) {
    throw new Error("Signature image payload is empty or corrupted.");
  }
  const isPng =
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isWebp =
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP";
  if (
    (format === "png" && !isPng) ||
    (format === "jpeg" && !isJpeg) ||
    (format === "webp" && !isWebp)
  ) {
    throw new Error("Signature image bytes do not match declared MIME type.");
  }
}

export async function createManifestAction(raw: unknown) {
  const ctx = await requireActionContext({
    moduleKey: "logistics_lr",
    permission: "write",
    rateLimitBucket: "logistics:manifest",
  });
  const input = createManifestSchema.parse(raw);

  const res = await db.transaction(async (tx) => {
    // Canonical parent row lock prevents AB-BA deadlocks with cancelLrAction, verifyPodAction, and sequence generation
    await tx
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.id, ctx.tenantId))
      .limit(1)
      .for("update");

    const [modRow] = await tx
      .select({ configJson: tenantModules.configJson })
      .from(tenantModules)
      .where(and(eq(tenantModules.tenantId, ctx.tenantId), eq(tenantModules.moduleKey, "logistics_lr")))
      .limit(1);
    if (!parseLogisticsConfig(modRow?.configJson).enablePtlManifests) {
      throw new Error("PTL loading manifests are disabled for this tenant.");
    }

    if (input.vehicleId) {
      const [veh] = await tx
        .select({ id: modLogisticsVehicles.id, active: modLogisticsVehicles.active })
        .from(modLogisticsVehicles)
        .where(and(eq(modLogisticsVehicles.id, input.vehicleId), eq(modLogisticsVehicles.tenantId, ctx.tenantId)))
        .limit(1);
      if (!veh || !veh.active) throw new Error("Active vehicle not found in current tenant.");
    }

    const uniqueLrIds = Array.from(new Set(input.lrIds));
    const lrs = await tx
      .select()
      .from(modLogisticsLrs)
      .where(
        and(
          eq(modLogisticsLrs.tenantId, ctx.tenantId),
          inArray(modLogisticsLrs.id, uniqueLrIds),
          eq(modLogisticsLrs.status, "BOOKED"),
        ),
      )
      .for("update");
    if (lrs.length !== uniqueLrIds.length) {
      throw new Error("One or more selected LRs are missing, already dispatched, or belong to another workspace.");
    }

    const manifestNumber = await getNextDocumentNumber(ctx.tenantId, "MANIFEST", tx);
    const manifestId = nodeCrypto.randomUUID();

    let totalPackages = 0;
    let totalWeight = "0.0000";
    let totalToPay = "0.00";
    for (const lr of lrs) {
      totalPackages += lr.packagesCount;
      totalWeight = addQty(totalWeight, lr.chargedWeightKg);
      if (lr.paymentType === "TO_PAY") totalToPay = addMoney(totalToPay, lr.totalFreight);
    }

    await tx.insert(modLogisticsManifests).values({
      id: manifestId,
      tenantId: ctx.tenantId,
      manifestNumber,
      vehicleId: input.vehicleId ?? null,
      originHub: input.originHub,
      destinationHub: input.destinationHub,
      totalPackages,
      totalWeightKg: totalWeight,
      totalToPayExpected: totalToPay,
      totalToPayCollected: "0.00",
      status: "DISPATCHED",
      createdBy: ctx.userId,
    });

    await tx.insert(modLogisticsManifestItems).values(
      lrs.map((lr) => ({
        id: nodeCrypto.randomUUID(),
        tenantId: ctx.tenantId,
        manifestId,
        lrId: lr.id,
        toPayExpected: lr.paymentType === "TO_PAY" ? lr.totalFreight : "0.00",
        toPayCollected: "0.00",
      })),
    );
    await tx
      .update(modLogisticsLrs)
      .set({ status: "IN_TRANSIT", updatedAt: new Date() })
      .where(and(eq(modLogisticsLrs.tenantId, ctx.tenantId), inArray(modLogisticsLrs.id, uniqueLrIds)));

    await appendAuditLog(
      {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        actorRole: ctx.tenantRole,
        action: "logistics.manifest_dispatched",
        resourceType: "mod_logistics_manifest",
        resourceId: manifestId,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        payload: { manifestNumber, lrCount: lrs.length, totalToPay },
      },
      tx,
    );

    return { ok: true, manifestId, manifestNumber, totalToPayExpected: totalToPay };
  });

  revalidatePath("/logistics");
  return res;
}

const reconcileSchema = z
  .object({
    manifestId: z.string().uuid(),
    collectedAmount: z.coerce.number().min(0).max(100_000_000),
  })
  .strict();

export async function reconcileManifestCashAction(manifestId: string, collectedAmount: number) {
  const ctx = await requireActionContext({
    moduleKey: "logistics_lr",
    permission: "write",
    rateLimitBucket: "logistics:reconcile",
  });
  const input = reconcileSchema.parse({ manifestId, collectedAmount });

  await db.transaction(async (tx) => {
    const [modRow] = await tx
      .select({ configJson: tenantModules.configJson })
      .from(tenantModules)
      .where(and(eq(tenantModules.tenantId, ctx.tenantId), eq(tenantModules.moduleKey, "logistics_lr")))
      .limit(1);
    if (!parseLogisticsConfig(modRow?.configJson).enableToPayReconciliation) {
      throw new Error("To-Pay cash reconciliation is disabled for this tenant.");
    }

    await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1).for("update");
    const [mnf] = await tx
      .select()
      .from(modLogisticsManifests)
      .where(and(eq(modLogisticsManifests.id, input.manifestId), eq(modLogisticsManifests.tenantId, ctx.tenantId)))
      .limit(1)
      .for("update");
    if (!mnf) throw new Error("Manifest not found.");
    if (mnf.status !== "DISPATCHED" && mnf.status !== "ARRIVED") {
      throw new Error(`Manifest ${mnf.manifestNumber} in status "${mnf.status}" cannot be reconciled.`);
    }

    const collectedStr = toMoneyString(input.collectedAmount);
    if (compareMoney(collectedStr, mnf.totalToPayExpected) > 0) {
      throw new Error(
        `Collected amount (₹${collectedStr}) exceeds expected To-Pay amount (₹${mnf.totalToPayExpected}).`,
      );
    }
    const now = new Date();
    const isExactMatch = compareMoney(collectedStr, mnf.totalToPayExpected) === 0;
    await tx
      .update(modLogisticsManifests)
      .set({ totalToPayCollected: collectedStr, status: "RECONCILED", updatedAt: now })
      .where(eq(modLogisticsManifests.id, mnf.id));
    if (isExactMatch) {
      const mItems = await tx
        .select({ id: modLogisticsManifestItems.id, toPayExpected: modLogisticsManifestItems.toPayExpected })
        .from(modLogisticsManifestItems)
        .where(and(eq(modLogisticsManifestItems.manifestId, mnf.id), eq(modLogisticsManifestItems.tenantId, ctx.tenantId)));
      for (const mi of mItems) {
        if (compareMoney(mi.toPayExpected, "0.00") > 0) {
          await tx
            .update(modLogisticsManifestItems)
            .set({ toPayCollected: mi.toPayExpected, reconciledAt: now })
            .where(eq(modLogisticsManifestItems.id, mi.id));
        } else {
          await tx
            .update(modLogisticsManifestItems)
            .set({ reconciledAt: now })
            .where(eq(modLogisticsManifestItems.id, mi.id));
        }
      }
    } else {
      await tx
        .update(modLogisticsManifestItems)
        .set({ reconciledAt: now })
        .where(and(eq(modLogisticsManifestItems.manifestId, mnf.id), eq(modLogisticsManifestItems.tenantId, ctx.tenantId)));
    }

    await appendAuditLog(
      {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        actorRole: ctx.tenantRole,
        action: "logistics.manifest_reconciled",
        resourceType: "mod_logistics_manifest",
        resourceId: mnf.id,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        payload: { manifestNumber: mnf.manifestNumber, collected: collectedStr, expected: mnf.totalToPayExpected },
      },
      tx,
    );
  });

  revalidatePath("/logistics");
  return { ok: true };
}

const tripExpenseSchema = z
  .object({
    manifestId: z.string().uuid().optional().nullable(),
    vehicleId: z.string().uuid().optional().nullable(),
    expenseType: z.enum(["DIESEL", "TOLL", "DRIVER_BHATTA", "REPAIR", "LOADING", "MISC"]),
    amount: z.coerce.number().positive().max(10_000_000),
    location: z.string().max(120).optional().default(""),
    notes: z.string().max(400).optional().default(""),
    idempotencyKey: z.string().min(8).max(128),
  })
  .strict();

export async function logTripExpenseAction(raw: unknown) {
  const ctx = await requireActionContext({
    moduleKey: "logistics_lr",
    permission: "write",
    rateLimitBucket: "logistics:expense",
  });
  const input = tripExpenseSchema.parse(raw);

  if (input.manifestId) {
    const [m] = await db
      .select({ id: modLogisticsManifests.id })
      .from(modLogisticsManifests)
      .where(and(eq(modLogisticsManifests.id, input.manifestId), eq(modLogisticsManifests.tenantId, ctx.tenantId)))
      .limit(1);
    if (!m) throw new Error("Manifest not found in current tenant.");
  }
  if (input.vehicleId) {
    const [v] = await db
      .select({ id: modLogisticsVehicles.id })
      .from(modLogisticsVehicles)
      .where(and(eq(modLogisticsVehicles.id, input.vehicleId), eq(modLogisticsVehicles.tenantId, ctx.tenantId)))
      .limit(1);
    if (!v) throw new Error("Vehicle not found in current tenant.");
  }

  const existing = await db
    .select({ id: modLogisticsTripExpenses.id })
    .from(modLogisticsTripExpenses)
    .where(
      and(
        eq(modLogisticsTripExpenses.tenantId, ctx.tenantId),
        eq(modLogisticsTripExpenses.idempotencyKey, input.idempotencyKey),
      ),
    )
    .limit(1);

  if (existing[0]) {
    return { ok: true, id: existing[0].id, deduplicated: true };
  }

  const id = nodeCrypto.randomUUID();
  let deduplicated = false;
  let finalId: string = id;
  try {
    await db.transaction(async (tx) => {
      await tx.insert(modLogisticsTripExpenses).values({
        id,
        tenantId: ctx.tenantId,
        manifestId: input.manifestId ?? null,
        vehicleId: input.vehicleId ?? null,
        expenseType: input.expenseType,
        amount: toMoneyString(input.amount),
        location: input.location || null,
        notes: input.notes || null,
        idempotencyKey: input.idempotencyKey,
        createdBy: ctx.userId,
      });
      await appendAuditLog(
        {
          tenantId: ctx.tenantId,
          actorUserId: ctx.userId,
          actorRole: ctx.tenantRole,
          action: "logistics.expense_logged",
          resourceType: "mod_logistics_trip_expense",
          resourceId: id,
          ipAddress: ctx.ipAddress,
          userAgent: ctx.userAgent,
          payload: { expenseType: input.expenseType, amount: toMoneyString(input.amount) },
        },
        tx,
      );
    });
  } catch (err) {
    const errno = (err as { errno?: number; cause?: { errno?: number } })?.errno ?? (err as { cause?: { errno?: number } })?.cause?.errno;
    if (errno !== 1062) throw err;
    const [dup] = await db
      .select({ id: modLogisticsTripExpenses.id })
      .from(modLogisticsTripExpenses)
      .where(
        and(
          eq(modLogisticsTripExpenses.tenantId, ctx.tenantId),
          eq(modLogisticsTripExpenses.idempotencyKey, input.idempotencyKey),
        ),
      )
      .limit(1);
    if (!dup) throw err;
    deduplicated = true;
    finalId = dup.id;
  }

  revalidatePath("/logistics");
  return { ok: true, id: finalId, deduplicated };
}

const podSchema = z
  .object({
    lrId: z.string().uuid(),
    receivedByName: z.string().min(2).max(140),
    receivedByPhone: z.string().max(32).optional().default(""),
    remarks: z.string().max(400).optional().default(""),
    signatureDataUrl: z.string().max(200_000).optional(),
  })
  .strict();

export async function verifyPodAction(raw: unknown) {
  const ctx = await requireActionContext({
    moduleKey: "logistics_lr",
    permission: "write",
    rateLimitBucket: "logistics:pod",
  });
  const input = podSchema.parse(raw);

  const res = await db.transaction(async (tx) => {
    await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1).for("update");
    const [modRow] = await tx
      .select({ configJson: tenantModules.configJson })
      .from(tenantModules)
      .where(and(eq(tenantModules.tenantId, ctx.tenantId), eq(tenantModules.moduleKey, "logistics_lr")))
      .limit(1);
    const logCfg = parseLogisticsConfig(modRow?.configJson);
    if (logCfg.requirePodSignature && !input.signatureDataUrl) {
      throw new Error("Recipient signature data is required to verify POD.");
    }
    if (input.signatureDataUrl) {
      assertValidSignatureDataUrl(input.signatureDataUrl);
    }

    const [lr] = await tx
      .select()
      .from(modLogisticsLrs)
      .where(and(eq(modLogisticsLrs.id, input.lrId), eq(modLogisticsLrs.tenantId, ctx.tenantId)))
      .limit(1)
      .for("update");
    if (!lr) throw new Error("LR not found.");
    if (lr.status === "CANCELLED" || lr.status === "POD_VERIFIED" || lr.status === "BILLED") {
      throw new Error(`Cannot verify POD for LR in status "${lr.status}".`);
    }

    const now = new Date();
    const podId = nodeCrypto.randomUUID();
    await tx.insert(modLogisticsPods).values({
      id: podId,
      tenantId: ctx.tenantId,
      lrId: lr.id,
      receivedByName: input.receivedByName,
      receivedByPhone: input.receivedByPhone || null,
      deliveredAt: now,
      remarks: input.remarks || null,
      signatureDataUrl: input.signatureDataUrl || null,
      verifiedAt: now,
      verifiedBy: ctx.userId,
    });

    await tx
      .update(modLogisticsLrs)
      .set({ status: "POD_VERIFIED", updatedAt: now })
      .where(eq(modLogisticsLrs.id, lr.id));

    const hookRes = await emitHook(
      "pod.verified",
      {
        tenantId: ctx.tenantId,
        lrId: lr.id,
        lrNumber: lr.lrNumber,
        consignorId: lr.consignorId,
        consigneeId: lr.consigneeId,
        totalFreight: lr.totalFreight,
        description: lr.descriptionOfGoods,
        actorUserId: ctx.userId,
      },
      tx,
    );

    await appendAuditLog(
      {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        actorRole: ctx.tenantRole,
        action: "logistics.pod_verified",
        resourceType: "mod_logistics_pod",
        resourceId: podId,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        payload: { lrNumber: lr.lrNumber, receivedByName: input.receivedByName, hooksExecuted: hookRes.executed },
      },
      tx,
    );

    return { ok: true, podId, hooksExecuted: hookRes.executed };
  });

  await dispatchTenantWebhooks({
    tenantId: ctx.tenantId,
    eventType: "pod.verified",
    payload: {
      lrId: input.lrId,
      podId: res.podId,
      receivedByName: input.receivedByName,
      hooksExecuted: res.hooksExecuted,
    },
  }).catch((err) => {
    logger.error({ err, tenantId: ctx.tenantId, lrId: input.lrId }, "Webhook dispatch failed after pod.verified");
  });

  revalidatePath("/logistics");
  revalidatePath("/billing");
  return res;
}

const cancelLrSchema = z
  .object({
    lrId: z.string().uuid(),
    reason: z.string().min(3).max(240).default("Cancelled by administrator"),
  })
  .strict();

export async function cancelLrAction(raw: unknown) {
  const ctx = await requireActionContext({
    moduleKey: "logistics_lr",
    permission: "delete",
    rateLimitBucket: "logistics:cancel",
    rateLimitMax: 30,
  });
  const input = cancelLrSchema.parse(raw);

  const res = await db.transaction(async (tx) => {
    await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1).for("update");
    const [lr] = await tx
      .select()
      .from(modLogisticsLrs)
      .where(and(eq(modLogisticsLrs.id, input.lrId), eq(modLogisticsLrs.tenantId, ctx.tenantId)))
      .limit(1)
      .for("update");
    if (!lr) throw new Error("LR not found.");
    if (lr.status !== "BOOKED") {
      throw new Error(`Only BOOKED LRs can be cancelled (current status: "${lr.status}").`);
    }

    const now = new Date();
    await tx
      .update(modLogisticsLrs)
      .set({ status: "CANCELLED", updatedAt: now })
      .where(and(eq(modLogisticsLrs.id, lr.id), eq(modLogisticsLrs.tenantId, ctx.tenantId)));

    if (lr.docSignatureId) {
      await tx
        .update(coreDocumentSignatures)
        .set({ revokedAt: now })
        .where(
          and(
            eq(coreDocumentSignatures.docId, lr.docSignatureId),
            eq(coreDocumentSignatures.tenantId, ctx.tenantId),
          ),
        );
    }

    await appendAuditLog(
      {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        actorRole: ctx.tenantRole,
        action: "lr.cancelled",
        resourceType: "mod_logistics_lr",
        resourceId: lr.id,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        payload: { lrNumber: lr.lrNumber, reason: input.reason, docSignatureRevoked: Boolean(lr.docSignatureId) },
      },
      tx,
    );

    return { ok: true, lrNumber: lr.lrNumber };
  });

  revalidatePath("/logistics");
  return res;
}
