"use server";

import { revalidatePath } from "next/cache";
import { and, eq, gte, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  coreParties,
  modBillingInvoices,
  modRecoveryOutbox,
  tenantModules,
} from "@/db/schema";
import { requireActionContext } from "@/core/security/guard";
import { appendAuditLog } from "@/core/audit/chain";
import { compareMoney, subMoney } from "@/lib/decimal";
import { todayIsoIst } from "@/lib/date-utils";
import { parseRecoveryConfig } from "./config";
import { dispatchReminderRecord } from "./service";

const uuidSchema = z.string().uuid();

const queueReminderSchema = z
  .object({
    invoiceId: z.string().uuid(),
    language: z.enum(["en", "mr", "hi"]).default("en"),
  })
  .strict();

/**
 * Derives ALL recipient, phone, amount, and overdue fields strictly server-side
 * from tenant-scoped DB records — prevents spoofing/phishing relay via client inputs.
 */
export async function queueWhatsAppReminderAction(raw: unknown) {
  const ctx = await requireActionContext({
    moduleKey: "whatsapp_recovery",
    permission: "write",
    rateLimitBucket: "recovery:queue",
    rateLimitMax: 30,
  });
  const input = queueReminderSchema.parse(raw);

  const [modRow] = await db
    .select({ configJson: tenantModules.configJson })
    .from(tenantModules)
    .where(and(eq(tenantModules.tenantId, ctx.tenantId), eq(tenantModules.moduleKey, "whatsapp_recovery")))
    .limit(1);
  const cfg = parseRecoveryConfig(modRow?.configJson);

  const [row] = await db
    .select({
      invoiceId: modBillingInvoices.id,
      invoiceNumber: modBillingInvoices.invoiceNumber,
      partyId: coreParties.id,
      partyName: coreParties.name,
      phone: coreParties.phone,
      grandTotal: modBillingInvoices.grandTotal,
      paidAmount: modBillingInvoices.paidAmount,
      dueDate: modBillingInvoices.dueDate,
      issueDate: modBillingInvoices.issueDate,
    })
    .from(modBillingInvoices)
    .innerJoin(
      coreParties,
      and(eq(modBillingInvoices.partyId, coreParties.id), eq(coreParties.tenantId, ctx.tenantId)),
    )
    .where(
      and(
        eq(modBillingInvoices.id, input.invoiceId),
        eq(modBillingInvoices.tenantId, ctx.tenantId),
        ne(modBillingInvoices.status, "PAID"),
        ne(modBillingInvoices.status, "CANCELLED"),
        ne(modBillingInvoices.status, "DRAFT"),
      ),
    )
    .limit(1);

  if (!row) {
    throw new Error("Open finalized invoice not found in this tenant.");
  }
  if (!row.phone?.trim()) {
    throw new Error(`Party "${row.partyName}" has no phone number configured.`);
  }

  const amountDue = subMoney(row.grandTotal, row.paidAmount);
  if (compareMoney(amountDue, "0.00") <= 0) {
    throw new Error("Invoice has no remaining balance.");
  }
  const baseDate = row.dueDate ?? row.issueDate;
  const targetIst = todayIsoIst(new Date(baseDate));
  const nowIst = todayIsoIst();
  const daysOverdue = Math.round(
    (new Date(`${nowIst}T00:00:00Z`).getTime() - new Date(`${targetIst}T00:00:00Z`).getTime()) /
      86_400_000,
  );

  // Same-day IST deduplication prevents accidental double-click reminder spam
  const dayStartUtc = new Date(`${nowIst}T00:00:00+05:30`);
  const [dup] = await db
    .select({ id: modRecoveryOutbox.id })
    .from(modRecoveryOutbox)
    .where(
      and(
        eq(modRecoveryOutbox.tenantId, ctx.tenantId),
        eq(modRecoveryOutbox.refId, row.invoiceId),
        inArray(modRecoveryOutbox.status, ["QUEUED", "SENT", "DELIVERED"]),
        gte(modRecoveryOutbox.createdAt, dayStartUtc),
      ),
    )
    .limit(1);
  if (dup) {
    throw new Error(`A reminder for ${row.invoiceNumber} has already been queued/sent today.`);
  }

  const res = await dispatchReminderRecord({
    tenantId: ctx.tenantId,
    partyId: row.partyId,
    partyName: row.partyName,
    phone: row.phone,
    refModule: "billing",
    refId: row.invoiceId,
    refNumber: row.invoiceNumber,
    amountDue,
    daysOverdue,
    language: input.language,
    includeUpiQrLink: cfg.includeUpiQrLink,
    actorUserId: ctx.userId,
  });

  await appendAuditLog({
    tenantId: ctx.tenantId,
    actorUserId: ctx.userId,
    actorRole: ctx.tenantRole,
    action: "recovery.reminder_queued",
    resourceType: "mod_recovery_outbox",
    resourceId: res.id,
    ipAddress: ctx.ipAddress,
    userAgent: ctx.userAgent,
    payload: { refNumber: row.invoiceNumber, language: input.language, provider: res.provider, status: res.status },
  });

  revalidatePath("/recovery");
  return { ok: res.status !== "FAILED", ...res };
}

