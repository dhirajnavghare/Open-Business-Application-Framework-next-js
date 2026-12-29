import nodeCrypto from "node:crypto";
import type { NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { tenantModules, tenants } from "@/db/schema";
import type { ModuleKey } from "@/core/config/modules";
import { sha3Hex } from "@/core/crypto";
import { timingSafeEqualStr } from "@/core/crypto/signatures";
import { getTrustedClientIp } from "./client-ip";
import { checkRateLimit } from "./rate-limiter";

const TOKEN_RE = /^obaf_dev_([0-9a-f-]{36})_([0-9a-f]{48})$/;

export function generateScopedIntegrationToken(tenantId: string): {
  rawToken: string;
  tokenHash: string;
  tokenPrefix: string;
} {
  const secretPart = nodeCrypto.randomBytes(24).toString("hex");
  const rawToken = `obaf_dev_${tenantId}_${secretPart}`;
  return {
    rawToken,
    tokenHash: sha3Hex(rawToken),
    tokenPrefix: `obaf_dev_${tenantId.slice(0, 8)}…${secretPart.slice(-6)}`,
  };
}

/**
 * Authenticates external edge-PC bridges (`lab-watcher`, `weighbridge`) strictly using a
 * per-tenant SHA3-256-hashed device key scoped to ONE module.
 * - Never accepts the global `CRON_SECRET`.
 * - Resolves `tenantId` solely from the verified token, never from caller JSON input.
 */
export async function authorizeIntegrationRequest(
  req: NextRequest,
  moduleKey: "clinic_ipd" | "agro_mill",
): Promise<
  | { ok: true; tenantId: string; tenantSlug: string }
  | { ok: false; status: 401 | 403 | 429; message: string }
> {
  const ip = getTrustedClientIp(req.headers) ?? "untrusted-local";
  const rl = await checkRateLimit({
    bucketKey: `integration:${moduleKey}:${ip}`,
    limit: ip === "untrusted-local" ? 240 : 60,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return { ok: false, status: 429, message: "Rate limit exceeded." };
  }

  const authHeader = req.headers.get("authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    return { ok: false, status: 401, message: "Missing Bearer device integration key." };
  }
  const token = authHeader.slice(7).trim();
  const match = TOKEN_RE.exec(token);
  if (!match) {
    return { ok: false, status: 401, message: "Invalid device integration key." };
  }
  const tenantId = match[1]!;

  const [row] = await db
    .select({
      tenantStatus: tenants.status,
      tenantSlug: tenants.slug,
      enabled: tenantModules.enabled,
      configJson: tenantModules.configJson,
    })
    .from(tenants)
    .innerJoin(
      tenantModules,
      and(
        eq(tenantModules.tenantId, tenants.id),
        eq(tenantModules.moduleKey, moduleKey as ModuleKey),
      ),
    )
    .where(eq(tenants.id, tenantId))
    .limit(1);

  const cfg = (row?.configJson ?? {}) as Record<string, unknown>;
  const expectedHash = typeof cfg.integrationTokenHash === "string" ? cfg.integrationTokenHash : "";
  const actualHash = sha3Hex(token);

  // Verify token hash BEFORE returning module-disabled 403 or consuming authenticated per-tenant quota
  if (!row || row.tenantStatus !== "ACTIVE" || !expectedHash || !timingSafeEqualStr(actualHash, expectedHash)) {
    return { ok: false, status: 401, message: "Invalid device integration key." };
  }

  if (!row.enabled) {
    return { ok: false, status: 403, message: `${moduleKey} module is disabled for this workspace.` };
  }

  // Per-tenant cap isolates valid device traffic across workspaces even behind shared proxy settings
  const tenantRl = await checkRateLimit({
    bucketKey: `integration:${moduleKey}:tenant:${tenantId}`,
    limit: 60,
    windowMs: 60_000,
  });
  if (!tenantRl.allowed) {
    return { ok: false, status: 429, message: "Rate limit exceeded." };
  }

  return { ok: true, tenantId, tenantSlug: row.tenantSlug };
}
