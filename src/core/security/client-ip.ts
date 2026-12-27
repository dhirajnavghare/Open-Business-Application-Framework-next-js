import { getEnv } from "@/lib/env";

/**
 * Resolves the caller's IP strictly honoring `TRUST_PROXY_HEADERS`.
 * When `TRUST_PROXY_HEADERS=false`, client-supplied forwarding headers are ignored
 * to prevent rate-limit bypass and audit-log IP spoofing.
 */
export function getTrustedClientIp(hdrs: Headers): string | null {
  if (!getEnv().TRUST_PROXY_HEADERS) {
    return null;
  }
  return (
    hdrs.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    hdrs.get("x-real-ip")?.trim() ??
    null
  );
}