export async function markOutboxSentAction(rawOutboxId: string) {
  const ctx = await requireActionContext({
    moduleKey: "whatsapp_recovery",
    permission: "write",
    rateLimitBucket: "recovery:mark",
  });
  const outboxId = uuidSchema.parse(rawOutboxId);
  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: modRecoveryOutbox.id, status: modRecoveryOutbox.status })
      .from(modRecoveryOutbox)
      .where(and(eq(modRecoveryOutbox.id, outboxId), eq(modRecoveryOutbox.tenantId, ctx.tenantId)))
      .limit(1)
      .for("update");
    if (!existing) throw new Error("Outbox message not found.");
    if (existing.status !== "QUEUED") {
      throw new Error(`Only QUEUED messages can be marked sent (current status: ${existing.status}).`);
    }
    await tx
      .update(modRecoveryOutbox)
      .set({ status: "SENT", sentAt: new Date() })
      .where(and(eq(modRecoveryOutbox.id, outboxId), eq(modRecoveryOutbox.tenantId, ctx.tenantId)));
    await appendAuditLog(
      {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        actorRole: ctx.tenantRole,
        action: "recovery.outbox_marked_sent",
        resourceType: "mod_recovery_outbox",
        resourceId: outboxId,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });
  revalidatePath("/recovery");
  return { ok: true };
}

export async function cancelOutboxAction(rawOutboxId: string) {
  const ctx = await requireActionContext({
    moduleKey: "whatsapp_recovery",
    permission: "write",
    rateLimitBucket: "recovery:cancel",
  });
  const outboxId = uuidSchema.parse(rawOutboxId);
  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: modRecoveryOutbox.id, status: modRecoveryOutbox.status })
      .from(modRecoveryOutbox)
      .where(and(eq(modRecoveryOutbox.id, outboxId), eq(modRecoveryOutbox.tenantId, ctx.tenantId)))
      .limit(1)
      .for("update");
    if (!existing) throw new Error("Outbox message not found.");
    if (existing.status !== "QUEUED" && existing.status !== "FAILED") {
      throw new Error(`Only QUEUED or FAILED messages can be cancelled (current status: ${existing.status}).`);
    }
    await tx
      .update(modRecoveryOutbox)
      .set({ status: "CANCELLED" })
      .where(and(eq(modRecoveryOutbox.id, outboxId), eq(modRecoveryOutbox.tenantId, ctx.tenantId)));
    await appendAuditLog(
      {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        actorRole: ctx.tenantRole,
        action: "recovery.outbox_cancelled",
        resourceType: "mod_recovery_outbox",
        resourceId: outboxId,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });
  revalidatePath("/recovery");
  return { ok: true };
}

export async function retryOutboxAction(rawOutboxId: string) {
  const ctx = await requireActionContext({
    moduleKey: "whatsapp_recovery",
    permission: "write",
    rateLimitBucket: "recovery:retry",
  });
  const outboxId = uuidSchema.parse(rawOutboxId);
  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: modRecoveryOutbox.id, status: modRecoveryOutbox.status })
      .from(modRecoveryOutbox)
      .where(and(eq(modRecoveryOutbox.id, outboxId), eq(modRecoveryOutbox.tenantId, ctx.tenantId)))
      .limit(1)
      .for("update");
    if (!existing) throw new Error("Outbox message not found.");
    if (existing.status !== "FAILED") {
      throw new Error(`Only FAILED messages can be retried (current status: ${existing.status}).`);
    }
    await tx
      .update(modRecoveryOutbox)
      .set({ status: "QUEUED", error: null })
      .where(and(eq(modRecoveryOutbox.id, outboxId), eq(modRecoveryOutbox.tenantId, ctx.tenantId)));
    await appendAuditLog(
      {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        actorRole: ctx.tenantRole,
        action: "recovery.outbox_retried",
        resourceType: "mod_recovery_outbox",
        resourceId: outboxId,
        ipAddress: ctx.ipAddress,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });
  revalidatePath("/recovery");
  return { ok: true };
}
