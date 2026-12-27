import nodeCrypto from "node:crypto";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { admin, organization, twoFactor } from "better-auth/plugins";
import { adminAc, defaultRoles, userAc } from "better-auth/plugins/admin/access";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { getActiveCryptoProvider } from "@/core/crypto";
import { getBetterAuthSecret, isLocalUrl } from "@/lib/env";

const isProd = process.env.NODE_ENV === "production";
const configuredUrl = process.env.BETTER_AUTH_URL?.trim() || process.env.APP_URL?.trim();
if (isProd && !configuredUrl) {
  throw new Error("BETTER_AUTH_URL (or APP_URL) is mandatory in production.");
}
const baseURL = configuredUrl || "http://localhost:3000";
const useSecureCookies = baseURL.startsWith("https://");

const trustedOrigins = isProd
  ? [baseURL]
  : [baseURL, "http://localhost:3000", "http://127.0.0.1:3000"];

if (isProd && !useSecureCookies && !isLocalUrl(baseURL)) {
  throw new Error("BETTER_AUTH_URL must use HTTPS in production for non-localhost origins.");
}

export const auth = betterAuth({
  appName: "Open Business Application Framework (OBAF)",
  baseURL,
  secret: getBetterAuthSecret(),
  database: drizzleAdapter(db, {
    provider: "mysql",
    transaction: true,
    schema: {
      user: schema.user,
      session: schema.session,
      account: schema.account,
      verification: schema.verification,
      organization: schema.organization,
      member: schema.member,
      invitation: schema.invitation,
      twoFactor: schema.twoFactor,
    },
  }),
  emailAndPassword: {
    enabled: true,
    // Disable unauthenticated public self-registration so attackers cannot flood Argon2id signups.
    // Users are provisioned exclusively by Platform Admins or Tenant Owners.
    disableSignUp: true,
    minPasswordLength: 12,
    maxPasswordLength: 128,
    password: {
      hash: async (password: string) => getActiveCryptoProvider().argon2idHash(password),
      verify: async ({ hash, password }: { hash: string; password: string }) =>
        getActiveCryptoProvider().argon2idVerify(password, hash),
    },
  },
  rateLimit: {
    enabled: true,
    window: 60,
    max: 60,
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24, // 24h sliding refresh
    cookieCache: {
      enabled: false, // Minimal opaque session cookie (<4 KB), instant server-side revocation
    },
  },
  advanced: {
    database: {
      generateId: () => nodeCrypto.randomUUID(),
    },
    ipAddress: {
      ipAddressHeaders:
        process.env.TRUST_PROXY_HEADERS === "true" || process.env.TRUST_PROXY_HEADERS === "1"
          ? ["x-real-ip"]
          : [],
    },
    useSecureCookies,
    defaultCookieAttributes: {
      httpOnly: true,
      sameSite: "lax",
    },
  },
  plugins: [
    organization({
      allowUserToCreateOrganization: false,
      disableOrganizationDeletion: true,
    }),
    admin({
      defaultRole: "user",
      // Restrict cross-tenant platform-admin privileges strictly to `platform_admin`
      adminRoles: ["platform_admin"],
      roles: {
        ...defaultRoles,
        platform_admin: adminAc,
        user: userAc,
      },
    }),
    twoFactor({
      issuer: "OBAF",
    }),
  ],
  trustedOrigins: Array.from(new Set(trustedOrigins)),
});

export type Session = typeof auth.$Infer.Session;
