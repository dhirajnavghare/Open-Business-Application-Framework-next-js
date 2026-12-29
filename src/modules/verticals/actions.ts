"use server";

import nodeCrypto from "node:crypto";
import { revalidatePath, updateTag } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  coreParties,
  modBrokerLoads,
  modEventBookingItems,
  modEventBookings,
  modFleetTrips,
  modGateEntries,
  modIpdAdmissions,
  modJarAccounts,
  modJarTxns,
  modJewelKarigarTxns,
  modJewelSchemes,
  modLabReferrals,
  modMillRuns,
  modRmcChalans,
  modSolarProjects,
  tenantModules,
  tenants,
} from "@/db/schema";
import { requireActionContext } from "@/core/security/guard";
import { isDuplicateKeyError } from "@/lib/db-errors";
import { generateScopedIntegrationToken } from "@/core/security/integration-auth";
import { tenantConfigTag } from "@/core/config/tenant-blueprint";
import { getNextDocumentNumber } from "@/core/sequences/next-number";
import { appendAuditLog } from "@/core/audit/chain";
import { addMoney, mulQtyByRate, percentOfMoney, toMoneyString, toQtyString } from "@/lib/decimal";
import { isValidIsoDate } from "@/lib/date-utils";
import {
  assertMoneyFitsDecimal12,
  computeBrokerLoad,
  computeFineWeightG,
  computeFleetTripProfit,
  computeGateDetention,
  computeMillYield,
} from "./math";

const uuidSchema = z.string().uuid();
const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD date")
  .refine(isValidIsoDate, "Invalid calendar date");

// ---------- Device Integration Key Rotation (per-tenant, scoped) ----------

export async function rotateDeviceKeyAction(rawModuleKey: unknown) {
  const moduleKey = z.enum(["clinic_ipd", "agro_mill"]).parse(rawModuleKey);
  const ctx = await requireActionContext({
    moduleKey,
    permission: "admin",
    rateLimitBucket: `device-key:${moduleKey}`,
  });

  const { rawToken, tokenHash, tokenPrefix } = generateScopedIntegrationToken(ctx.tenantId);

  await db.transaction(async (tx) => {
    const [mod] = await tx
      .select({ id: tenantModules.id, configJson: tenantModules.configJson })
      .from(tenantModules)
      .where(and(eq(tenantModules.tenantId, ctx.tenantId), eq(tenantModules.moduleKey, moduleKey)))
      .limit(1)
      .for("update");
    if (!mod) throw new Error("Module configuration not found.");

    const nextCfg = {
      ...(mod.configJson ?? {}),
      integrationTokenHash: tokenHash,
      integrationTokenPrefix: tokenPrefix,
    };
    await tx
      .update(tenantModules)
      .set({ configJson: nextCfg, updatedAt: new Date() })
      .where(eq(tenantModules.id, mod.id));

    await appendAuditLog(
      {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        actorRole: ctx.tenantRole,
        action: "integration.device_key_rotated",
        resourceType: "tenant_module",
        resourceId: moduleKey,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
        payload: { moduleKey, tokenPrefix },
      },
      tx,
    );
  });

  updateTag(tenantConfigTag(ctx.tenantId));
  revalidatePath(moduleKey === "clinic_ipd" ? "/ipd" : "/mill");
  return { ok: true, apiKey: rawToken, tokenPrefix };
}

// ---------- 1. vertical_dalali (/broker) ----------

export async function createBrokerLoadAction(raw: unknown) {
  const ctx = await requireActionContext({ moduleKey: "vertical_dalali", permission: "write", rateLimitBucket: "broker:load" });
  const input = z.object({
    truckNumber: z.string().min(4).max(32),
    ownerPartyId: z.string().uuid().optional().nullable(),
    originCity: z.string().min(2).max(100),
    destinationCity: z.string().min(2).max(100),
    grossFreight: z.coerce.number().positive().max(100_000_000),
    advancePaid: z.coerce.number().min(0).max(100_000_000).default(0),
    dieselDeduction: z.coerce.number().min(0).max(100_000_000).default(0),
    dalaliPct: z.coerce.number().min(0).max(50).default(2),
  }).strict().parse(raw);

  const id = nodeCrypto.randomUUID();
  const res = await db.transaction(async (tx) => {
    if (input.ownerPartyId) {
      const [p] = await tx.select({ id: coreParties.id }).from(coreParties).where(and(eq(coreParties.id, input.ownerPartyId), eq(coreParties.tenantId, ctx.tenantId))).limit(1);
      if (!p) throw new Error("Truck owner not found in this workspace.");
    }
    const slipNumber = await getNextDocumentNumber(ctx.tenantId, "BRK", tx, { prefix: "BRK" });
    const calc = computeBrokerLoad(input);
    await tx.insert(modBrokerLoads).values({
      id, tenantId: ctx.tenantId, slipNumber,
      truckNumber: input.truckNumber.toUpperCase(),
      ownerPartyId: input.ownerPartyId ?? null,
      originCity: input.originCity, destinationCity: input.destinationCity,
      grossFreight: calc.gross,
      advancePaid: toMoneyString(input.advancePaid),
      dieselDeduction: toMoneyString(input.dieselDeduction),
      dalaliPct: toMoneyString(input.dalaliPct),
      dalaliAmount: calc.dalaliAmount,
      balancePayable: calc.balancePayable,
      status: "OPEN", createdBy: ctx.userId,
    });
    await appendAuditLog({ tenantId: ctx.tenantId, actorUserId: ctx.userId, actorRole: ctx.tenantRole, action: "broker.load_created", resourceType: "mod_broker_load", resourceId: id, ipAddress: ctx.ipAddress, userAgent: ctx.userAgent, payload: { slipNumber, balancePayable: calc.balancePayable } }, tx);
    return { ok: true, id, slipNumber, balancePayable: calc.balancePayable };
  });
  revalidatePath("/broker");
  return res;
}

