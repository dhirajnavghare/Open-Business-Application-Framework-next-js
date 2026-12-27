import { describe, expect, it } from "vitest";
import { MODULE_KEYS, MODULE_MANIFESTS } from "@/core/config/modules";
import { INDUSTRY_PRESETS } from "@/core/config/presets";
import { buildCsvContent, escapeCsvCell } from "@/lib/csv";
import {
  computeBrokerLoad,
  computeFineWeightG,
  computeFleetTripProfit,
  computeGateDetention,
  computeMillYield,
} from "@/modules/verticals/math";

describe("41 Industry Presets integrity", () => {
  it("contains 41 unique presets referencing valid modules and landing paths", () => {
    expect(INDUSTRY_PRESETS.length).toBe(41);
    const keys = INDUSTRY_PRESETS.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);

    const validModuleSet = new Set<string>(MODULE_KEYS);
    for (const preset of INDUSTRY_PRESETS) {
      expect(preset.modules.length, `${preset.key} should enable >= 1 module`).toBeGreaterThan(0);
      for (const m of preset.modules) {
        expect(validModuleSet.has(m), `${preset.key} has unknown module ${m}`).toBe(true);
      }
      const allowedLandings = new Set([
        "/dashboard",
        ...preset.modules.map((m) => MODULE_MANIFESTS[m].routePrefix),
      ]);
      expect(
        allowedLandings.has(preset.defaultLandingPath),
        `${preset.key} landing ${preset.defaultLandingPath} not backed by enabled modules`,
      ).toBe(true);
      expect(preset.primaryColor).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(preset.accentColor).toMatch(/^#[0-9a-fA-F]{6}$/);
    }
  });
});

describe("Deep vertical math helpers", () => {
  it("computes broker load dalali and balance payable accurately", () => {
    const res = computeBrokerLoad({
      grossFreight: 25000,
      advancePaid: 10000,
      dieselDeduction: 2500,
      dalaliPct: 2,
    });
    expect(res.gross).toBe("25000.00");
    expect(res.dalaliAmount).toBe("500.00");
    expect(res.balancePayable).toBe("12000.00");
  });

  it("computes fleet trip net profit including loss trips", () => {
    const profit = computeFleetTripProfit({
      revenueAmount: 45000,
      vendorHireCost: 28000,
      fuelCost: 8500,
      tollCost: 1800,
      otherCost: 700,
    });
    expect(profit.totalCost).toBe("39000.00");
    expect(profit.netProfit).toBe("6000.00");

    const loss = computeFleetTripProfit({
      revenueAmount: 20000,
      vendorHireCost: 18000,
      fuelCost: 3500,
      tollCost: 500,
      otherCost: 0,
    });
    expect(loss.netProfit).toBe("-2000.00");
  });

  it("computes gate TAT and detention billing strictly after free hours", () => {
    const gateIn = new Date("2026-12-27T08:00:00Z");
    const withinFree = computeGateDetention({
      gateInAt: gateIn,
      gateOutAt: new Date("2026-12-27T11:45:00Z"),
      freeHours: 4,
      detentionRatePerHr: 250,
    });
    expect(withinFree.tatMinutes).toBe(225);
    expect(withinFree.billableHours).toBe(0);
    expect(withinFree.detentionAmount).toBe("0.00");

    const overFree = computeGateDetention({
      gateInAt: gateIn,
      gateOutAt: new Date("2026-12-27T13:10:00Z"), // 5h 10m => 2 billable hrs rounded up
      freeHours: 4,
      detentionRatePerHr: "250.00",
    });
    expect(overFree.tatMinutes).toBe(310);
    expect(overFree.billableHours).toBe(2);
    expect(overFree.detentionAmount).toBe("500.00");
  });

  it("computes agro mill yield percentage and process loss", () => {
    const res = computeMillYield({
      inputWeightKg: 1000,
      outputWeightKg: 720,
      byproductWeightKg: 220,
    });
    expect(res.yieldPct).toBe("72.00");
    expect(res.lossWeightKg).toBe("60.0000");

    const zero = computeMillYield({
      inputWeightKg: 0,
      outputWeightKg: 0,
      byproductWeightKg: 0,
    });
    expect(zero.yieldPct).toBe("0.00");
    expect(zero.lossWeightKg).toBe("0.0000");
  });

  it("computes jewellery fine gold weight to 4 decimal places", () => {
    expect(computeFineWeightG(10, 91.6)).toBe("9.1600");
    expect(computeFineWeightG(25.5, 99.9)).toBe("25.4745");
  });
});

describe("Formula-injection-safe CSV serializer", () => {
  it("neutralizes spreadsheet formula prefixes and quotes special characters", () => {
    expect(escapeCsvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(escapeCsvCell("+SUM(A1:A2)")).toBe("'+SUM(A1:A2)");
    expect(escapeCsvCell("-100")).toBe("'-100");
    expect(escapeCsvCell("@evil")).toBe("'@evil");
    expect(escapeCsvCell('Item, "A"')).toBe('"Item, ""A"""');
    const csv = buildCsvContent(["Name", "Note"], [["Acme", "=1+1"]]);
    expect(csv.startsWith("\uFEFFName,Note\r\n")).toBe(true);
    expect(csv).toContain("Acme,'=1+1");
  });
});
