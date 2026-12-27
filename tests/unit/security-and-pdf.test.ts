import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isBlockedIp } from "@/core/security/ssrf";
import {
  detectAndValidateMime,
  generateStorageKey,
  signDownloadToken,
  verifyDownloadToken,
} from "@/core/security/upload-validation";
import { renderInvoicePdfBuffer, renderLr3CopyPdfBuffer } from "@/core/pdf/templates";
import {
  addMoney,
  formatINR,
  mulQtyByRate,
  mulWeightKgByQuintalRate,
  percentOfMoney,
  splitGstHalf,
  subMoney,
} from "@/lib/decimal";
import { parseCsvObjects } from "@/lib/csv";
import { getContrastForeground, safeRedirectPath, sanitizeCsvCell } from "@/lib/utils";
import { findDependentModules, resolveEnableDependencies } from "@/core/config/modules";
import { translateTerm } from "@/core/config/tenant-blueprint";
import { hasRolePermission } from "@/core/security/guard";
import { classifyAgingBucket } from "@/modules/whatsapp_recovery/config";

describe("Security, Portability, Regression & Pure-JS PDF Engine Tests", () => {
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

  it("blocks SSRF private/loopback/metadata IPv4 AND IPv6 mapped/hex/NAT64/6to4/Teredo/ULA ranges", () => {
    // IPv4 private/reserved
    for (const ip of ["127.0.0.1", "10.0.0.1", "172.16.5.4", "192.168.1.1", "169.254.169.254", "100.64.0.1", "198.18.0.1", "0.0.0.0"]) {
      expect(isBlockedIp(ip), `Expected blocked IPv4: ${ip}`).toBe(true);
    }
    // IPv6 loopback, ULA, link-local, mapped dotted AND hex, expanded, NAT64, 6to4, Teredo, multicast
    for (const ip of [
      "::1",
      "[::1]",
      "::",
      "fc00::1",
      "fd12:3456::1",
      "fe80::1",
      "febf::1",
      "::ffff:127.0.0.1",
      "::ffff:7f00:1",
      "::ffff:a9fe:a9fe",
      "0:0:0:0:0:ffff:127.0.0.1",
      "64:ff9b::7f00:1",
      "2002:7f00:0001::",
      "2001:0000::1",
      "2001:db8::1",
      "ff02::1",
    ]) {
      expect(isBlockedIp(ip), `Expected blocked IPv6: ${ip}`).toBe(true);
    }
    // Valid global unicast public IPs
    expect(isBlockedIp("1.1.1.1")).toBe(false);
    expect(isBlockedIp("8.8.8.8")).toBe(false);
    expect(isBlockedIp("::ffff:8.8.8.8")).toBe(false);
  });

  it("validates magic-byte uploads, rejects HTML/SVG disguised as CSV, validates storage keys & signed tokens", () => {
    expect(detectAndValidateMime(Buffer.from("not actually a png"), "image/png").ok).toBe(false);
    expect(detectAndValidateMime(Buffer.from("<html><script>alert(1)</script></html>"), "text/csv").ok).toBe(false);
    expect(detectAndValidateMime(Buffer.from("<svg onload=alert(1)>"), "text/csv").ok).toBe(false);
    expect(detectAndValidateMime(Buffer.from("sku,name\nA,B"), "text/csv").ok).toBe(true);

    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    const res = detectAndValidateMime(validPng, "image/png");
    expect(res.ok).toBe(true);

    expect(() => generateStorageKey("../../../", "png")).toThrow();
    expect(generateStorageKey("tenant-1", "png")).toMatch(/^tenant-1\/\d{8}\/[0-9a-f-]+\.png$/);

    const tok = signDownloadToken("att-1", "tenant-1", 60, "user-1");
    expect(verifyDownloadToken("att-1", "tenant-1", tok, "user-1")).toBe(true);
    expect(verifyDownloadToken("att-1", "tenant-2", tok, "user-1")).toBe(false);
    expect(verifyDownloadToken("att-1", "tenant-1", tok, "user-2")).toBe(false);
    expect(verifyDownloadToken("att-1", "tenant-1", `${tok}.extra`, "user-1")).toBe(false);
  });

  it("parses RFC-4180 CSV safely and strips prototype-pollution keys", () => {
    const rows = parseCsvObjects(
      'sku,name,__proto__,constructor,salePrice\n"SKU-1","Item, Quoted",evil,evil,199.50\n',
    );
    expect(rows.length).toBe(1);
    expect(rows[0]!.sku).toBe("SKU-1");
    expect(rows[0]!.name).toBe("Item, Quoted");
    expect("__proto__" in rows[0]!).toBe(false);
    expect("constructor" in rows[0]!).toBe(false);
    expect(sanitizeCsvCell("=cmd|'/C calc'!A0")).toBe("'=cmd|'/C calc'!A0");
    expect(sanitizeCsvCell("Normal")).toBe("Normal");
  });

  it("computes exact fixed-point decimal math including Mandi quintals, odd GST splits & formatINR", () => {
    expect(addMoney("0.10", "0.20")).toBe("0.30");
    expect(subMoney("100.00", "33.33")).toBe("66.67");
    expect(mulQtyByRate("3.5000", "199.99")).toBe("699.97");
    expect(mulWeightKgByQuintalRate("500.0000", "4600.00")).toBe("23000.00");
    expect(percentOfMoney("1000.00", "18")).toBe("180.00");
    const split = splitGstHalf("10.01");
    expect(addMoney(split.cgst, split.sgst)).toBe("10.01");
    expect(formatINR("-0.00")).toBe("₹0.00");
    expect(formatINR("1234567.89")).toBe("₹12,34,567.89");
  });

  it("enforces RBAC permissions, safe redirects, prototype-safe terminology & contrast colors", () => {
    expect(hasRolePermission("staff", "finalize")).toBe(false);
    expect(hasRolePermission("dispatcher", "finalize")).toBe(false);
    expect(hasRolePermission("member", "finalize")).toBe(false);
    expect(hasRolePermission("accountant", "finalize")).toBe(true);
    expect(hasRolePermission("owner", "finalize")).toBe(true);
    expect(hasRolePermission("platform_admin", "admin")).toBe(true);

    expect(safeRedirectPath("//evil.com")).toBe("/dashboard");
    expect(safeRedirectPath("/\\evil.com")).toBe("/dashboard");
    expect(safeRedirectPath("/billing?tab=new")).toBe("/billing?tab=new");

    expect(translateTerm({}, "toString", "fallback")).toBe("fallback");
    expect(translateTerm({ party: "Brand Principal" }, "party", "Party")).toBe("Brand Principal");

    expect(getContrastForeground("#eab308")).toBe("#0f172a");
    expect(getContrastForeground("#0f766e")).toBe("#ffffff");

    expect(classifyAgingBucket(-5)).toBe("DUE_SOON");
    expect(classifyAgingBucket(5)).toBe("0_7");
    expect(classifyAgingBucket(45)).toBe("30_PLUS");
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
      paidAmount: "500.00",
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