export async function settleBrokerLoadAction(rawId: string) {
  const ctx = await requireActionContext({ moduleKey: "vertical_dalali", permission: "finalize", rateLimitBucket: "broker:settle" });
  const id = uuidSchema.parse(rawId);
  await db.transaction(async (tx) => {
    const [existing] = await tx.select({ id: modBrokerLoads.id, status: modBrokerLoads.status }).from(modBrokerLoads).where(and(eq(modBrokerLoads.id, id), eq(modBrokerLoads.tenantId, ctx.tenantId))).limit(1).for("update");
    if (!existing) throw new Error("Truck hire slip not found.");
    if (existing.status === "SETTLED") throw new Error("Slip is already settled.");
    await tx.update(modBrokerLoads).set({ status: "SETTLED", updatedAt: new Date() }).where(and(eq(modBrokerLoads.id, id), eq(modBrokerLoads.tenantId, ctx.tenantId)));
    await appendAuditLog({ tenantId: ctx.tenantId, actorUserId: ctx.userId, actorRole: ctx.tenantRole, action: "broker.load_settled", resourceType: "mod_broker_load", resourceId: id, ipAddress: ctx.ipAddress, userAgent: ctx.userAgent }, tx);
  });
  revalidatePath("/broker");
  return { ok: true };
}

export async function createFleetTripAction(raw: unknown) {
  const ctx = await requireActionContext({ moduleKey: "vertical_dalali", permission: "write", rateLimitBucket: "fleet:trip" });
  const input = z.object({
    vehicleNumber: z.string().min(4).max(32),
    routeLabel: z.string().min(2).max(120),
    vendorPartyId: z.string().uuid().optional().nullable(),
    revenueAmount: z.coerce.number().min(0).max(100_000_000),
    vendorHireCost: z.coerce.number().min(0).max(100_000_000).default(0),
    fuelCost: z.coerce.number().min(0).max(100_000_000).default(0),
    tollCost: z.coerce.number().min(0).max(100_000_000).default(0),
    otherCost: z.coerce.number().min(0).max(100_000_000).default(0),
  }).strict().parse(raw);

  const id = nodeCrypto.randomUUID();
  const res = await db.transaction(async (tx) => {
    if (input.vendorPartyId) {
      const [p] = await tx.select({ id: coreParties.id }).from(coreParties).where(and(eq(coreParties.id, input.vendorPartyId), eq(coreParties.tenantId, ctx.tenantId))).limit(1);
      if (!p) throw new Error("Vendor not found in this workspace.");
    }
    const tripNumber = await getNextDocumentNumber(ctx.tenantId, "TRP", tx, { prefix: "TRP" });
    const { netProfit } = computeFleetTripProfit(input);
    await tx.insert(modFleetTrips).values({
      id, tenantId: ctx.tenantId, tripNumber,
      vehicleNumber: input.vehicleNumber.toUpperCase(),
      routeLabel: input.routeLabel,
      vendorPartyId: input.vendorPartyId ?? null,
      revenueAmount: toMoneyString(input.revenueAmount),
      vendorHireCost: toMoneyString(input.vendorHireCost),
      fuelCost: toMoneyString(input.fuelCost),
      tollCost: toMoneyString(input.tollCost),
      otherCost: toMoneyString(input.otherCost),
      netProfit, reconciled: false, createdBy: ctx.userId,
    });
    await appendAuditLog({ tenantId: ctx.tenantId, actorUserId: ctx.userId, actorRole: ctx.tenantRole, action: "fleet.trip_created", resourceType: "mod_fleet_trip", resourceId: id, ipAddress: ctx.ipAddress, userAgent: ctx.userAgent, payload: { tripNumber, netProfit } }, tx);
    return { ok: true, id, tripNumber, netProfit };
  });
  revalidatePath("/broker");
  return res;
}

export async function reconcileFleetTripAction(rawId: string) {
  const ctx = await requireActionContext({ moduleKey: "vertical_dalali", permission: "finalize", rateLimitBucket: "fleet:reconcile" });
  const id = uuidSchema.parse(rawId);
  await db.transaction(async (tx) => {
    const [existing] = await tx.select({ id: modFleetTrips.id, reconciled: modFleetTrips.reconciled }).from(modFleetTrips).where(and(eq(modFleetTrips.id, id), eq(modFleetTrips.tenantId, ctx.tenantId))).limit(1).for("update");
    if (!existing) throw new Error("Fleet trip not found.");
    if (existing.reconciled) throw new Error("Trip is already reconciled.");
    await tx.update(modFleetTrips).set({ reconciled: true, updatedAt: new Date() }).where(and(eq(modFleetTrips.id, id), eq(modFleetTrips.tenantId, ctx.tenantId)));
    await appendAuditLog({ tenantId: ctx.tenantId, actorUserId: ctx.userId, actorRole: ctx.tenantRole, action: "fleet.trip_reconciled", resourceType: "mod_fleet_trip", resourceId: id, ipAddress: ctx.ipAddress, userAgent: ctx.userAgent }, tx);
  });
  revalidatePath("/broker");
  return { ok: true };
}

// ---------- 2. warehouse_gate (/gate) ----------

export async function gateCheckInAction(raw: unknown) {
  const ctx = await requireActionContext({ moduleKey: "warehouse_gate", permission: "write", rateLimitBucket: "gate:in" });
  const input = z.object({
    vehicleNumber: z.string().min(4).max(32),
    transporterName: z.string().min(2).max(140),
    driverPhone: z.string().max(32).optional().default(""),
    purpose: z.enum(["INWARD", "OUTWARD"]).default("INWARD"),
    dockNumber: z.string().max(24).optional().default(""),
    freeHours: z.coerce.number().int().min(1).max(72).optional(),
    detentionRatePerHr: z.coerce.number().min(0).max(10_000).optional(),
    notes: z.string().max(300).optional().default(""),
  }).strict().parse(raw);

  const id = nodeCrypto.randomUUID();
  const res = await db.transaction(async (tx) => {
    const [mod] = await tx.select({ configJson: tenantModules.configJson }).from(tenantModules).where(and(eq(tenantModules.tenantId, ctx.tenantId), eq(tenantModules.moduleKey, "warehouse_gate"))).limit(1);
    const cfg = (mod?.configJson ?? {}) as Record<string, unknown>;
    const rawFree = Number(cfg.defaultFreeHours ?? 4);
    const rawDet = Number(cfg.defaultDetentionRate ?? 250);
    const freeHours = input.freeHours ?? (Number.isFinite(rawFree) ? Math.max(0, Math.min(168, Math.floor(rawFree))) : 4);
    const detentionRatePerHr = toMoneyString(input.detentionRatePerHr ?? (Number.isFinite(rawDet) && rawDet >= 0 ? rawDet : 250));
    const passNumber = await getNextDocumentNumber(ctx.tenantId, "GAT", tx, { prefix: "GAT" });
    await tx.insert(modGateEntries).values({
      id, tenantId: ctx.tenantId, passNumber,
      vehicleNumber: input.vehicleNumber.toUpperCase(),
      transporterName: input.transporterName,
      driverPhone: input.driverPhone || null,
      purpose: input.purpose,
      dockNumber: input.dockNumber || null,
      freeHours, detentionRatePerHr,
      gateInAt: new Date(), status: "INSIDE",
      notes: input.notes || null, createdBy: ctx.userId,
    });
    await appendAuditLog({ tenantId: ctx.tenantId, actorUserId: ctx.userId, actorRole: ctx.tenantRole, action: "gate.checked_in", resourceType: "mod_gate_entry", resourceId: id, ipAddress: ctx.ipAddress, userAgent: ctx.userAgent, payload: { passNumber, vehicleNumber: input.vehicleNumber.toUpperCase() } }, tx);
    return { ok: true, id, passNumber };
  });
  revalidatePath("/gate");
  return res;
}

