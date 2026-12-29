import { describe, expect, it } from "vitest";
import { INDUSTRY_PRESETS } from "@/core/config/presets";
import { getContrastForeground, safeRedirectPath, sanitizeCsvCell } from "@/lib/utils";
import { escapeCsvCell, parseCsvMatrix } from "@/lib/csv";
import { parseScaled, toMoneyString } from "@/lib/decimal";
import { computeFineWeightG, computeMillYield } from "@/modules/verticals/math";
import { buildGstr1Report } from "@/modules/billing/gstr1";
import { computeReceivablesPulse } from "@/core/insights/pulse";
import { normalizeAndValidateDomain } from "@/core/config/hostname";
import { detectAndValidateMime, signDownloadToken, verifyDownloadToken } from "@/core/security/upload-validation";
import { validateOutboundWebhookUrl } from "@/core/security/ssrf";
import { renderInvoicePdfBuffer } from "@/core/pdf/templates";

function wcagContrastRatio(hexA: string, hexB: string): number {
  const lum = (hex: string) => {
    const clean = hex.replace("#", "");
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  };
  const l1 = lum(hexA);
  const l2 = lum(hexB);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

describe("Zero-Defect Regression Suite", () => {
  it("ZD-10/11: getContrastForeground maximizes WCAG 2.2 ratio on ALL 41 presets (primary & accent >= 4.5:1)", () => {
    for (const preset of INDUSTRY_PRESETS) {
      for (const bg of [preset.primaryColor, preset.accentColor]) {
        const fg = getContrastForeground(bg);
        const ratio = wcagContrastRatio(bg, fg);
        const altFg = fg === "#ffffff" ? "#0f172a" : "#ffffff";
        const altRatio = wcagContrastRatio(bg, altFg);
        expect(ratio).toBeGreaterThanOrEqual(altRatio);
        expect(ratio, `${preset.key} ${bg} vs ${fg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("ZD-20/48: decimal parsing avoids float .toFixed drift and rejects sub-unit mill bypass & malformed commas", () => {
    expect(toMoneyString(1.005)).toBe("1.01");
    expect(toMoneyString("1.005")).toBe("1.01");
    expect(parseScaled("12,34,567.89", 2)).toBe(123456789n);
    expect(() => parseScaled("12,34,5678", 2)).toThrow();
    expect(() => parseScaled("1,,2", 2)).toThrow();
    expect(() =>
      computeMillYield({ inputWeightKg: 0.00001, outputWeightKg: 500, byproductWeightKg: 0 }),
    ).toThrow(/exceed input weight/i);
    expect(computeFineWeightG(10, 91.6)).toBe("9.1600");
  });

  it("ZD-14/17: GSTR-1 handles discount/roundOff, GSTIN precedence, UQC, PoS mismatch, PATTI & NON_GST exclusion", () => {
    const report = buildGstr1Report({
      period: "2026-12",
      supplierGstin: "27AAECA1234F1Z5",
      supplierStateCode: "27",
      invoices: [
        {
          invoiceNumber: "INV/1",
          invoiceType: "TAX_INVOICE",
          taxMode: "GST",
          status: "FINALIZED",
          issueDateIso: "2026-12-10",
          partyName: "KA Buyer",
          partyGstin: " 29aaecb1234f1z5 ",
          partyStateCode: "27", // stale default should lose to GSTIN prefix 29
          subtotal: "1000.00",
          discountTotal: "100.00",
          roundOff: "0.40",
          cgstTotal: "81.00",
          sgstTotal: "81.00", // wrong: inter-state buyer charged CGST+SGST -> warning
          igstTotal: "0.00",
          grandTotal: "1062.40",
          lines: [
            {
              description: "Item",
              hsnSac: "3004",
              qty: "2.0000",
              unit: "kg",
              rate: "500.00",
              taxRate: "18.00",
              cgstAmount: "81.00",
              sgstAmount: "81.00",
              igstAmount: "0.00",
              lineTotal: "1062.00",
            },
          ],
        },
        {
          invoiceNumber: "PAT/1",
          invoiceType: "PATTI",
          taxMode: "NON_GST",
          status: "FINALIZED",
          issueDateIso: "2026-12-11",
          partyName: "Farmer",
          partyGstin: null,
          partyStateCode: "27",
          subtotal: "5000.00",
          cgstTotal: "0.00",
          sgstTotal: "0.00",
          igstTotal: "0.00",
          grandTotal: "4900.00",
          lines: [],
        },
        {
          invoiceNumber: "CMP/1",
          invoiceType: "BILL_OF_SUPPLY",
          taxMode: "COMPOSITION",
          status: "FINALIZED",
          issueDateIso: "2026-12-12",
          partyName: "Buyer",
          partyGstin: null,
          partyStateCode: "27",
          subtotal: "500.00",
          cgstTotal: "0.00",
          sgstTotal: "0.00",
          igstTotal: "0.00",
          grandTotal: "500.00",
          lines: [],
        },
      ],
    });

    expect(report.summary.includedInvoices).toBe(1);
    expect(report.summary.excludedPattiOrNonGst).toBe(2);
    expect(report.summary.totalGrand).toBe("1062.40");
    expect(report.b2b[0]).toMatchObject({ ctin: "29AAECB1234F1Z5", pos: "29", txval: "900.00" });
    expect(report.hsn[0]?.uqc).toBe("KGS-KILOGRAMS");
    const codes = report.warnings.map((w) => w.code);
    expect(codes).toContain("PLACE_OF_SUPPLY_MISMATCH");
    expect(codes).toContain("PATTI_INWARD_EXCLUDED");
    expect(codes).toContain("NON_GST_EXCLUDED");
    expect(codes).not.toContain("MISSING_STATE_CODE");
  });

  it("ZD-45: computeReceivablesPulse uses issueDate when dueDate is null and excludes future bills from 30d window", () => {
    const now = new Date("2026-12-29T06:00:00Z");
    const pulse = computeReceivablesPulse(
      [
        { grandTotal: "100.00", paidAmount: "0.00", status: "FINALIZED", issueDate: "2026-12-20T05:00:00Z", dueDate: null },
        { grandTotal: "500.00", paidAmount: "0.00", status: "FINALIZED", issueDate: "2027-01-15T05:00:00Z", dueDate: "2027-01-20T05:00:00Z" },
      ],
      now,
      "25.00",
    );
    expect(pulse.billed30d).toBe("100.00");
    expect(pulse.collected30d).toBe("25.00");
    expect(pulse.collectionRatePct).toBe(25);
    expect(pulse.overdueCount).toBe(1);
    expect(pulse.buckets.find((b) => b.key === "8_15")?.amount).toBe("100.00");
  });

  it("ZD-43/44/52: security helpers block /login loops, leading-space CSV formulas, bad domains, SSRF creds/ports, truncated PNG & polyglot CSV", async () => {
    expect(safeRedirectPath("/login")).toBe("/dashboard");
    expect(safeRedirectPath("/login?next=/billing")).toBe("/dashboard");
    expect(safeRedirectPath("/billing?tab=new")).toBe("/billing?tab=new");
    expect(safeRedirectPath("//evil.example")).toBe("/dashboard");

    expect(sanitizeCsvCell(" =1+1")).toBe("' =1+1");
    expect(sanitizeCsvCell("|calc")).toBe("'|calc");
    expect(escapeCsvCell(" +cmd")).toBe("' +cmd");
    expect(() => parseCsvMatrix(`"${"a".repeat(20_000)}"`, 10, 1000)).toThrow();

    expect(normalizeAndValidateDomain("localhost").ok).toBe(false);
    expect(normalizeAndValidateDomain("billing.local").ok).toBe(false);
    expect(normalizeAndValidateDomain("app.internal").ok).toBe(false);
    expect(normalizeAndValidateDomain("billing.example.com").ok).toBe(true);

    // Truncated 4-byte PNG header rejected
    expect(detectAndValidateMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x00, 0x00, 0x00]), "image/png").ok).toBe(false);
    // Valid 8-byte PNG header accepted
    expect(detectAndValidateMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]), "image/png").ok).toBe(true);
    // Polyglot CSV past 16KB rejected
    const polyCsv = Buffer.from(`${"a,b\n".repeat(5000)}<img src=x onerror=alert(1)>`);
    expect(detectAndValidateMime(polyCsv, "text/csv").ok).toBe(false);
    // UTF-16 BOM rejected
    expect(detectAndValidateMime(Buffer.from([0xff, 0xfe, 0x61, 0x00]), "text/csv").ok).toBe(false);

    // Download token round-trip bound to userId
    const tok = signDownloadToken("att-1", "ten-1", 120, "usr-1");
    expect(verifyDownloadToken("att-1", "ten-1", tok, "usr-1")).toBe(true);
    expect(verifyDownloadToken("att-1", "ten-1", tok, "usr-2")).toBe(false);

    // Webhook SSRF rejects embedded credentials & non-standard ports
    expect((await validateOutboundWebhookUrl("https://user:pass@example.com/hook")).ok).toBe(false);
    expect((await validateOutboundWebhookUrl("https://example.com:8443/hook")).ok).toBe(false);
  });

  it("ZD-06: bilingual A5 Mandi Patti PDF renders mixed Marathi + English runs cleanly via BiText", async () => {
    const pdf = await renderInvoicePdfBuffer({
      docId: "DOC-1234567890ABCDEF",
      verifyUrl: "https://obaf.dev/verify/DOC-1234567890ABCDEF",
      template: "a5_bilingual_patti",
      status: "FINALIZED",
      isSigned: true,
      tenantName: "श्री ट्रेडर्स (Shri Traders)",
      tenantLegalName: "श्री ट्रेडर्स (Shri Traders)",
      tenantAddress: "नागपूर / Nagpur, Maharashtra",
      tenantGstin: "27AAECA1234F1Z5",
      tenantPhone: "9822011111",
      upiVpa: "shri@upi",
      invoiceNumber: "PAT/26-27/0001",
      invoiceType: "PATTI",
      taxMode: "NON_GST",
      issueDate: "29 Dec 2026",
      dueDate: null,
      partyName: "रामराव पाटील (Ramrao Patil)",
      partyAddress: "Wardha",
      partyGstin: null,
      partyPhone: "9822011112",
      subtotal: "5000.00",
      discountTotal: "150.00",
      cgstTotal: "0.00",
      sgstTotal: "0.00",
      igstTotal: "0.00",
      roundOff: "0.00",
      grandTotal: "4850.00",
      paidAmount: "0.00",
      notes: "तपासणी टिपणी / Quality checked",
      lines: [],
      mandi: {
        commodity: "Soybean / सोयाबीन",
        bagsCount: 2,
        grossWeightKg: "102.0000",
        tareWeightKg: "2.0000",
        netWeightKg: "100.0000",
        ratePerQuintal: "5000.00",
        grossValue: "5000.00",
        hamaliCharge: "25.00",
        tulaiCharge: "25.00",
        commissionPct: "2.00",
        commissionAmount: "100.00",
        netPayable: "4850.00",
      },
      sigFingerprint: "abcdef0123456789",
    });
    expect(pdf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(pdf.byteLength).toBeGreaterThan(2000);
  });
});
