import { describe, expect, it } from "vitest";
import { getIndianFinancialYear, safeRedirectPath } from "@/lib/utils";
import { INDUSTRY_PRESETS } from "@/core/config/presets";
import { isValidModuleKey, MODULE_MANIFESTS } from "@/core/config/modules";
import { normalizeAndValidateDomain } from "@/core/config/hostname";
import { canonicalJson } from "@/lib/canonical-json";
import { addMoney, formatINR, mulQtyByRate, mulWeightKgByQuintalRate, percentOfMoney, splitGstHalf } from "@/lib/decimal";
import { buildCsvContent, parseCsvObjects } from "@/lib/csv";

describe("M01 Core Config, Env & Shared Libs", () => {
  it("computes Indian Financial Year strictly in Asia/Kolkata timezone", () => {
    // 2026-03-31 18:29:59 UTC = 2026-03-31 23:59:59 IST -> FY 2025-26
    expect(getIndianFinancialYear(new Date("2026-03-31T18:29:59.000Z"))).toBe("2025-26");
    // 2026-03-31 18:30:00 UTC = 2026-04-01 00:00:00 IST -> FY 2026-27
    expect(getIndianFinancialYear(new Date("2026-03-31T18:30:00.000Z"))).toBe("2026-27");
  });

  it("blocks control characters and open redirects in safeRedirectPath", () => {
    expect(safeRedirectPath("/billing\x00evil")).toBe("/dashboard");
    expect(safeRedirectPath("/billing\tfoo")).toBe("/dashboard");
    expect(safeRedirectPath("//evil.com")).toBe("/dashboard");
    expect(safeRedirectPath("/\\evil.com")).toBe("/dashboard");
    expect(safeRedirectPath("/units?tab=map")).toBe("/units?tab=map");
  });

  it("validates all industry presets have unique keys, valid modules, colors, and landing paths", () => {
    expect(INDUSTRY_PRESETS.length).toBeGreaterThanOrEqual(41);
    const seen = new Set<string>();
    for (const p of INDUSTRY_PRESETS) {
      expect(seen.has(p.key), `Duplicate preset key: ${p.key}`).toBe(false);
      seen.add(p.key);
      expect(p.modules.length).toBeGreaterThan(0);
      expect(p.primaryColor).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(p.accentColor).toMatch(/^#[0-9a-fA-F]{6}$/);
      for (const mk of p.modules) {
        expect(isValidModuleKey(mk), `Invalid module ${mk} in preset ${p.key}`).toBe(true);
      }
      if (p.defaultLandingPath !== "/dashboard") {
        const covered = p.modules.some((mk) =>
          p.defaultLandingPath.startsWith(MODULE_MANIFESTS[mk].routePrefix),
        );
        expect(covered, `Preset ${p.key} landing ${p.defaultLandingPath} not covered by enabled modules`).toBe(true);
      }
    }
  });

  it("validates hostnames, canonical JSON, decimals, and CSV safety", () => {
    expect(normalizeAndValidateDomain("Billing.Example.COM.").ok).toBe(true);
    expect(normalizeAndValidateDomain("https://evil.com").ok).toBe(false);
    expect(normalizeAndValidateDomain("127.0.0.1").ok).toBe(false);
    expect(normalizeAndValidateDomain("*.example.com").ok).toBe(false);

    expect(canonicalJson({ b: 2, a: 1, c: undefined })).toBe('{"a":1,"b":2}');
    expect(() => canonicalJson({ x: Number.NaN })).toThrow();

    expect(addMoney("0.10", "0.20")).toBe("0.30");
    expect(mulQtyByRate("2.5000", "10.10")).toBe("25.25");
    expect(mulWeightKgByQuintalRate("250.0000", "4000.00")).toBe("10000.00");
    expect(percentOfMoney("100.00", "18")).toBe("18.00");
    expect(splitGstHalf("1.01")).toEqual({ cgst: "0.50", sgst: "0.51" });
    expect(formatINR("-0.001")).toBe("₹0.00");
    expect(formatINR("1234567.89")).toBe("₹12,34,567.89");

    const parsed = parseCsvObjects("name,__proto__\nRice,bad\n");
    expect(parsed).toHaveLength(1);
    expect(Object.getPrototypeOf(parsed[0])).toBeNull();
    expect(buildCsvContent(["h"], [["=1+1"]])).toContain("'=1+1");
  });
});
