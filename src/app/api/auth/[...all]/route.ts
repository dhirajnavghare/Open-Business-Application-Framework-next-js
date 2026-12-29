import { NextResponse, type NextRequest } from "next/server";
import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/lib/auth";
import { getTrustedClientIp } from "@/core/security/client-ip";
import { checkRateLimit } from "@/core/security/rate-limiter";

const handler = toNextJsHandler(auth);

/**
 * Organization lifecycle and membership mutations are governed exclusively by
 * audited OBAF Server Actions (which enforce tenant quotas, portal-link cleanup,
 * and SHA3-256 audit chains). Block direct Better Auth mutation endpoints.
 */
const BLOCKED_ORG_PATHS = new Set([
  "/api/auth/organization/create",
  "/api/auth/organization/update",
  "/api/auth/organization/delete",
  "/api/auth/organization/invite-member",
  "/api/auth/organization/cancel-invitation",
  "/api/auth/organization/accept-invitation",
  "/api/auth/organization/reject-invitation",
  "/api/auth/organization/remove-member",
  "/api/auth/organization/update-member-role",
  "/api/auth/organization/leave",
]);

function normalizePath(pathname: string): string {
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    decoded = pathname;
  }
  const collapsed = decoded.replace(/\/{2,}/g, "/").toLowerCase();
  return collapsed.length > 1 ? collapsed.replace(/\/+$/, "") : collapsed;
}

export async function GET(request: NextRequest) {
  const ip = getTrustedClientIp(request.headers) ?? "untrusted-local";
  const rl = await checkRateLimit({
    bucketKey: `auth:get:${ip}`,
    limit: ip === "untrusted-local" ? 360 : 120,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many authentication requests. Please wait a minute and try again." },
      { status: 429, headers: { "Cache-Control": "no-store, private" } },
    );
  }
  return handler.GET(request);
}

export async function POST(request: NextRequest) {
  const pathname = normalizePath(request.nextUrl.pathname);

  if (BLOCKED_ORG_PATHS.has(pathname)) {
    return NextResponse.json(
      { error: "This organization action is managed by your workspace administrator." },
      { status: 403, headers: { "Cache-Control": "no-store, private" } },
    );
  }

  // Persistent MariaDB/MySQL-backed rate limit (survives restarts and multi-worker deployments)
  const ip = getTrustedClientIp(request.headers) ?? "untrusted-local";
  const isSensitiveAuth =
    pathname.startsWith("/api/auth/sign-in") ||
    pathname.startsWith("/api/auth/two-factor") ||
    pathname.startsWith("/api/auth/change-password") ||
    pathname.startsWith("/api/auth/reset-password") ||
    pathname.startsWith("/api/auth/forget-password") ||
    pathname.startsWith("/api/auth/request-password-reset");
  const rl = await checkRateLimit({
    bucketKey: `auth:${isSensitiveAuth ? pathname : "general"}:${ip}`,
    limit: isSensitiveAuth ? (ip === "untrusted-local" ? 120 : 20) : ip === "untrusted-local" ? 240 : 60,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many authentication attempts. Please wait a minute and try again." },
      { status: 429, headers: { "Cache-Control": "no-store, private" } },
    );
  }

  return handler.POST(request);
}
