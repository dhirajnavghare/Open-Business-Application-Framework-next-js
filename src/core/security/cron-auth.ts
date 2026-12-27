import type { NextRequest } from "next/server";
import { getCronSecret } from "@/lib/env";
import { timingSafeEqualStr } from "@/core/crypto/signatures";
import { checkRateLimit } from "./rate-limiter";

/**
 * Shared cron endpoint authorization helper:
 * - Strictly requires `Authorization: Bearer <CRON_SECRET>` header (never query params).
 * - Rate-limits repeated calls per client IP to throttle secret-guessing attempts.
 */
export async function authorizeCronRequest(
  req: NextRequest,
  bucket: string,
): Promise<{ ok: true } | { ok: false; status: 401 | 429; message: string }> {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip") ??
    "local";

  const rl = await checkRateLimit({
    bucketKey: `cron:${bucket}:${ip}`,
    limit: 30,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return { ok: false, status: 429, message: "Rate limit exceeded" };
  }

  const expected = getCronSecret();
  const authHeader = req.headers.get("authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    return { ok: false, status: 401, message: "Missing Bearer authorization header" };
  }
  const provided = authHeader.slice(7).trim();
  if (!provided || !timingSafeEqualStr(provided, expected)) {
    return { ok: false, status: 401, message: "Invalid cron secret" };
  }
  return { ok: true };
}
