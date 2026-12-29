import net from "node:net";
import { getEnv } from "@/lib/env";

/**
 * Resolves the caller's IP strictly honoring `TRUST_PROXY_HEADERS`.
 * When `TRUST_PROXY_HEADERS=false`, client-supplied forwarding headers are ignored
 * to prevent rate-limit bypass and audit-log IP spoofing.
 *
 * When enabled, validates extracted IP literals with `net.isIP()`; prefers proxy-overwritten
 * `x-real-ip` and falls back to selecting the trusted hop from the RIGHT of `x-forwarded-for`.
 */
export function getTrustedClientIp(hdrs: Headers): string | null {
  const env = getEnv();
  if (!env.TRUST_PROXY_HEADERS) {
    return null;
  }
  const realIp = hdrs.get("x-real-ip")?.trim();
  if (realIp && net.isIP(realIp) !== 0) {
    return realIp;
  }
  const xff = hdrs.get("x-forwarded-for");
  if (!xff) return null;
  const parts = xff
    .split(",")
    .map((p) => p.trim())
    .filter((p) => net.isIP(p) !== 0);
  if (parts.length === 0) return null;
  const hopCount = Math.max(1, env.TRUSTED_PROXY_COUNT);
  const idx = Math.max(0, parts.length - hopCount);
  return parts[idx] ?? null;
}