export async function gateCheckOutAction(rawId: string) {
  const ctx = await requireActionContext({ moduleKey: "warehouse_gate", permission: "write", rateLimitBucket: "gate:out" });
  const id = uuidSchema.parse(rawId);
  const res = await db.transaction(async (tx) => {
    const [entry] = await tx.select().from(modGateEntries).where(and(eq(modGateEntries.id, id), eq(modGateEntries.tenantId, ctx.tenantId))).limit(1).for("update");
    if (!entry) throw new Error("Gate pass not found.");
    if (entry.status !== "INSIDE") throw new Error("Vehicle already exited.");
    const gateOutAt = new Date();
    const { tatMinutes, detentionAmount } = computeGateDetention({
      gateInAt: new Date(entry.gateInAt),
      gateOutAt,
      freeHours: entry.freeHours,
      detentionRatePerHr: entry.detentionRatePerHr,
    });
    await tx.update(modGateEntries).set({ gateOutAt, tatMinutes, detentionAmount, status: "EXITED" }).where(eq(modGateEntries.id, entry.id));
    await appendAuditLog({ tenantId: ctx.tenantId, actorUserId: ctx.userId, actorRole: ctx.tenantRole, action: "gate.checked_out", resourceType: "mod_gate_entry", resourceId: entry.id, ipAddress: ctx.ipAddress, userAgent: ctx.userAgent, payload: { tatMinutes, detentionAmount } }, tx);
    return { ok: true, tatMinutes, detentionAmount };
  });
  revalidatePath("/gate");
  return res;
}

// ---------- 3. rmc_supply (/rmc) ----------

export async function createRmcChalanAction(raw: unknown) {
  const ctx = await requireActionContext({ moduleKey: "rmc_supply", permission: "write", rateLimitBucket: "rmc:chalan" });
  const input = z.object({
    partyId: z.string().uuid().optional().nullable(),
    siteName: z.string().min(2).max(160),
    mixGrade: z.string().min(2).max(48),
    mixerVehicle: z.string().min(4).max(32),
    qtyCum: z.coerce.number().min(0.0001).max(1000),
    ratePerCum: z.coerce.number().min(0).max(100_000),
    slumpMm: z.string().max(24).optional().default(""),
  }).strict().parse(raw);

  const id = nodeCrypto.randomUUID();
  const res = await db.transaction(async (tx) => {
    if (input.partyId) {
      const [p] = await tx.select({ id: coreParties.id }).from(coreParties).where(and(eq(coreParties.id, input.partyId), eq(coreParties.tenantId, ctx.tenantId))).limit(1);
      if (!p) throw new Error("Customer/contractor not found.");
    }
    const chalanNumber = await getNextDocumentNumber(ctx.tenantId, "RMC", tx, { prefix: "RMC" });
    const qtyStr = toQtyString(input.qtyCum);
    const rateStr = toMoneyString(input.ratePerCum);
    const totalAmount = assertMoneyFitsDecimal12(mulQtyByRate(qtyStr, rateStr), "Chalan total");
    await tx.insert(modRmcChalans).values({
      id, tenantId: ctx.tenantId, chalanNumber,
      partyId: input.partyId ?? null,
      siteName: input.siteName, mixGrade: input.mixGrade.toUpperCase(),
      mixerVehicle: input.mixerVehicle.toUpperCase(),
      qtyCum: qtyStr, ratePerCum: rateStr, totalAmount,
      slumpMm: input.slumpMm || null, status: "DISPATCHED", createdBy: ctx.userId,
    });
    await appendAuditLog({ tenantId: ctx.tenantId, actorUserId: ctx.userId, actorRole: ctx.tenantRole, action: "rmc.chalan_created", resourceType: "mod_rmc_chalan", resourceId: id, ipAddress: ctx.ipAddress, userAgent: ctx.userAgent, payload: { chalanNumber, totalAmount } }, tx);
    return { ok: true, id, chalanNumber, totalAmount };
  });
  revalidatePath("/rmc");
  return res;
}

export async function confirmRmcDeliveryAction(raw: unknown) {
  const ctx = await requireActionContext({ moduleKey: "rmc_supply", permission: "write", rateLimitBucket: "rmc:receive" });
  const input = z.object({ id: uuidSchema, receivedBy: z.string().min(2).max(120) }).strict().parse(raw);
  await db.transaction(async (tx) => {
    const [existing] = await tx.select({ id: modRmcChalans.id, status: modRmcChalans.status }).from(modRmcChalans).where(and(eq(modRmcChalans.id, input.id), eq(modRmcChalans.tenantId, ctx.tenantId))).limit(1).for("update");
    if (!existing) throw new Error("RMC chalan not found.");
    if (existing.status !== "DISPATCHED") {
      throw new Error(`Chalan is already ${existing.status}.`);
    }
    await tx.update(modRmcChalans).set({ status: "RECEIVED", receivedBy: input.receivedBy, receivedAt: new Date() }).where(and(eq(modRmcChalans.id, input.id), eq(modRmcChalans.tenantId, ctx.tenantId)));
    await appendAuditLog({ tenantId: ctx.tenantId, actorUserId: ctx.userId, actorRole: ctx.tenantRole, action: "rmc.delivered", resourceType: "mod_rmc_chalan", resourceId: input.id, ipAddress: ctx.ipAddress, userAgent: ctx.userAgent, payload: { receivedBy: input.receivedBy } }, tx);
  });
  revalidatePath("/rmc");
  return { ok: true };
}

