import nodeCrypto from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { modRecoveryOutbox, tenantProfiles } from "@/db/schema";
import { toMoneyString } from "@/lib/decimal";
import { buildMultilingualReminder, classifyAgingBucket } from "./config";

/**
 * Safely truncates a string so `encodeURIComponent(s).length <= maxEncodedBytes`.
 * Prevents Devanagari (9 ASCII chars per codepoint) business names from overflowing `varchar(500)`.
 */
function encodeBoundedParam(value: string, maxEncodedLen: number): string {
  let out = "";
  for (const ch of value) {
    const enc = encodeURIComponent(ch);
    if (out.length + enc.length > maxEncodedLen) break;
    out += enc;
  }
  return out;
}

/**
 * Server-only WhatsApp reminder dispatcher (intentionally NOT inside a `"use server"` file
 * so external callers cannot relay arbitrary WhatsApp messages).
 */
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
  const upiLink =
    params.includeUpiQrLink && profile?.upiVpa
      ? `upi://pay?pa=${encodeBoundedParam(profile.upiVpa, 120)}&pn=${encodeBoundedParam(businessName, 180)}&am=${encodeURIComponent(normalizedAmt)}&cu=INR&tn=${encodeBoundedParam(params.refNumber, 80)}`
      : null;

  const messageText = buildMultilingualReminder({
    language: params.language,
    businessName,
    partyName: params.partyName,
    refNumber: params.refNumber,
    amountDue: normalizedAmt,
    daysOverdue: params.daysOverdue,
    upiLink,
  });

  // Normalize Indian 10-digit and 0-prefixed 11-digit mobile numbers to E.164 (91XXXXXXXXXX)
  let cleanPhone = params.phone.replace(/[^\d]/g, "");
  if (cleanPhone.length === 11 && cleanPhone.startsWith("0") && /^[6-9]/.test(cleanPhone[1] ?? "")) {
    cleanPhone = `91${cleanPhone.slice(1)}`;
  } else if (cleanPhone.length === 10 && /^[6-9]/.test(cleanPhone)) {
    cleanPhone = `91${cleanPhone}`;
  }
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
        const bodySnippet = await resp
          .text()
          .then((t) => t.replace(/[\r\n]+/g, " ").slice(0, 220))
          .catch(() => "");
        status = "FAILED";
        error = bodySnippet ? `Meta API HTTP ${resp.status}: ${bodySnippet}` : `Meta API HTTP ${resp.status}`;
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

  return { id, status, provider, waMeLink, error };
}
