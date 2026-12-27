import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isValidIsoDate, todayIsoIst } from "@/lib/date-utils";
import { buildCustomFieldsZodSchema } from "@/core/custom-fields/schema";
import { generateScopedIntegrationToken } from "@/core/security/integration-auth";
import { getTrustedClientIp } from "@/core/security/client-ip";
import { isBlockedIp } from "@/core/security/ssrf";
import { detectAndValidateMime } from "@/core/security/upload-validation";
import { readJsonBodyWithLimit } from "@/core/security/request-body";
import { getBetterAuthSecret, getCronSecret, getEnv, resetEnvCache } from "@/lib/env";
import { computeMillYield } from "@/modules/verticals/math";
import type { NextRequest } from "next/server";

describe("Security & Correctness Regression Guards", () => {
  it("never exports unauthenticated internal helpers from 'use server' files", () => {
    const forbiddenExports: Array<{ file: string; fn: string }> = [
      { file: "src/modules/booking_units/actions.ts", fn: "export async function reserveUnitAtomically" },
      { file: "src/modules/whatsapp_recovery/actions.ts", fn: "export async function dispatchReminderRecord" },
      { file: "src/core/admin/governance-actions.ts", fn: "export async function listTenantGovernanceData" },
    ];
    for (const check of forbiddenExports) {
      const src = fs.readFileSync(path.resolve(process.cwd(), check.file), "utf8");
      expect(src, `${check.file} must not expose ${check.fn}`).not.toContain(check.fn);
    }
  });

  it("ignores spoofed proxy forwarding headers when TRUST_PROXY_HEADERS is false", () => {
    const prev = process.env.TRUST_PROXY_HEADERS;
    process.env.TRUST_PROXY_HEADERS = "false";
    try {
      const hdrs = new Headers({
        "x-forwarded-for": "1.2.3.4",
        "x-real-ip": "5.6.7.8",
      });
      expect(getTrustedClientIp(hdrs)).toBeNull();
    } finally {
      if (prev === undefined) delete process.env.TRUST_PROXY_HEADERS;
      else process.env.TRUST_PROXY_HEADERS = prev;
    }
  });

  it("generates tenant-scoped SHA3-256-hashed device integration tokens", () => {
    const tid = "11111111-2222-4333-8444-555555555555";
    const t = generateScopedIntegrationToken(tid);
    expect(t.rawToken.startsWith(`obaf_dev_${tid}_`)).toBe(true);
    expect(t.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(t.tokenPrefix).not.toBe(t.rawToken);
  });

  it("rejects impossible calendar dates and coerces empty custom-field numbers safely", () => {
    expect(isValidIsoDate("2026-02-28")).toBe(true);
    expect(isValidIsoDate("2026-02-31")).toBe(false);
    expect(isValidIsoDate("2026-13-01")).toBe(false);
    expect(isValidIsoDate("2026-02-28garbage")).toBe(false);
    expect(todayIsoIst(new Date("2026-12-27T20:00:00Z"))).toBe("2026-12-28");

    const schema = buildCustomFieldsZodSchema([
      { fieldKey: "count", label: "Count", fieldType: "number", required: true },
      { fieldKey: "dt", label: "Date", fieldType: "date", required: true },
    ]);
    expect(schema.safeParse({ count: "", dt: "2026-02-28" }).success).toBe(false);
    expect(schema.safeParse({ count: false, dt: "2026-02-28" }).success).toBe(false);
    expect(schema.safeParse({ count: 12, dt: "2026-02-31" }).success).toBe(false);
    expect(schema.safeParse({ count: "12.5", dt: "2026-02-28" }).success).toBe(true);
  });

  it("rejects agro mill yields where output + byproduct exceeds input (no DECIMAL overflow)", () => {
    expect(() =>
      computeMillYield({ inputWeightKg: 0.001, outputWeightKg: 1000, byproductWeightKg: 0 }),
    ).toThrow(/cannot exceed input weight/i);
    expect(() =>
      computeMillYield({ inputWeightKg: 1000, outputWeightKg: 800, byproductWeightKg: 250 }),
    ).toThrow(/cannot exceed input weight/i);
    const exact = computeMillYield({ inputWeightKg: 1000, outputWeightKg: 725, byproductWeightKg: 225 });
    expect(exact.yieldPct).toBe("72.50");
    expect(exact.lossWeightKg).toBe("50.0000");
  });

  it("ensures webhook dispatcher handles Node Happy Eyeballs { all: true } lookup", () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), "src/core/webhooks/dispatcher.ts"),
      "utf8",
    );
    expect(src).toContain("opts.all");
    expect(src).toContain("[{ address: params.pinnedAddress, family: params.pinnedFamily }]");
  });

  it("requires verifiedAt IS NOT NULL for custom domain tenant resolution", () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), "src/core/config/tenant-blueprint.ts"),
      "utf8",
    );
    expect(src).toContain("isNotNull(tenantDomains.verifiedAt)");
  });

  it("ensures release.yml includes security-events: write for called ci.yml", () => {
    const yml = fs.readFileSync(
      path.resolve(process.cwd(), ".github/workflows/release.yml"),
      "utf8",
    );
    expect(yml).toContain("security-events: write");
  });

  it("ensures Dockerfile supplies build-only placeholders without high-entropy literal keys", () => {
    const df = fs.readFileSync(path.resolve(process.cwd(), "Dockerfile"), "utf8");
    expect(df).toContain("MYSQL_HOST=build-only.invalid");
    expect(df).toContain("BETTER_AUTH_URL=https://build-only.invalid");
    expect(df).not.toMatch(/OBAF_MASTER_KEY_HEX=[0-9a-f]{64}/i);
    expect(df).not.toContain("--chown=obaf:nodejs /app/.next");
    expect(df).toContain("chown -R obaf:nodejs /app/storage/uploads");
  });

  it("prefers x-real-ip and rightmost XFF hop when TRUST_PROXY_HEADERS=true (anti-spoofing)", () => {
    const prevTrust = process.env.TRUST_PROXY_HEADERS;
    const prevCount = process.env.TRUSTED_PROXY_COUNT;
    process.env.TRUST_PROXY_HEADERS = "true";
    process.env.TRUSTED_PROXY_COUNT = "1";
    resetEnvCache();
    try {
      expect(
        getTrustedClientIp(
          new Headers({
            "x-forwarded-for": "1.2.3.4, 203.0.113.99",
            "x-real-ip": "198.51.100.42",
          }),
        ),
      ).toBe("198.51.100.42");
      expect(
        getTrustedClientIp(
          new Headers({
            "x-forwarded-for": "1.2.3.4, 203.0.113.99",
          }),
        ),
      ).toBe("203.0.113.99");
    } finally {
      if (prevTrust === undefined) delete process.env.TRUST_PROXY_HEADERS;
      else process.env.TRUST_PROXY_HEADERS = prevTrust;
      if (prevCount === undefined) delete process.env.TRUSTED_PROXY_COUNT;
      else process.env.TRUSTED_PROXY_COUNT = prevCount;
      resetEnvCache();
    }
  });

  it("rejects placeholder secrets, short CRON_SECRET, and DB_SSL_REJECT_UNAUTHORIZED=false in production", () => {
    const envObj = process.env as Record<string, string | undefined>;
    const prevEnv = {
      NODE_ENV: envObj.NODE_ENV,
      BETTER_AUTH_SECRET: envObj.BETTER_AUTH_SECRET,
      CRON_SECRET: envObj.CRON_SECRET,
      MYSQL_HOST: envObj.MYSQL_HOST,
      MYSQL_USER: envObj.MYSQL_USER,
      MYSQL_PASSWORD: envObj.MYSQL_PASSWORD,
      MYSQL_DATABASE: envObj.MYSQL_DATABASE,
      DB_SSL: envObj.DB_SSL,
      DB_SSL_REJECT_UNAUTHORIZED: envObj.DB_SSL_REJECT_UNAUTHORIZED,
    };
    envObj.NODE_ENV = "production";
    envObj.MYSQL_HOST = "db.internal";
    envObj.MYSQL_USER = "obaf";
    envObj.MYSQL_PASSWORD = "strong-test-db-password";
    envObj.MYSQL_DATABASE = "obaf_db";
    envObj.BETTER_AUTH_SECRET = "replace-with-64-hex-chars-from-crypto-random-bytes-32";
    envObj.CRON_SECRET = "short-cron-secret";
    envObj.DB_SSL = "true";
    envObj.DB_SSL_REJECT_UNAUTHORIZED = "false";
    resetEnvCache();
    try {
      expect(() => getBetterAuthSecret()).toThrow(/placeholder/i);
      expect(() => getCronSecret()).toThrow(/>= 32/);
      envObj.CRON_SECRET = "replace-with-random-cron-secret-min-32-chars";
      expect(() => getCronSecret()).toThrow(/placeholder/i);
      expect(() => getEnv()).toThrow(/DB_SSL_REJECT_UNAUTHORIZED/i);
    } finally {
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete envObj[k];
        else envObj[k] = v;
      }
      resetEnvCache();
    }
  });

  it("blocks extended IPv6 SSRF ranges and late CSV HTML/SVG polyglots", () => {
    expect(isBlockedIp("::ffff:0:127.0.0.1")).toBe(true);
    expect(isBlockedIp("64:ff9b:1::1")).toBe(true);
    expect(isBlockedIp("fec0::1")).toBe(true);

    const lateSvg = Buffer.from(`${"a,b\n".repeat(700)}<svg onload=alert(1)>`);
    expect(detectAndValidateMime(lateSvg, "text/csv").ok).toBe(false);
    const cleanCsv = Buffer.from("name,qty\nRice,10\n");
    expect(detectAndValidateMime(cleanCsv, "text/csv").ok).toBe(true);
  });

  it("enforces streaming byte limit in readJsonBodyWithLimit even without Content-Length", async () => {
    const oversized = JSON.stringify({ data: "x".repeat(2048) });
    const req = new Request("https://example.test/api/test", {
      method: "POST",
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(oversized));
          controller.close();
        },
      }),
      // @ts-expect-error Node fetch duplex option for streaming request body
      duplex: "half",
    }) as unknown as NextRequest;
    const res = await readJsonBodyWithLimit(req, 512);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.response.status).toBe(413);
    }
  });

  it("keeps core hardening invariants across attachments, auth, cron, blueprint, proxy, SW, and scaffolder", () => {
    const attList = fs.readFileSync(path.resolve(process.cwd(), "src/app/api/attachments/route.ts"), "utf8");
    expect(attList).toContain('role === "portal_client"');
    expect(attList).toContain("readBytesWithLimit");

    const attGet = fs.readFileSync(path.resolve(process.cwd(), "src/app/api/attachments/[id]/route.ts"), "utf8");
    expect(attGet).toContain("!token || !verifyDownloadToken");
    expect(attGet).toContain('m.role === "portal_client"');

    const authRoute = fs.readFileSync(path.resolve(process.cwd(), "src/app/api/auth/[...all]/route.ts"), "utf8");
    expect(authRoute).toContain('"/api/auth/organization/delete"');
    expect(authRoute).toContain("checkRateLimit");

    const cronRem = fs.readFileSync(path.resolve(process.cwd(), "src/app/api/cron/daily-reminders/route.ts"), "utf8");
    expect(cronRem).toContain("pool.getConnection()");
    expect(cronRem).toContain("lockConn.release()");

    const blueprint = fs.readFileSync(path.resolve(process.cwd(), "src/core/config/tenant-blueprint.ts"), "utf8");
    expect(blueprint).toContain("delete merged.integrationTokenHash");

    const proxy = fs.readFileSync(path.resolve(process.cwd(), "src/proxy.ts"), "utf8");
    expect(proxy).toContain("Cross-Origin-Opener-Policy");
    expect(proxy).toContain("Cross-Origin-Resource-Policy");
    expect(proxy).toContain('"connect-src \'self\'"');
    expect(proxy).toContain('pathname.startsWith("/api/")');

    const sw = fs.readFileSync(path.resolve(process.cwd(), "src/sw/service-worker.ts"), "utf8");
    expect(sw).toContain("CacheableResponsePlugin");
    expect(sw).toContain("url.origin === self.location.origin");
    expect(sw).not.toContain("obaf-public-pages");

    const scaffold = fs.readFileSync(path.resolve(process.cwd(), "scripts/create-module.ts"), "utf8");
    expect(scaffold).toContain('moduleKey: "${rawKey}"');
  });
});