// ---------- 4. clinic_ipd (/ipd) ----------

export async function createIpdAdmissionAction(raw: unknown) {
  const ctx = await requireActionContext({ moduleKey: "clinic_ipd", permission: "write", rateLimitBucket: "ipd:admit" });
  const input = z.object({
    patientName: z.string().min(2).max(160),
    patientPhone: z.string().max(32).optional().default(""),
    wardBed: z.string().min(1).max(48),
    doctorName: z.string().min(2).max(140),
    diagnosisOrOt: z.string().max(240).optional().default(""),
    tpaInsurer: z.string().max(140).optional().default(""),
    estimatedAmount: z.coerce.number().min(0).max(100_000_000).default(0),
  }).strict().parse(raw);

  const id = nodeCrypto.randomUUID();
  const res = await db.transaction(async (tx) => {
    const admissionNumber = await getNextDocumentNumber(ctx.tenantId, "IPD", tx, { prefix: "IPD" });
    await tx.insert(modIpdAdmissions).values({
      id, tenantId: ctx.tenantId, admissionNumber,
      patientName: input.patientName, patientPhone: input.patientPhone || null,
      wardBed: input.wardBed, doctorName: input.doctorName,
      diagnosisOrOt: input.diagnosisOrOt || null,
      tpaInsurer: input.tpaInsurer || null,
      tpaStatus: input.tpaInsurer ? "PENDING" : "NONE",
      estimatedAmount: toMoneyString(input.estimatedAmount),
      approvedAmount: "0.00", status: "ADMITTED",
      admittedAt: new Date(), createdBy: ctx.userId,
    });
    await appendAuditLog({ tenantId: ctx.tenantId, actorUserId: ctx.userId, actorRole: ctx.tenantRole, action: "ipd.admitted", resourceType: "mod_ipd_admission", resourceId: id, ipAddress: ctx.ipAddress, userAgent: ctx.userAgent, payload: { admissionNumber } }, tx);
    return { ok: true, id, admissionNumber };
  });
  revalidatePath("/ipd");
  return res;
}

export async function updateIpdStatusAction(raw: unknown) {
  const ctx = await requireActionContext({ moduleKey: "clinic_ipd", permission: "write", rateLimitBucket: "ipd:update" });
  const input = z.object({
    id: uuidSchema,
    tpaStatus: z.enum(["NONE", "PENDING", "APPROVED", "QUERY", "SETTLED"]).optional(),
    approvedAmount: z.coerce.number().min(0).max(100_000_000).optional(),
    discharge: z.boolean().optional(),
  }).strict().parse(raw);

  await db.transaction(async (tx) => {
    const [existing] = await tx.select({ id: modIpdAdmissions.id, status: modIpdAdmissions.status }).from(modIpdAdmissions).where(and(eq(modIpdAdmissions.id, input.id), eq(modIpdAdmissions.tenantId, ctx.tenantId))).limit(1).for("update");
    if (!existing) throw new Error("IPD admission not found.");
    if (input.discharge && existing.status === "DISCHARGED") {
      throw new Error("Patient is already discharged.");
    }
    await tx.update(modIpdAdmissions).set({
      ...(input.tpaStatus ? { tpaStatus: input.tpaStatus } : {}),
      ...(input.approvedAmount !== undefined ? { approvedAmount: toMoneyString(input.approvedAmount) } : {}),
      ...(input.discharge ? { status: "DISCHARGED", dischargedAt: new Date() } : {}),
    }).where(and(eq(modIpdAdmissions.id, input.id), eq(modIpdAdmissions.tenantId, ctx.tenantId)));
    await appendAuditLog({ tenantId: ctx.tenantId, actorUserId: ctx.userId, actorRole: ctx.tenantRole, action: "ipd.updated", resourceType: "mod_ipd_admission", resourceId: input.id, ipAddress: ctx.ipAddress, userAgent: ctx.userAgent, payload: input }, tx);
  });
  revalidatePath("/ipd");
  return { ok: true };
}

export async function markLabReferralSharedAction(rawId: string) {
  const ctx = await requireActionContext({ moduleKey: "clinic_ipd", permission: "write", rateLimitBucket: "lab:share" });
  const id = uuidSchema.parse(rawId);
  await db.transaction(async (tx) => {
    const [existing] = await tx.select({ id: modLabReferrals.id, status: modLabReferrals.status }).from(modLabReferrals).where(and(eq(modLabReferrals.id, id), eq(modLabReferrals.tenantId, ctx.tenantId))).limit(1).for("update");
    if (!existing) throw new Error("Lab referral not found.");
    if (existing.status === "SHARED") throw new Error("Report is already marked shared.");
    if (existing.status === "PENDING") throw new Error("Cannot share a report before it is marked REPORT_READY.");
    await tx.update(modLabReferrals).set({ status: "SHARED" }).where(and(eq(modLabReferrals.id, id), eq(modLabReferrals.tenantId, ctx.tenantId)));
    await appendAuditLog({ tenantId: ctx.tenantId, actorUserId: ctx.userId, actorRole: ctx.tenantRole, action: "lab.report_shared", resourceType: "mod_lab_referral", resourceId: id, ipAddress: ctx.ipAddress, userAgent: ctx.userAgent }, tx);
  });
  revalidatePath("/ipd");
  return { ok: true };
}

