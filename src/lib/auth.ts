import nodeCrypto from "node:crypto";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { admin, organization, twoFactor } from "better-auth/plugins";
import { adminAc, defaultRoles, userAc } from "better-auth/plugins/admin/access";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { getActiveCryptoProvider } from "@/core/crypto";
import { getBetterAuthSecret } from "@/lib/env";

const baseURL = process.env.BETTER_AUTH_URL ?? process.env.APP_URL ?? "http://localhost:3000";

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
    minPasswordLength: 8,
    maxPasswordLength: 128,
    password: {
      // Argon2id via OBAF Dual-Provider Crypto Engine (native OpenSSL 3.5+/4.x or @noble/hashes fallback)
      hash: async (password: string) => getActiveCryptoProvider().argon2idHash(password),
      verify: async ({ hash, password }: { hash: string; password: string }) =>
        getActiveCryptoProvider().argon2idVerify(password, hash),
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24, // 24h sliding refresh
    cookieCache: {
      enabled: false, // Keep browser cookies minimal (<4 KB) and revoke server-side immediately
    },
  },
  advanced: {
    database: {
      generateId: () => nodeCrypto.randomUUID(),
    },
    useSecureCookies:
      process.env.NODE_ENV === "production" && baseURL.startsWith("https://"),
    defaultCookieAttributes: {
      httpOnly: true,
      sameSite: "lax",
    },
  },
  plugins: [
    organization({
      allowUserToCreateOrganization: false,
    }),
    admin({
      defaultRole: "user",
      adminRoles: ["admin", "platform_admin"],
      roles: {
        ...defaultRoles,
        admin: adminAc,
        platform_admin: adminAc,
        user: userAc,
      },
    }),
    twoFactor({
      issuer: "OBAF",
    }),
  ],
  trustedOrigins: [
    baseURL,
    "http://localhost:3000",
    "http://127.0.0.1:3000",
  ],
});

export type Session = typeof auth.$Infer.Session;
