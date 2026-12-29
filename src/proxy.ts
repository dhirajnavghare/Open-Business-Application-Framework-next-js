import { NextResponse, type NextRequest } from "next/server";

const PROTECTED_PREFIXES = [
  "/dashboard",
  "/account",
  "/platform-admin",
  "/billing",
  "/inventory",
  "/units",
  "/logistics",
  "/recovery",
  "/portal",
  "/broker",
  "/gate",
  "/rmc",
  "/ipd",
  "/events",
  "/jars",
  "/solar",
  "/mill",
  "/jewellery",
  "/print",
];

function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

/**
 * Gate 2: Next.js 16.5 `proxy.ts` (replaces deprecated `middleware.ts`).
 * - Unconditionally strips any client-supplied `x-obaf-tenant-id` header
 * - Pins `LOCKED_TENANT_ID` exclusively when `DEPLOYMENT_MODE=single_tenant`
 * - Generates per-request cryptographic CSP nonces
 * - Sets strict OWASP security headers & preserves query strings on login redirect
 */
export function proxy(request: NextRequest) {
  const nonce = generateNonce();
  const { pathname, search } = request.nextUrl;

  const isDev = process.env.NODE_ENV !== "production";
  const isProd = process.env.NODE_ENV === "production";
  const trustProxy =
    process.env.TRUST_PROXY_HEADERS === "true" || process.env.TRUST_PROXY_HEADERS === "1";
  const isHttps =
    isProd &&
    (request.nextUrl.protocol === "https:" ||
      (trustProxy && request.headers.get("x-forwarded-proto") === "https") ||
      Boolean(process.env.APP_URL?.startsWith("https://")));
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    ...(isHttps ? ["upgrade-insecure-requests"] : []),
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  // Prevent tenant-context spoofing in multi_tenant mode
  requestHeaders.delete("x-obaf-tenant-id");
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("x-obaf-pathname", pathname);
  requestHeaders.set("Content-Security-Policy", csp);

  if (
    process.env.DEPLOYMENT_MODE === "single_tenant" &&
    process.env.LOCKED_TENANT_ID
  ) {
    requestHeaders.set("x-obaf-tenant-id", process.env.LOCKED_TENANT_ID);
  }

  const needsAuth = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  if (needsAuth) {
    const hasSessionCookie =
      request.cookies.has("better-auth.session_token") ||
      request.cookies.has("__Secure-better-auth.session_token");
    if (!hasSessionCookie) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("next", `${pathname}${search}`);
      const redirectRes = NextResponse.redirect(loginUrl);
      applySecurityHeaders(redirectRes, csp, pathname, isHttps);
      return redirectRes;
    }
  }

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  applySecurityHeaders(response, csp, pathname, isHttps);
  return response;
}

function applySecurityHeaders(response: NextResponse, csp: string, pathname: string, isHttps: boolean) {
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("Cross-Origin-Opener-Policy", "same-origin");
  response.headers.set("Cross-Origin-Resource-Policy", "same-origin");
  response.headers.set(
    "Permissions-Policy",
    "camera=(self), microphone=(), geolocation=(self), payment=()",
  );
  if (
    PROTECTED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`)) ||
    pathname.startsWith("/verify") ||
    pathname === "/api" ||
    pathname.startsWith("/api/")
  ) {
    response.headers.set("Cache-Control", "no-store, private");
    response.headers.set("Vary", "Cookie, Authorization");
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  if (isHttps) {
    response.headers.set(
      "Strict-Transport-Security",
      "max-age=63072000; includeSubDomains; preload",
    );
  }
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico$|icon(?:/|$)|icon-512(?:/|$)|apple-icon(?:/|$)|sw\\.js$|manifest\\.webmanifest$|robots\\.txt$|sitemap\\.xml$|icons/.*).*)",
  ],
};
