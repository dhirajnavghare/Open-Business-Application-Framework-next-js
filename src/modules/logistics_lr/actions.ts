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
  tenantProfiles,
} from "@/db/schema";
import { requireActionContext } from "@/core/security/guard";
import { getNextDocumentNumber } from "@/core/sequences/next-number";
import { emitHook } from "@/core/hooks/registry";
import { ensureAllModuleHooksRegistered } from "@/core/hooks/bootstrap";
import { signCheckpointWithPlatform } from "@/core/crypto";
import { appendAuditLog } from "@/core/audit/chain";
import { addMoney, addQty, toMoneyString, toQtyString } from "@/lib/decimal";

const createLrSchema = z
  .object({
    consignorId: z.string().uuid(),
    consigneeId: z.string().uuid(),
    originCity: z.string().min(2).max(100),
    destinationCity: z.string().min(2).max(100),
    paymentType: z.enum(["PAID", "TO_PAY", "TBB"]).default("TO_PAY"),
    descriptionOfGoods: z.string().min(2).max(240),
    packagesCount: z.coerce.number().int().min(1).default(1),
    actualWeightKg: z.coerce.number().positive(),
    chargedWeightKg: z.coerce.number().positive(),
    freightAmount: z.coerce.number().min(0),
    hamaliAmount: z.coerce.number().min(0).default(0),
    docketCharge: z.coerce.number().min(0).default(50),
  })
  .strict();