export async function createLabReferralAction(raw: unknown) {
  const ctx = await requireActionContext({ moduleKey: "clinic_ipd", permission: "write", rateLimitBucket: "lab:referral" });
  const input = z.object({
    sampleCode: z.string().min(2).max(64),
    patientName: z.string().min(2).max(160),
    patientPhone: z.string().max(32).optional().default(""),
    testPanel: z.string().min(2).max(180),
    referringDoctor: z.string().min(2).max(140),
    billAmount: z.coerce.number().min(0).max(1_000_000),
    referralPct: z.coerce.number().min(0).max(50).default(15),
  }).strict().parse(raw);

  const sampleCode = input.sampleCode.trim().toUpperCase();
  const id = nodeCrypto.randomUUID();
  const billStr = toMoneyString(input.billAmount);
  const referralAmount = percentOfMoney(billStr, input.referralPct);
  try {
    await db.transaction(async (tx) => {
      await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, ctx.tenantId)).limit(1).for("update");
      const [dup] = await tx.select({ id: modLabReferrals.id }).from(modLabReferrals).where(and(eq(modLabReferrals.tenantId, ctx.tenantId), eq(modLabReferrals.sampleCode, sampleCode))).limit(1);
      if (dup) throw new Error(`Sample code "${sampleCode}" already exists.`);
      await tx.insert(modLabReferrals).values({
        id, tenantId: ctx.tenantId, sampleCode,
        patientName: input.patientName, patientPhone: input.patientPhone || null,
        testPanel: input.testPanel, referringDoctor: input.referringDoctor,
        billAmount: billStr, referralPct: toMoneyString(input.referralPct),
        referralAmount, reportIngestSource: "MANUAL", status: "PENDING", createdBy: ctx.userId,
      });
      await appendAuditLog({ tenantId: ctx.tenantId, actorUserId: ctx.userId, actorRole: ctx.tenantRole, action: "lab.referral_created", resourceType: "mod_lab_referral", resourceId: id, ipAddress: ctx.ipAddress, userAgent: ctx.userAgent, payload: { sampleCode, referralAmount } }, tx);
    });
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw new Error(`Sample code "${sampleCode}" already exists.`);
    }
    throw err;
  }
  revalidatePath("/ipd");
  return { ok: true, id, referralAmount };
}

// ---------- 5. events_catering (/events) ----------

export async function createEventBookingAction(raw: unknown) {
  const ctx = await requireActionContext({ moduleKey: "events_catering", permission: "write", rateLimitBucket: "events:book" });
  const input = z.object({
    eventName: z.string().min(2).max(180),
    clientName: z.string().min(2).max(160),
    clientPhone: z.string().max(32).optional().default(""),
    venue: z.string().min(2).max(180),
    eventDate: isoDateSchema,
    returnDate: isoDateSchema,
    quotedAmount: z.coerce.number().min(0).max(100_000_000),
    itemName: z.string().min(2).max(160),
    qtyIssued: z.coerce.number().int().min(1).max(100_000),
    damageRate: z.coerce.number().min(0).max(100_000).default(100),
  }).strict().parse(raw);
  if (input.returnDate < input.eventDate) {
    throw new Error("Return date cannot be earlier than the event date.");
  }

  const id = nodeCrypto.randomUUID();
  const res = await db.transaction(async (tx) => {
    const bookingNumber = await getNextDocumentNumber(ctx.tenantId, "EVT", tx, { prefix: "EVT" });
    await tx.insert(modEventBookings).values({
      id, tenantId: ctx.tenantId, bookingNumber,
      eventName: input.eventName, clientName: input.clientName,
      clientPhone: input.clientPhone || null, venue: input.venue,
      eventDate: input.eventDate, returnDate: input.returnDate,
      quotedAmount: toMoneyString(input.quotedAmount),
      damageCharge: "0.00", status: "BOOKED", createdBy: ctx.userId,
    });
    await tx.insert(modEventBookingItems).values({
      id: nodeCrypto.randomUUID(), tenantId: ctx.tenantId, bookingId: id,
      itemName: input.itemName, qtyIssued: input.qtyIssued,
      qtyReturned: 0, qtyDamaged: 0, damageRate: toMoneyString(input.damageRate),
    });
    await appendAuditLog({ tenantId: ctx.tenantId, actorUserId: ctx.userId, actorRole: ctx.tenantRole, action: "events.booked", resourceType: "mod_event_booking", resourceId: id, ipAddress: ctx.ipAddress, userAgent: ctx.userAgent, payload: { bookingNumber, eventDate: input.eventDate } }, tx);
    return { ok: true, id, bookingNumber };
  });
  revalidatePath("/events");
  return res;
}

export async function addEventItemAction(raw: unknown) {
  const ctx = await requireActionContext({ moduleKey: "events_catering", permission: "write", rateLimitBucket: "events:item" });
  const input = z.object({
    bookingId: uuidSchema,
    itemName: z.string().min(2).max(160),
    qtyIssued: z.coerce.number().int().min(1).max(100_000),
    damageRate: z.coerce.number().min(0).max(100_000).default(100),
  }).strict().parse(raw);

  const id = nodeCrypto.randomUUID();
  await db.transaction(async (tx) => {
    const [bkg] = await tx.select({ id: modEventBookings.id, status: modEventBookings.status }).from(modEventBookings).where(and(eq(modEventBookings.id, input.bookingId), eq(modEventBookings.tenantId, ctx.tenantId))).limit(1).for("update");
    if (!bkg) throw new Error("Event booking not found.");
    if (bkg.status === "SETTLED") throw new Error("Cannot add items to a settled booking.");
    await tx.insert(modEventBookingItems).values({
      id, tenantId: ctx.tenantId, bookingId: bkg.id,
      itemName: input.itemName, qtyIssued: input.qtyIssued,
      qtyReturned: 0, qtyDamaged: 0, damageRate: toMoneyString(input.damageRate),
    });
    await appendAuditLog({ tenantId: ctx.tenantId, actorUserId: ctx.userId, actorRole: ctx.tenantRole, action: "events.item_added", resourceType: "mod_event_booking", resourceId: bkg.id, ipAddress: ctx.ipAddress, userAgent: ctx.userAgent, payload: { itemName: input.itemName, qtyIssued: input.qtyIssued } }, tx);
  });
  revalidatePath("/events");
  return { ok: true, id };
}

