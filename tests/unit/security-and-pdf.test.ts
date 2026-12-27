import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isBlockedIp } from "@/core/security/ssrf";
import { detectAndValidateMime, signDownloadToken, verifyDownloadToken } from "@/core/security/upload-validation";
import { renderInvoicePdfBuffer, renderLr3CopyPdfBuffer } from "@/core/pdf/templates";
import { addMoney, mulQtyByRate, percentOfMoney, subMoney } from "@/lib/decimal";
import { findDependentModules, resolveEnableDependencies } from "@/core/config/modules";

describe("Security, Portability & Pure-JS PDF Engine Tests", () => {
  it("contains zero MySQL-8-only syntax, zero TEXT/JSON defaults, and <=64 char identifiers in migrations", () => {
    const migDir = path.resolve(process.cwd(), "drizzle/migrations");
    const files = fs.readdirSync(migDir).filter((f) => f.endsWith(".sql"));
    expect(files.length).toBeGreaterThan(0);

    for (const file of files) {
      const sql = fs.readFileSync(path.join(migDir, file), "utf8");
      expect(sql).not.toMatch(/utf8mb4_0900_ai_ci/i);
      expect(sql).not.toMatch(/\b(text|mediumtext|json)\b[^\n,]*DEFAULT\s+/i);
      const idents = [...sql.matchAll(/`([a-zA-Z0-9_]+)`/g)].map((m) => m[1]!);
      for (const id of idents) {
        expect(id.length, `Identifier too long: ${id}`).toBeLessThanOrEqual(64);
      }
    }
  });

  it("blocks SSRF private/loopback/metadata IP ranges and allows public IPs", () => {
    expect(isBlockedIp("127.0.0.1")).toBe(true);
    expect(isBlockedIp("10.0.0.1")).toBe(true);
    expect(isBlockedIp("172.16.5.4")).toBe(true);
    expect(isBlockedIp("192.168.1.1")).toBe(true);
    expect(isBlockedIp("169.254.169.254")).toBe(true);
    expect(isBlockedIp("::1")).toBe(true);
    expect(isBlockedIp("fc00::1")).toBe(true);
    expect(isBlockedIp("1.1.1.1")).toBe(false);
    expect(isBlockedIp("8.8.8.8")).toBe(false);
  });

  it("validates magic-byte uploads and signed download tokens", () => {
    const fakePdfAsPng = Buffer.from("not actually a png file", "utf8");
    expect(detectAndValidateMime(fakePdfAsPng, "image/png").ok).toBe(false);

    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    const res = detectAndValidateMime(validPng, "image/png");
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.mime).toBe("image/png");

    const tok = signDownloadToken("att-1", "tenant-1", 60);
    expect(verifyDownloadToken("att-1", "tenant-1", tok)).toBe(true);
    expect(verifyDownloadToken("att-1", "tenant-2", tok)).toBe(false);
    expect(verifyDownloadToken("att-2", "tenant-1", tok)).toBe(false);
  });

  it("computes exact fixed-point decimal money without float drift", () => {
    expect(addMoney("0.10", "0.20")).toBe("0.30");
    expect(subMoney("100.00", "33.33")).toBe("66.67");
    expect(mulQtyByRate("3.5000", "199.99")).toBe("699.97");
    expect(percentOfMoney("1000.00", "18")).toBe("180.00");
  });

  it("resolves module dependency graphs cleanly", () => {
    const deps = resolveEnableDependencies("client_portal", new Set());
    expect(deps).toContain("client_portal");
    expect(findDependentModules("billing", new Set(["billing", "inventory"]))).toEqual([]);
  });

  it("renders valid pure-JS PDF buffers for A4 GST, Thermal 80mm, A5 Bilingual Patti (Devanagari), and 3-Copy LR", async () => {
    const baseInvoice = {
      docId: "DOC-TEST1234",
      verifyUrl: "http://localhost:3000/verify/DOC-TEST1234",
      tenantName: "OBAF Demo",
      tenantLegalName: "OBAF Demo Pvt. Ltd.",
      tenantAddress: "Nagpur, Maharashtra",
      tenantGstin: "••••••••F1Z5",
      tenantPhone: "+919822000000",
      upiVpa: "obaf@upi",
      invoiceNumber: "INV/2026-27/0001",
      invoiceType: "TAX_INVOICE",
      taxMode: "GST",
      issueDate: "27 Dec 2026",
      dueDate: "26 Jan 2027",
      partyName: "Vidarbha Traders",
      partyAddress: "Wardha Road, Nagpur",
      partyGstin: null,
      partyPhone: "+919822099999",
      subtotal: "1000.00",
      discountTotal: "0.00",
      cgstTotal: "90.00",
      sgstTotal: "90.00",
      igstTotal: "0.00",
      roundOff: "0.00",
      grandTotal: "1180.00",
      paidAmount: "0.00",
      notes: "Thank you for your business.",
      lines: [
        {
          description: "Paracetamol 500mg Box",
          hsnSac: "3004",
          qty: "10.0000",
          unit: "BOX",
          rate: "100.00",
          taxRate: "18.00",
          lineTotal: "1180.00",
        },
      ],
      sigFingerprint: "abcdef0123456789",
    };

    const a4 = await renderInvoicePdfBuffer({ ...baseInvoice, template: "a4_gst_invoice" });
    expect(a4.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    const thermal = await renderInvoicePdfBuffer({ ...baseInvoice, template: "thermal_80mm" });
    expect(thermal.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    const patti = await renderInvoicePdfBuffer({
      ...baseInvoice,
      template: "a5_bilingual_patti",
      mandi: {
        commodity: "सोयाबीन (Soybean)",
        bagsCount: 10,
        grossWeightKg: "520.0000",
        tareWeightKg: "20.0000",
        netWeightKg: "500.0000",
        ratePerQuintal: "4600.00",
        grossValue: "23000.00",
        hamaliCharge: "150.00",
        tulaiCharge: "50.00",
        commissionPct: "2.50",
        commissionAmount: "575.00",
        netPayable: "22225.00",
      },
    });
    expect(patti.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    const lrPdf = await renderLr3CopyPdfBuffer({
      docId: "LR-TEST1234",
      verifyUrl: "http://localhost:3000/verify/LR-TEST1234",
      tenantName: "Nagpur PTL",
      tenantAddress: "Nagpur Hub",
      tenantPhone: "+919822033333",
      lrNumber: "LR/2026-27/0001",
      lrDate: "27 Dec 2026",
      originCity: "Nagpur",
      destinationCity: "Pune",
      paymentType: "TO_PAY",
      consignorName: "Orange City Textiles",
      consigneeName: "Deccan Garments",
      descriptionOfGoods: "Cotton Bales",
      packagesCount: 10,
      actualWeightKg: "250.0000",
      chargedWeightKg: "250.0000",
      freightAmount: "2000.00",
      hamaliAmount: "100.00",
      docketCharge: "50.00",
      totalFreight: "2150.00",
      sigFingerprint: "1234567890abcdef",
    });
    expect(lrPdf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  });
});
