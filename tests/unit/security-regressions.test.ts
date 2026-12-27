import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isValidIsoDate, todayIsoIst } from "@/lib/date-utils";
import { buildCustomFieldsZodSchema } from "@/core/custom-fields/schema";
import { generateScopedIntegrationToken } from "@/core/security/integration-auth";
import { getTrustedClientIp } from "@/core/security/client-ip";
import { computeMillYield } from "@/modules/verticals/math";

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
  });
});