export async function recordEventReturnAction(raw: unknown) {
  const ctx = await requireActionContext({ moduleKey: "events_catering", permission: "write", rateLimitBucket: "events:return" });
  const input = z.object({
    itemId: uuidSchema,
    qtyReturned: z.coerce.number().int().min(0).max(100_000),
    qtyDamaged: z.coerce.number().int().min(0).max(100_000),
  }).strict().parse(raw);

  const res = await db.transaction(async (tx) => {
    const [peek] = await tx.select({ bookingId: modEventBookingItems.bookingId }).from(modEventBookingItems).where(and(eq(modEventBookingItems.id, input.itemId), eq(modEventBookingItems.tenantId, ctx.tenantId))).limit(1);
    if (!peek) throw new Error("Event item not found.");

    // Always lock parent booking row FIRST to serialize sibling-item return damage sums
    const [bkg] = await tx.select().from(modEventBookings).where(and(eq(modEventBookings.id, peek.bookingId), eq(modEventBookings.tenantId, ctx.tenantId))).limit(1).for("update");
    if (!bkg) throw new Error("Event booking not found.");
    if (bkg.status === "SETTLED") throw new Error("Cannot record returns on a settled booking.");

    const [item] = await tx.select().from(modEventBookingItems).where(and(eq(modEventBookingItems.id, input.itemId), eq(modEventBookingItems.tenantId, ctx.tenantId))).limit(1).for("update");
    if (!item) throw new Error("Event item not found.");
    if (input.qtyReturned + input.qtyDamaged > item.qtyIssued) {
      throw new Error(`Returned + damaged (${input.qtyReturned + input.qtyDamaged}) cannot exceed issued quantity (${item.qtyIssued}).`);
    }

    await tx.update(modEventBookingItems).set({ qtyReturned: input.qtyReturned, qtyDamaged: input.qtyDamaged }).where(eq(modEventBookingItems.id, item.id));
    const allItems = await tx.select().from(modEventBookingItems).where(and(eq(modEventBookingItems.bookingId, item.bookingId), eq(modEventBookingItems.tenantId, ctx.tenantId)));
    const totalDamage = assertMoneyFitsDecimal12(
      allItems.reduce(
        (acc, row) => addMoney(acc, mulQtyByRate(toQtyString(row.qtyDamaged), row.damageRate)),
        "0.00",
      ),
      "Total damage charge",
    );
    const allReturned = allItems.every(
      (row) => row.qtyReturned + row.qtyDamaged >= row.qtyIssued,
    );
    const [currentBkg] = await tx
      .select({ status: modEventBookings.status })
      .from(modEventBookings)
      .where(and(eq(modEventBookings.id, item.bookingId), eq(modEventBookings.tenantId, ctx.tenantId)))
      .limit(1);
    const nextStatus = allReturned
      ? "RETURNED"
      : currentBkg?.status === "DISPATCHED"
        ? "DISPATCHED"
        : "BOOKED";
    await tx
      .update(modEventBookings)
      .set({ damageCharge: totalDamage, status: nextStatus })
      .where(and(eq(modEventBookings.id, item.bookingId), eq(modEventBookings.tenantId, ctx.tenantId)));
    await appendAuditLog({ tenantId: ctx.tenantId, actorUserId: ctx.userId, actorRole: ctx.tenantRole, action: "events.returned", resourceType: "mod_event_booking", resourceId: item.bookingId, ipAddress: ctx.ipAddress, userAgent: ctx.userAgent, payload: { damageCharge: totalDamage } }, tx);
    return { ok: true, damageCharge: totalDamage };
  });
  revalidatePath("/events");
  return res;
}

export async function settleEventBookingAction(rawId: string) {
  const ctx = await requireActionContext({ moduleKey: "events_catering", permission: "finalize", rateLimitBucket: "events:settle" });
  const id = uuidSchema.parse(rawId);
  await db.transaction(async (tx) => {
    const [bkg] = await tx.select({ id: modEventBookings.id, status: modEventBookings.status }).from(modEventBookings).where(and(eq(modEventBookings.id, id), eq(modEventBookings.tenantId, ctx.tenantId))).limit(1).for("update");
    if (!bkg) throw new Error("Event booking not found.");
    if (bkg.status === "SETTLED") throw new Error("Booking is already settled.");
    const items = await tx
      .select({ qtyIssued: modEventBookingItems.qtyIssued, qtyReturned: modEventBookingItems.qtyReturned, qtyDamaged: modEventBookingItems.qtyDamaged })
      .from(modEventBookingItems)
      .where(and(eq(modEventBookingItems.bookingId, id), eq(modEventBookingItems.tenantId, ctx.tenantId)));
    const hasUnreturned = items.some((row) => row.qtyReturned + row.qtyDamaged < row.qtyIssued);
    if (hasUnreturned) {
      throw new Error("Record returned or damaged quantities for all issued items before settling.");
    }
    await tx.update(modEventBookings).set({ status: "SETTLED" }).where(and(eq(modEventBookings.id, id), eq(modEventBookings.tenantId, ctx.tenantId)));
    await appendAuditLog({ tenantId: ctx.tenantId, actorUserId: ctx.userId, actorRole: ctx.tenantRole, action: "events.settled", resourceType: "mod_event_booking", resourceId: id, ipAddress: ctx.ipAddress, userAgent: ctx.userAgent }, tx);
  });
  revalidatePath("/events");
  return { ok: true };
}

// ---------- 6. route_deposits (/jars) ----------

export async function createJarAccountAction(raw: unknown) {
  const ctx = await requireActionContext({ moduleKey: "route_deposits", permission: "write", rateLimitBucket: "jars:acc" });
  const input = z.object({
    customerName: z.string().min(2).max(160),
    phone: z.string().max(32).optional().default(""),
    routeName: z.string().min(2).max(80),
    ratePerJar: z.coerce.number().min(0).max(500).default(30),
    depositHeld: z.coerce.number().min(0).max(100_000).default(0),
  }).strict().parse(raw);

  const id = nodeCrypto.randomUUID();
  await db.transaction(async (tx) => {
    await tx.insert(modJarAccounts).values({
      id, tenantId: ctx.tenantId,
      customerName: input.customerName, phone: input.phone || null,
      routeName: input.routeName, ratePerJar: toMoneyString(input.ratePerJar),
      depositHeld: toMoneyString(input.depositHeld), jarsBalance: 0, totalBilled: "0.00",
    });
    await appendAuditLog({ tenantId: ctx.tenantId, actorUserId: ctx.userId, actorRole: ctx.tenantRole, action: "jars.account_created", resourceType: "mod_jar_account", resourceId: id, ipAddress: ctx.ipAddress, userAgent: ctx.userAgent }, tx);
  });
  revalidatePath("/jars");
  return { ok: true, id };
}

