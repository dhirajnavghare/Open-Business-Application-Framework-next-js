import http from "node:http";
import https from "node:https";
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
 * Posts JSON directly to a pre-validated pinned IP (eliminates DNS-rebinding TOCTOU)
 * while preserving TLS SNI and the Host header, with redirects disabled.
 */
function postPinnedJson(params: {
  url: URL;
  pinnedAddress: string;
  pinnedFamily: 4 | 6;
  body: string;
  headers: Record<string, string>;
  timeoutMs: number;
}): Promise<{ statusCode: number }> {
  return new Promise((resolve, reject) => {
    const isHttps = params.url.protocol === "https:";
    const mod = isHttps ? https : http;
    const cleanHostname = params.url.hostname.replace(/^\[|\]$/g, "");
    let settled = false;
    const hardTimer = setTimeout(() => {
      if (!settled) {
        req.destroy(new Error("Webhook request exceeded total wall-clock timeout"));
      }
    }, Math.max(params.timeoutMs + 3_000, 8_000));
    hardTimer.unref?.();

    const finish = (cb: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      cb();
    };

    const req = mod.request(
      {
        hostname: cleanHostname,
        port: params.url.port || (isHttps ? 443 : 80),
        path: `${params.url.pathname}${params.url.search}`,
        method: "POST",
        headers: {
          ...params.headers,
          Host: params.url.host,
          "Content-Length": Buffer.byteLength(params.body, "utf8"),
        },
        timeout: params.timeoutMs,
        servername: isHttps ? cleanHostname : undefined,
        lookup: (_host, opts, cb) => {
          if (opts && typeof opts === "object" && "all" in opts && opts.all) {
            cb(null, [{ address: params.pinnedAddress, family: params.pinnedFamily }]);
          } else {
            cb(null, params.pinnedAddress, params.pinnedFamily);
          }
        },
      },
      (res) => {
        const statusCode = res.statusCode ?? 0;
        res.destroy();
        finish(() => resolve({ statusCode }));
      },
    );
    req.on("timeout", () => {
      req.destroy(new Error("Webhook request timed out"));
    });
    req.on("error", (err) => finish(() => reject(err)));
    req.write(params.body);
    req.end();
  });
}

/**
 * Dispatches outbound webhooks with:
 * 1. Hardened SSRF IP-range & hostname blocking + DNS-pinning (no TOCTOU rebinding)
 * 2. Fail-closed per-tenant webhook secret decryption (AES-256-GCM + AAD)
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
    const eventId = nodeCrypto.randomUUID();
    const rawBody = JSON.stringify({
      eventId,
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

    let secret: string | null = null;
    try {
      secret = await decryptFieldForTenant(hook.secretEncrypted, {
        tenantId: params.tenantId,
        tableName: "core_webhooks",
        recordId: hook.id,
        columnName: "secret_encrypted",
      });
    } catch (err) {
      failed++;
      await db.insert(coreWebhookDeliveries).values({
        id: nodeCrypto.randomUUID(),
        tenantId: params.tenantId,
        webhookId: hook.id,
        eventType: params.eventType,
        payloadJson: params.payload,
        signatureHeader: "error-decrypt-secret",
        statusCode: null,
        status: "FAILED",
        error: err instanceof Error ? err.message.slice(0, 380) : "Webhook secret decryption error",
      });
      continue;
    }

    // Fail closed if webhook secret is missing/empty — never sign with empty HMAC key
    if (!secret) {
      failed++;
      await db.insert(coreWebhookDeliveries).values({
        id: nodeCrypto.randomUUID(),
        tenantId: params.tenantId,
        webhookId: hook.id,
        eventType: params.eventType,
        payloadJson: params.payload,
        signatureHeader: "error-missing-secret",
        statusCode: null,
        status: "FAILED",
        error: "Webhook secret could not be decrypted or is empty.",
      });
      continue;
    }

    const sigHeader = formatWebhookSignatureHeader(rawBody, secret, ring.signPriv, ring.signKid);

    try {
      const res = await postPinnedJson({
        url: urlCheck.url,
        pinnedAddress: urlCheck.pinnedAddress,
        pinnedFamily: urlCheck.pinnedFamily,
        body: rawBody,
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "OBAF-Webhook/1.0",
          "X-OBAF-Event": params.eventType,
          "X-OBAF-Event-Id": eventId,
          "X-OBAF-Sig-PQC": sigHeader,
        },
        timeoutMs: 5_000,
      });

      const ok = res.statusCode >= 200 && res.statusCode < 300;
      if (ok) delivered++;
      else failed++;

      await db.insert(coreWebhookDeliveries).values({
        id: nodeCrypto.randomUUID(),
        tenantId: params.tenantId,
        webhookId: hook.id,
        eventType: params.eventType,
        payloadJson: params.payload,
        signatureHeader: sigHeader,
        statusCode: res.statusCode,
        status: ok ? "DELIVERED" : "FAILED",
        error: ok ? null : `HTTP ${res.statusCode}`,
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
