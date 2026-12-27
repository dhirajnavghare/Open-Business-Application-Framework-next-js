import { NextResponse, type NextRequest } from "next/server";

const PROTECTED_PREFIXES = [
  "/dashboard",
  "/platform-admin",
  "/billing",
  "/inventory",
  "/units",
  "/logistics",
  "/recovery",
  "/portal",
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
 * Thin edge layer handling:
 * - Per-request cryptographic CSP nonce generation
 * - Strict OWASP security headers
 * - Deployment mode enforcement (`DEPLOYMENT_MODE=single_tenant` + `LOCKED_TENANT_ID`)
 * - Coarse cookie-presence redirect on protected app routes
 */
export function proxy(request: NextRequest) {
  const nonce = generateNonce();
  const { pathname } = request.nextUrl;

  const isDev = process.env.NODE_ENV !== "production";
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self' https:",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("x-obaf-pathname", pathname);
  // Next.js reads the CSP header from requestHeaders to stamp matching nonces on emitted <script> tags.
  requestHeaders.set("Content-Security-Policy", csp);

  // Pin locked tenant header when DEPLOYMENT_MODE=single_tenant
  if (
    process.env.DEPLOYMENT_MODE === "single_tenant" &&
    process.env.LOCKED_TENANT_ID
  ) {
    requestHeaders.set("x-obaf-tenant-id", process.env.LOCKED_TENANT_ID);
  }

  // Coarse auth redirect on protected pages (deep verification always runs in Gate 3 & 4)
  const needsAuth = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  if (needsAuth) {
    const hasSessionCookie =
      request.cookies.has("better-auth.session_token") ||
      request.cookies.has("__Secure-better-auth.session_token");
    if (!hasSessionCookie) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("next", pathname);
      const redirectRes = NextResponse.redirect(loginUrl);
      applySecurityHeaders(redirectRes, csp);
      return redirectRes;
    }
  }

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  applySecurityHeaders(response, csp);
  return response;
}

function applySecurityHeaders(response: NextResponse, csp: string) {
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set(
    "Permissions-Policy",
    "camera=(self), microphone=(), geolocation=(self), payment=()",
  );
  if (process.env.NODE_ENV === "production") {
    response.headers.set(
      "Strict-Transport-Security",
      "max-age=63072000; includeSubDomains; preload",
    );
  }
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sw.js|manifest.webmanifest|icons/.*).*)",
  ],
};
