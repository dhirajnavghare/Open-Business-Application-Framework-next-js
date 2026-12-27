"use server";

import nodeCrypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  coreParties,
  modBillingInvoices,
  modRecoveryOutbox,
  tenantModules,
  tenantProfiles,
} from "@/db/schema";
import { requireActionContext } from "@/core/security/guard";
import { appendAuditLog } from "@/core/audit/chain";
import { subMoney, toMoneyString } from "@/lib/decimal";
import { buildMultilingualReminder, classifyAgingBucket, parseRecoveryConfig } from "./config";

const uuidSchema = z.string().uuid();

const queueReminderSchema = z
  .object({
    invoiceId: z.string().uuid(),
    language: z.enum(["en", "mr", "hi"]).default("en"),
  })
  .strict();

export async function dispatchReminderRecord(params: {
  tenantId: string;
  partyId: string | null;
  partyName: string;
  phone: string;
  refModule: string;
  refId: string;
  refNumber: string;
  amountDue: string;
  daysOverdue: number;
  language: "en" | "mr" | "hi";
  includeUpiQrLink: boolean;
  actorUserId: string | null;
}) {
  const [profile] = await db
    .select({ legalName: tenantProfiles.legalName, upiVpa: tenantProfiles.upiVpa })
    .from(tenantProfiles)
    .where(eq(tenantProfiles.tenantId, params.tenantId))
    .limit(1);

  const businessName = profile?.legalName ?? "OBAF Business";
  const normalizedAmt = toMoneyString(params.amountDue);
  // Fully encode every query parameter in UPI deep link (prevents parameter injection)
  const upiLink =
    params.includeUpiQrLink && profile?.upiVpa
      ? `upi://pay?pa=${encodeURIComponent(profile.upiVpa)}&pn=${encodeURIComponent(businessName)}&am=${encodeURIComponent(normalizedAmt)}&cu=INR&tn=${encodeURIComponent(params.refNumber)}`
      : null;

  const messageText = buildMultilingualReminder({
    language: params.language,
    businessName,
    partyName: params.partyName,
    refNumber: params.refNumber,
    amountDue: normalizedAmt,
    daysOverdue: Math.max(0, params.daysOverdue),
    upiLink,
  });

  const cleanPhone = params.phone.replace(/[^\d]/g, "");
  if (cleanPhone.length < 10 || cleanPhone.length > 15) {
    throw new Error("Party does not have a valid WhatsApp phone number (10–15 digits).");
  }
  const waMeLink = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(messageText)}`;

  const metaToken = process.env.WHATSAPP_META_ACCESS_TOKEN?.trim();
  const metaPhoneId = process.env.WHATSAPP_META_PHONE_NUMBER_ID?.trim();
  const rawApiVer = process.env.WHATSAPP_META_API_VERSION?.trim() || "v21.0";
  const apiVersion = /^v\d+\.\d+$/.test(rawApiVer) ? rawApiVer : "v21.0";

  let provider: "META_CLOUD" | "WA_ME_FALLBACK" = "WA_ME_FALLBACK";
  let status: "QUEUED" | "SENT" | "DELIVERED" | "FAILED" = "QUEUED";
  let providerMessageId: string | null = null;
  let error: string | null = null;
  let sentAt: Date | null = null;

  if (metaToken && metaPhoneId) {
    try {
      const resp = await fetch(
        `https://graph.facebook.com/${apiVersion}/${encodeURIComponent(metaPhoneId)}/messages`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${metaToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            to: cleanPhone,
            type: "text",
            text: { body: messageText },
          }),
          signal: AbortSignal.timeout(5_000),
        },
      );
      if (resp.ok) {
        const json = (await resp.json()) as { messages?: Array<{ id?: string }> };
        provider = "META_CLOUD";
        status = "SENT";
        providerMessageId = json.messages?.[0]?.id ?? null;
        sentAt = new Date();
      } else {
        status = "FAILED";
        error = `Meta API HTTP ${resp.status}`;
      }
    } catch (err) {
      status = "FAILED";
      error = err instanceof Error ? err.message.slice(0, 350) : "Meta API error";
    }
  }

  const id = nodeCrypto.randomUUID();
  await db.insert(modRecoveryOutbox).values({
    id,
    tenantId: params.tenantId,
    partyId: params.partyId,
    refModule: params.refModule,
    refId: params.refId,
    refNumber: params.refNumber,
    phone: params.phone,
    language: params.language,
    agingBucket: classifyAgingBucket(params.daysOverdue),
    amountDue: normalizedAmt,
    messageText,
    upiLink,
    waMeLink,
    provider,
    status,
    providerMessageId,
    error,
    sentAt,
    createdBy: params.actorUserId,
  });

  return { id, status, provider, waMeLink };
}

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
  if (Number(amountDue) <= 0) {
    throw new Error("Invoice has no remaining balance.");
  }
  const baseDate = row.dueDate ?? row.issueDate;
  const daysOverdue = Math.floor((Date.now() - new Date(baseDate).getTime()) / 86_400_000);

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
    payload: { refNumber: row.invoiceNumber, language: input.language, provider: res.provider },
  });

  revalidatePath("/recovery");
  return { ok: true, ...res };
}

export async function markOutboxSentAction(rawOutboxId: string) {
  const ctx = await requireActionContext({
    moduleKey: "whatsapp_recovery",
    permission: "write",
    rateLimitBucket: "recovery:mark",
  });
  const outboxId = uuidSchema.parse(rawOutboxId);
  await db.transaction(async (tx) => {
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