export async function logJarMovementAction(raw: unknown) {
  const ctx = await requireActionContext({ moduleKey: "route_deposits", permission: "write", rateLimitBucket: "jars:move" });
  const input = z.object({
    accountId: uuidSchema,
    jarsDelivered: z.coerce.number().int().min(0).max(500),
    emptiesReturned: z.coerce.number().int().min(0).max(500),
    notes: z.string().max(240).optional().default(""),
  }).strict().parse(raw);

  const res = await db.transaction(async (tx) => {
    if (input.jarsDelivered === 0 && input.emptiesReturned === 0) {
      throw new Error("Enter at least 1 delivered jar or 1 returned empty jar.");
    }
    const [acc] = await tx.select().from(modJarAccounts).where(and(eq(modJarAccounts.id, input.accountId), eq(modJarAccounts.tenantId, ctx.tenantId))).limit(1).for("update");
    if (!acc) throw new Error("Customer route account not found.");
    const maxReturnable = acc.jarsBalance + input.jarsDelivered;
    if (input.emptiesReturned > maxReturnable) {
      throw new Error(`Empties returned (${input.emptiesReturned}) exceeds jars with customer (${maxReturnable}).`);
    }
    const balanceAfter = maxReturnable - input.emptiesReturned;
    const chargeAmount = mulQtyByRate(toQtyString(input.jarsDelivered), acc.ratePerJar);
    const totalBilled = assertMoneyFitsDecimal12(addMoney(acc.totalBilled, chargeAmount), "Total billed");
    await tx.update(modJarAccounts).set({ jarsBalance: balanceAfter, totalBilled, updatedAt: new Date() }).where(eq(modJarAccounts.id, acc.id));
    await tx.insert(modJarTxns).values({
      id: nodeCrypto.randomUUID(), tenantId: ctx.tenantId, accountId: acc.id,
      jarsDelivered: input.jarsDelivered, emptiesReturned: input.emptiesReturned,
      chargeAmount, balanceAfter, notes: input.notes || null, createdBy: ctx.userId,
    });
    await appendAuditLog({ tenantId: ctx.tenantId, actorUserId: ctx.userId, actorRole: ctx.tenantRole, action: "jars.logged", resourceType: "mod_jar_account", resourceId: acc.id, ipAddress: ctx.ipAddress, userAgent: ctx.userAgent, payload: { balanceAfter, chargeAmount } }, tx);
    return { ok: true, balanceAfter, chargeAmount };
  });
  revalidatePath("/jars");
  return res;
}

// ---------- 7. solar_pipeline (/solar) ----------

const SOLAR_STAGES = ["LEAD", "SURVEY", "QUOTATION", "NET_METER_APPLIED", "INSTALLED", "COMMISSIONED", "AMC_ACTIVE"] as const;

export async function createSolarProjectAction(raw: unknown) {
  const ctx = await requireActionContext({ moduleKey: "solar_pipeline", permission: "write", rateLimitBucket: "solar:create" });
  const input = z.object({
    ownerName: z.string().min(2).max(160),
    ownerPhone: z.string().max(32).optional().default(""),
    city: z.string().min(2).max(100).default("Nagpur"),
    capacityKw: z.coerce.number().min(0.0001).max(10_000),
    discomConsumerNo: z.string().min(4).max(64),
    projectValue: z.coerce.number().min(0).max(100_000_000),
    subsidyAmount: z.coerce.number().min(0).max(10_000_000).default(0),
  }).strict().parse(raw);

  const id = nodeCrypto.randomUUID();
  const res = await db.transaction(async (tx) => {
    const projectCode = await getNextDocumentNumber(ctx.tenantId, "SOL", tx, { prefix: "SOL" });
    await tx.insert(modSolarProjects).values({
      id, tenantId: ctx.tenantId, projectCode,
      ownerName: input.ownerName, ownerPhone: input.ownerPhone || null,
      city: input.city, capacityKw: toQtyString(input.capacityKw),
      discomConsumerNo: input.discomConsumerNo,
      projectValue: toMoneyString(input.projectValue),
      subsidyAmount: toMoneyString(input.subsidyAmount),
      stage: "LEAD", createdBy: ctx.userId,
    });
    await appendAuditLog({ tenantId: ctx.tenantId, actorUserId: ctx.userId, actorRole: ctx.tenantRole, action: "solar.project_created", resourceType: "mod_solar_project", resourceId: id, ipAddress: ctx.ipAddress, userAgent: ctx.userAgent, payload: { projectCode } }, tx);
    return { ok: true, id, projectCode };
  });
  revalidatePath("/solar");
  return res;
}

export async function advanceSolarStageAction(raw: unknown) {
  const ctx = await requireActionContext({ moduleKey: "solar_pipeline", permission: "write", rateLimitBucket: "solar:stage" });
  const input = z.object({
    id: uuidSchema,
    stage: z.enum(SOLAR_STAGES),
    netMeterRef: z.string().max(64).optional(),
    nextCleaningDue: z.union([z.literal(""), isoDateSchema]).optional(),
  }).strict().parse(raw);

  await db.transaction(async (tx) => {
    const [existing] = await tx.select({ id: modSolarProjects.id }).from(modSolarProjects).where(and(eq(modSolarProjects.id, input.id), eq(modSolarProjects.tenantId, ctx.tenantId))).limit(1).for("update");
    if (!existing) throw new Error("Solar project not found.");
    await tx.update(modSolarProjects).set({
      stage: input.stage,
      ...(input.netMeterRef !== undefined ? { netMeterRef: input.netMeterRef || null } : {}),
      ...(input.nextCleaningDue !== undefined ? { nextCleaningDue: input.nextCleaningDue || null } : {}),
      updatedAt: new Date(),
    }).where(and(eq(modSolarProjects.id, input.id), eq(modSolarProjects.tenantId, ctx.tenantId)));
    await appendAuditLog({ tenantId: ctx.tenantId, actorUserId: ctx.userId, actorRole: ctx.tenantRole, action: "solar.stage_updated", resourceType: "mod_solar_project", resourceId: input.id, ipAddress: ctx.ipAddress, userAgent: ctx.userAgent, payload: { stage: input.stage } }, tx);
  });
  revalidatePath("/solar");
  return { ok: true };
}

// ---------- 8. agro_mill (/mill) ----------

