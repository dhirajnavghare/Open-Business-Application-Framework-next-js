import nodeCrypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { coreWebhookDeliveries, coreWebhooks } from "@/db/schema";
import {
  decryptFieldForTenant,
  formatWebhookSignatureHeader,
  getPlatformMasterKeyring,
} from "@/core/crypto";
import { validateOutboundWebhookUrl } from "@/core/security/ssrf";

/**
 * Dispatches outbound webhooks with:
 * 1. SSRF IP-range & hostname blocking
 * 2. Decrypted per-tenant webhook secret (AES-256-GCM + AAD)
 * 3. `X-OBAF-Sig-PQC` header (HMAC-SHA256 + Hybrid Ed25519 + ML-DSA-65 signature)
 */
export async function dispatchTenantWebhooks(params: {
  tenantId: string;
  eventType: string;
  payload: Record<string, unknown>;
}): Promise<{ attempted: number; delivered: number; blocked: number; failed: number }> {
  const hooks = await db
    .select()
    .from(coreWebhooks)
    .where(and(eq(coreWebhooks.tenantId, params.tenantId), eq(coreWebhooks.active, true)));

  const matching = hooks.filter(
    (h) => h.eventsJson.includes("*") || h.eventsJson.includes(params.eventType),
  );
  if (matching.length === 0) {
    return { attempted: 0, delivered: 0, blocked: 0, failed: 0 };
  }

  const ring = getPlatformMasterKeyring();
  let delivered = 0;
  let blocked = 0;
  let failed = 0;

  for (const hook of matching) {
    const rawBody = JSON.stringify({
      event: params.eventType,
      tenantId: params.tenantId,
      sentAt: new Date().toISOString(),
      data: params.payload,
    });

    const urlCheck = await validateOutboundWebhookUrl(hook.url);
    if (!urlCheck.ok) {
      blocked++;
      await db.insert(coreWebhookDeliveries).values({
        id: nodeCrypto.randomUUID(),
        tenantId: params.tenantId,
        webhookId: hook.id,
        eventType: params.eventType,
        payloadJson: params.payload,
        signatureHeader: "blocked",
        statusCode: null,
        status: "BLOCKED_SSRF",
        error: urlCheck.reason,
      });
      continue;
    }

    const secret =
      (await decryptFieldForTenant(hook.secretEncrypted, {
        tenantId: params.tenantId,
        tableName: "core_webhooks",
        recordId: hook.id,
        columnName: "secret_encrypted",
      })) ?? "";

    const sigHeader = formatWebhookSignatureHeader(rawBody, secret, ring.signPriv, ring.signKid);

    try {
      const res = await fetch(urlCheck.url.toString(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "OBAF-Webhook/1.0",
          "X-OBAF-Event": params.eventType,
          "X-OBAF-Sig-PQC": sigHeader,
        },
        body: rawBody,
        redirect: "manual", // Prevent redirect-based SSRF bypass
        signal: AbortSignal.timeout(5_000),
      });

      const ok = res.status >= 200 && res.status < 300;
      if (ok) delivered++;
      else failed++;

      await db.insert(coreWebhookDeliveries).values({
        id: nodeCrypto.randomUUID(),
        tenantId: params.tenantId,
        webhookId: hook.id,
        eventType: params.eventType,
        payloadJson: params.payload,
        signatureHeader: sigHeader,
        statusCode: res.status,
        status: ok ? "DELIVERED" : "FAILED",
        error: ok ? null : `HTTP ${res.status}`,
      });
    } catch (err) {
      failed++;
      await db.insert(coreWebhookDeliveries).values({
        id: nodeCrypto.randomUUID(),
        tenantId: params.tenantId,
        webhookId: hook.id,
        eventType: params.eventType,
        payloadJson: params.payload,
        signatureHeader: sigHeader,
        statusCode: null,
        status: "FAILED",
        error: err instanceof Error ? err.message.slice(0, 380) : "Unknown fetch error",
      });
    }
  }

  return { attempted: matching.length, delivered, blocked, failed };
}
