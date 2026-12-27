"use server";

import nodeCrypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { modRecoveryOutbox, tenantProfiles } from "@/db/schema";
import { requireActionContext } from "@/core/security/guard";
import { buildMultilingualReminder, classifyAgingBucket } from "./config";

const queueReminderSchema = z
  .object({
    partyId: z.string().uuid(),
    partyName: z.string().min(1).max(180),
    phone: z.string().min(6).max(32),
    refId: z.string().min(1).max(64),
    refNumber: z.string().min(1).max(64),
    amountDue: z.string().min(1),
    daysOverdue: z.coerce.number().int().min(0),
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
  actorUserId: string | null;
}) {
  const [profile] = await db
    .select({ legalName: tenantProfiles.legalName, upiVpa: tenantProfiles.upiVpa })
    .from(tenantProfiles)
    .where(eq(tenantProfiles.tenantId, params.tenantId))
    .limit(1);

  const businessName = profile?.legalName ?? "OBAF Business";
  const upiLink = profile?.upiVpa
    ? `upi://pay?pa=${encodeURIComponent(profile.upiVpa)}&pn=${encodeURIComponent(businessName)}&am=${params.amountDue}&cu=INR&tn=${encodeURIComponent(params.refNumber)}`
    : null;

  const messageText = buildMultilingualReminder({
    language: params.language,
    businessName,
    partyName: params.partyName,
    refNumber: params.refNumber,
    amountDue: params.amountDue,
    daysOverdue: params.daysOverdue,
    upiLink,
  });

  const cleanPhone = params.phone.replace(/[^\d]/g, "");
  const waMeLink = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(messageText)}`;

  const metaToken = process.env.WHATSAPP_META_ACCESS_TOKEN?.trim();
  const metaPhoneId = process.env.WHATSAPP_META_PHONE_NUMBER_ID?.trim();
  const apiVersion = process.env.WHATSAPP_META_API_VERSION?.trim() || "v21.0";

  let provider: "META_CLOUD" | "WA_ME_FALLBACK" = "WA_ME_FALLBACK";
  let status: "QUEUED" | "SENT" | "DELIVERED" | "FAILED" = "QUEUED";
  let providerMessageId: string | null = null;
  let error: string | null = null;
  let sentAt: Date | null = null;

  if (metaToken && metaPhoneId && cleanPhone.length >= 10) {
    try {
      const resp = await fetch(
        `https://graph.facebook.com/${apiVersion}/${metaPhoneId}/messages`,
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
    amountDue: params.amountDue,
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

export async function queueWhatsAppReminderAction(raw: unknown) {
  const ctx = await requireActionContext({
    moduleKey: "whatsapp_recovery",
    permission: "write",
    rateLimitBucket: "recovery:queue",
  });
  const input = queueReminderSchema.parse(raw);
  const res = await dispatchReminderRecord({
    tenantId: ctx.tenantId,
    partyId: input.partyId,
    partyName: input.partyName,
    phone: input.phone,
    refModule: "billing",
    refId: input.refId,
    refNumber: input.refNumber,
    amountDue: input.amountDue,
    daysOverdue: input.daysOverdue,
    language: input.language,
    actorUserId: ctx.userId,
  });
  revalidatePath("/recovery");
  return { ok: true, ...res };
}

export async function markOutboxSentAction(outboxId: string) {
  const ctx = await requireActionContext({
    moduleKey: "whatsapp_recovery",
    permission: "write",
    rateLimitBucket: "recovery:mark",
  });
  await db
    .update(modRecoveryOutbox)
    .set({ status: "SENT", sentAt: new Date() })
    .where(and(eq(modRecoveryOutbox.id, outboxId), eq(modRecoveryOutbox.tenantId, ctx.tenantId)));
  revalidatePath("/recovery");
  return { ok: true };
}