export async function createMillRunAction(raw: unknown) {
  const ctx = await requireActionContext({ moduleKey: "agro_mill", permission: "write", rateLimitBucket: "mill:run" });
  const input = z.object({
    commodity: z.string().min(2).max(120),
    weighbridgeTicket: z.string().max(64).optional().default(""),
    inputWeightKg: z.coerce.number().min(0.0001).max(1_000_000),
    outputWeightKg: z.coerce.number().min(0).max(1_000_000),
    byproductWeightKg: z.coerce.number().min(0).max(1_000_000).default(0),
    notes: z.string().max(240).optional().default(""),
  }).strict().parse(raw);

  const calc = computeMillYield(input);
  const ticket = input.weighbridgeTicket.trim() ? input.weighbridgeTicket.trim().toUpperCase() : null;
  const id = nodeCrypto.randomUUID();
  let res: { ok: true; id: string; runNumber: string; yieldPct: string };
  try {
    res = await db.transaction(async (tx) => {
      const runNumber = await getNextDocumentNumber(ctx.tenantId, "MIL", tx, { prefix: "MIL" });
      await tx.insert(modMillRuns).values({
        id, tenantId: ctx.tenantId, runNumber,
        commodity: input.commodity.trim(),
        weighbridgeTicket: ticket,
        source: "MANUAL",
        ...calc,
        notes: input.notes || null, createdBy: ctx.userId,
      });
      await appendAuditLog({ tenantId: ctx.tenantId, actorUserId: ctx.userId, actorRole: ctx.tenantRole, action: "mill.run_created", resourceType: "mod_mill_run", resourceId: id, ipAddress: ctx.ipAddress, userAgent: ctx.userAgent, payload: { runNumber, weighbridgeTicket: ticket, yieldPct: calc.yieldPct } }, tx);
      return { ok: true, id, runNumber, yieldPct: calc.yieldPct };
    });
  } catch (err) {
    if (ticket && isDuplicateKeyError(err)) {
      throw new Error(`Weighbridge ticket "${ticket}" has already been recorded.`);
    }
    throw err;
  }
  revalidatePath("/mill");
  return res;
}

// ---------- 9. jewellery_ledger (/jewellery) ----------

export async function recordKarigarTxnAction(raw: unknown) {
  const ctx = await requireActionContext({ moduleKey: "jewellery_ledger", permission: "write", rateLimitBucket: "jewel:karigar" });
  const input = z.object({
    karigarName: z.string().min(2).max(140),
    metal: z.enum(["GOLD_24K", "GOLD_22K", "SILVER"]).default("GOLD_22K"),
    txnType: z.enum(["ISSUE", "RECEIPT", "MELTING_LOSS"]),
    grossWeightG: z.coerce.number().min(0.0001).max(100_000),
    purityPct: z.coerce.number().min(1).max(100).default(91.6),
    makingCharge: z.coerce.number().min(0).max(10_000_000).default(0),
    notes: z.string().max(240).optional().default(""),
  }).strict().parse(raw);

  const storedPurityPct = Number(input.purityPct.toFixed(3));
  const fineWeightG = computeFineWeightG(input.grossWeightG, storedPurityPct);
  const id = nodeCrypto.randomUUID();
  await db.transaction(async (tx) => {
    await tx.insert(modJewelKarigarTxns).values({
      id, tenantId: ctx.tenantId,
      karigarName: input.karigarName.trim(), metal: input.metal, txnType: input.txnType,
      grossWeightG: toQtyString(input.grossWeightG),
      purityPct: storedPurityPct.toFixed(3),
      fineWeightG,
      makingCharge: toMoneyString(input.makingCharge),
      notes: input.notes || null, createdBy: ctx.userId,
    });
    await appendAuditLog({ tenantId: ctx.tenantId, actorUserId: ctx.userId, actorRole: ctx.tenantRole, action: "jewellery.karigar_txn", resourceType: "mod_jewel_karigar_txn", resourceId: id, ipAddress: ctx.ipAddress, userAgent: ctx.userAgent, payload: { txnType: input.txnType, fineWeightG } }, tx);
  });
  revalidatePath("/jewellery");
  return { ok: true, id, fineWeightG };
}

export async function createGoldSchemeAction(raw: unknown) {
  const ctx = await requireActionContext({ moduleKey: "jewellery_ledger", permission: "write", rateLimitBucket: "jewel:scheme" });
  const input = z.object({
    customerName: z.string().min(2).max(160),
    customerPhone: z.string().max(32).optional().default(""),
    monthlyAmount: z.coerce.number().positive().max(10_000_000),
    tenureMonths: z.coerce.number().int().min(3).max(60).default(11),
  }).strict().parse(raw);

  const id = nodeCrypto.randomUUID();
  const res = await db.transaction(async (tx) => {
    const passbookNo = await getNextDocumentNumber(ctx.tenantId, "GLD", tx, { prefix: "GLD" });
    await tx.insert(modJewelSchemes).values({
      id, tenantId: ctx.tenantId, passbookNo,
      customerName: input.customerName, customerPhone: input.customerPhone || null,
      monthlyAmount: toMoneyString(input.monthlyAmount),
      tenureMonths: input.tenureMonths, paidMonths: 0, totalCollected: "0.00",
      status: "ACTIVE", createdBy: ctx.userId,
    });
    await appendAuditLog({ tenantId: ctx.tenantId, actorUserId: ctx.userId, actorRole: ctx.tenantRole, action: "jewellery.scheme_created", resourceType: "mod_jewel_scheme", resourceId: id, ipAddress: ctx.ipAddress, userAgent: ctx.userAgent, payload: { passbookNo } }, tx);
    return { ok: true, id, passbookNo };
  });
  revalidatePath("/jewellery");
  return res;
}

export async function payGoldSchemeInstallmentAction(rawId: string) {
  const ctx = await requireActionContext({ moduleKey: "jewellery_ledger", permission: "write", rateLimitBucket: "jewel:pay" });
  const id = uuidSchema.parse(rawId);
  const res = await db.transaction(async (tx) => {
    const [s] = await tx.select().from(modJewelSchemes).where(and(eq(modJewelSchemes.id, id), eq(modJewelSchemes.tenantId, ctx.tenantId))).limit(1).for("update");
    if (!s) throw new Error("Gold scheme not found.");
    if (s.status === "MATURED") throw new Error("Scheme has already matured.");
    const paidMonths = s.paidMonths + 1;
    const totalCollected = assertMoneyFitsDecimal12(addMoney(s.totalCollected, s.monthlyAmount), "Total collected");
    const status = paidMonths >= s.tenureMonths ? "MATURED" : "ACTIVE";
    await tx.update(modJewelSchemes).set({ paidMonths, totalCollected, status, updatedAt: new Date() }).where(eq(modJewelSchemes.id, s.id));
    await appendAuditLog({ tenantId: ctx.tenantId, actorUserId: ctx.userId, actorRole: ctx.tenantRole, action: "jewellery.scheme_paid", resourceType: "mod_jewel_scheme", resourceId: s.id, ipAddress: ctx.ipAddress, userAgent: ctx.userAgent, payload: { paidMonths, totalCollected, status } }, tx);
    return { ok: true, paidMonths, totalCollected, status };
  });
  revalidatePath("/jewellery");
  return res;
}
