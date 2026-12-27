import { getEnv } from "@/lib/env";

/**
 * Resolves the caller's IP strictly honoring `TRUST_PROXY_HEADERS`.
 * When `TRUST_PROXY_HEADERS=false`, client-supplied forwarding headers are ignored
 * to prevent rate-limit bypass and audit-log IP spoofing.
 *
 * When enabled, prefers proxy-overwritten `x-real-ip`; if reading `x-forwarded-for`,
 * selects the trusted hop from the RIGHT (never the spoofable leftmost caller entry).
 */
export function getTrustedClientIp(hdrs: Headers): string | null {
  const env = getEnv();
  if (!env.TRUST_PROXY_HEADERS) {
    return null;
  }
  const realIp = hdrs.get("x-real-ip")?.trim();
  if (realIp) {
    return realIp;
  }
  const xff = hdrs.get("x-forwarded-for");
  if (!xff) return null;
  const parts = xff
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  const hopCount = Math.max(1, env.TRUSTED_PROXY_COUNT);
  const idx = Math.max(0, parts.length - hopCount);
  return parts[idx] ?? null;
}
