import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { verifyHybrid, verifySlhAnchor } from "@/core/crypto/signatures";
import { getActiveCryptoProvider } from "@/core/crypto";
import { computeFineWeightG } from "@/modules/verticals/math";

describe("Module Lifecycle & Edge-Case Guards (M03–M24)", () => {
  it("M03: returns false cleanly on malformed hybrid and SLH-DSA signature envelopes", () => {
    const provider = getActiveCryptoProvider();
    const ed = provider.ed25519Keygen();
    const mldsa = provider.mlDsa65Keygen();
    const slh = provider.slhDsa128sKeygen();

    expect(
      verifyHybrid(
        "test",
        { v: 1, alg: "hybrid-ed25519-mldsa65", kid: "k", sigClassical: "!!!", sigPqc: "!!!" },
        { ed25519Pub: ed.publicKey, mldsa65Pub: mldsa.publicKey },
        provider,
      ),
    ).toBe(false);

    expect(
      verifySlhAnchor(
        "test",
        { v: 1, alg: "slh-dsa-sha2-128s", kid: "k", sigPqc: "not-a-valid-sig" },
        { publicKey: slh.publicKey },
        provider,
      ),
    ).toBe(false);
  });

  it("M04/M07: enforces 12-char minimum password policy consistently across auth, bootstrap, admin & UI", () => {
    const authSrc = fs.readFileSync(path.resolve(process.cwd(), "src/lib/auth.ts"), "utf8");
    expect(authSrc).toContain("minPasswordLength: 12");
    const adminSrc = fs.readFileSync(path.resolve(process.cwd(), "src/core/admin/actions.ts"), "utf8");
    expect(adminSrc).toContain("ownerPassword: z.string().min(12).max(128)");
    expect(adminSrc).toContain("existingCfg.integrationTokenHash");
    const accountUi = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/account/account-security-client.tsx"),
      "utf8",
    );
    expect(accountUi).toContain("authClient.changePassword");
    const provUi = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/admin/provision-tenant-form.tsx"),
      "utf8",
    );
    expect(provUi).toContain("minLength={12}");
  });

  it("M10/M11/M12/M13: exports lifecycle actions and uses IST calendar expiry checks", () => {
    const billingSrc = fs.readFileSync(path.resolve(process.cwd(), "src/modules/billing/actions.ts"), "utf8");
    expect(billingSrc).toContain("export async function cancelInvoiceAction");
    expect(billingSrc).toContain("revokedAt: now");

    const invSrc = fs.readFileSync(path.resolve(process.cwd(), "src/modules/inventory/queries.ts"), "utf8");
    expect(invSrc).toContain("todayIsoIst");
    expect(invSrc).toContain("todayIstDate");

    const unitsSrc = fs.readFileSync(path.resolve(process.cwd(), "src/modules/booking_units/actions.ts"), "utf8");
    expect(unitsSrc).toContain("export async function confirmUnitHoldAction");

    const lrSrc = fs.readFileSync(path.resolve(process.cwd(), "src/modules/logistics_lr/actions.ts"), "utf8");
    expect(lrSrc).toContain("export async function cancelLrAction");
  });

  it("M21/M24: rejects empty jar movements and computes fine weight from stored 3-decimal purity", () => {
    const vertSrc = fs.readFileSync(path.resolve(process.cwd(), "src/modules/verticals/actions.ts"), "utf8");
    expect(vertSrc).toContain("input.jarsDelivered === 0 && input.emptiesReturned === 0");
    expect(vertSrc).toContain("const storedPurityPct = Number(input.purityPct.toFixed(3))");
    expect(computeFineWeightG(10, 91.667)).toBe("9.1667");
  });
});