export async function createLrAction(raw: unknown) {
  const ctx = await requireActionContext({
    moduleKey: "logistics_lr",
    permission: "write",
    rateLimitBucket: "logistics:lr",
  });
  const input = createLrSchema.parse(raw);
  const totalFreight = addMoney(
    addMoney(input.freightAmount, input.hamaliAmount),
    input.docketCharge,
  );

  const res = await db.transaction(async (tx) => {
    const lrNumber = await getNextDocumentNumber(ctx.tenantId, "LR", tx);
    const lrId = nodeCrypto.randomUUID();
    const now = new Date();

    const [profile] = await tx.select({ legalName: tenantProfiles.legalName }).from(tenantProfiles).where(eq(tenantProfiles.tenantId, ctx.tenantId)).limit(1);
    const [consignee] = await tx.select({ name: coreParties.name }).from(coreParties).where(eq(coreParties.id, input.consigneeId)).limit(1);

    const docId = `LR-${nodeCrypto.randomBytes(7).toString("hex").toUpperCase()}`;
    const sigPayload = {
      currency: "INR",
      docId,
      docType: "LR",
      issuerName: profile?.legalName ?? "OBAF Transport",
      recipientName: consignee?.name ?? "Consignee",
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
      consignorId: input.consignorId,
      consigneeId: input.consigneeId,
      originCity: input.originCity,
      destinationCity: input.destinationCity,
      paymentType: input.paymentType,
      descriptionOfGoods: input.descriptionOfGoods,
      packagesCount: input.packagesCount,
      actualWeightKg: toQtyString(input.actualWeightKg),
      chargedWeightKg: toQtyString(input.chargedWeightKg),
      freightAmount: toMoneyString(input.freightAmount),
      hamaliAmount: toMoneyString(input.hamaliAmount),
      docketCharge: toMoneyString(input.docketCharge),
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
    capacityTon: z.coerce.number().positive(),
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
  await db.insert(modLogisticsVehicles).values({
    id,
    tenantId: ctx.tenantId,
    regNumber: input.regNumber.toUpperCase(),
    vehicleType: input.vehicleType,
    capacityTon: toQtyString(input.capacityTon),
    driverName: input.driverName || null,
    driverPhone: input.driverPhone || null,
    active: true,
  });
  revalidatePath("/logistics");
  return { ok: true, id };
}

const createManifestSchema = z
  .object({
    vehicleId: z.string().uuid().optional().nullable(),
    originHub: z.string().min(2).max(100),
    destinationHub: z.string().min(2).max(100),
    lrIds: z.array(z.string().uuid()).min(1),
  })
  .strict();

export async function createManifestAction(raw: unknown) {
  const ctx = await requireActionContext({
    moduleKey: "logistics_lr",
    permission: "write",
    rateLimitBucket: "logistics:manifest",
  });
  const input = createManifestSchema.parse(raw);

  const res = await db.transaction(async (tx) => {
    const lrs = await tx
      .select()
      .from(modLogisticsLrs)
      .where(and(eq(modLogisticsLrs.tenantId, ctx.tenantId), inArray(modLogisticsLrs.id, input.lrIds)));
    if (lrs.length === 0) throw new Error("No valid LRs selected.");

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

    for (const lr of lrs) {
      await tx.insert(modLogisticsManifestItems).values({
        id: nodeCrypto.randomUUID(),
        tenantId: ctx.tenantId,
        manifestId,
        lrId: lr.id,
        toPayExpected: lr.paymentType === "TO_PAY" ? lr.totalFreight : "0.00",
        toPayCollected: "0.00",
      });
      await tx
        .update(modLogisticsLrs)
        .set({ status: "IN_TRANSIT", updatedAt: new Date() })
        .where(eq(modLogisticsLrs.id, lr.id));
    }

    return { ok: true, manifestId, manifestNumber, totalToPayExpected: totalToPay };
  });

  revalidatePath("/logistics");
  return res;
}

export async function reconcileManifestCashAction(manifestId: string, collectedAmount: number) {
  const ctx = await requireActionContext({
    moduleKey: "logistics_lr",
    permission: "write",
    rateLimitBucket: "logistics:reconcile",
  });
  await db
    .update(modLogisticsManifests)
    .set({
      totalToPayCollected: toMoneyString(collectedAmount),
      status: "RECONCILED",
      updatedAt: new Date(),
    })
    .where(and(eq(modLogisticsManifests.id, manifestId), eq(modLogisticsManifests.tenantId, ctx.tenantId)));
  revalidatePath("/logistics");
  return { ok: true };
}

const tripExpenseSchema = z
  .object({
    manifestId: z.string().uuid().optional().nullable(),
    vehicleId: z.string().uuid().optional().nullable(),
    expenseType: z.enum(["DIESEL", "TOLL", "DRIVER_BHATTA", "REPAIR", "LOADING", "MISC"]),
    amount: z.coerce.number().positive(),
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

  // Idempotent upsert so offline PWA retries never duplicate driver bhatta / diesel logs!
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
  await db.insert(modLogisticsTripExpenses).values({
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

  revalidatePath("/logistics");
  return { ok: true, id, deduplicated: false };
}

const podSchema = z
  .object({
    lrId: z.string().uuid(),
    receivedByName: z.string().min(2).max(140),
    receivedByPhone: z.string().max(32).optional().default(""),
    remarks: z.string().max(400).optional().default(""),
  })
  .strict();

export async function verifyPodAction(raw: unknown) {
  ensureAllModuleHooksRegistered();
  const ctx = await requireActionContext({
    moduleKey: "logistics_lr",
    permission: "write",
    rateLimitBucket: "logistics:pod",
  });
  const input = podSchema.parse(raw);

  const res = await db.transaction(async (tx) => {
    const [lr] = await tx
      .select()
      .from(modLogisticsLrs)
      .where(and(eq(modLogisticsLrs.id, input.lrId), eq(modLogisticsLrs.tenantId, ctx.tenantId)))
      .limit(1)
      .for("update");
    if (!lr) throw new Error("LR not found.");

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
      verifiedAt: now,
      verifiedBy: ctx.userId,
    });

    await tx
      .update(modLogisticsLrs)
      .set({ status: "POD_VERIFIED", updatedAt: now })
      .where(eq(modLogisticsLrs.id, lr.id));

    // Emit `pod.verified` -> auto-drafts freight invoice inside this exact tx when `billing` is ON!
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

    return { ok: true, podId, hooksExecuted: hookRes.executed };
  });

  revalidatePath("/logistics");
  revalidatePath("/billing");
  return res;
}
