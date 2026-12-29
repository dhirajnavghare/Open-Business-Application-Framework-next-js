import { describe, expect, it } from "vitest";
import { isDuplicateKeyError } from "@/lib/db-errors";
import { todayIsoIst } from "@/lib/date-utils";
import { computeMultiLineInvoiceTotals } from "@/modules/billing/math";
import { buildMultilingualReminder, classifyAgingBucket } from "@/modules/whatsapp_recovery/config";
import { renderInvoicePdfBuffer, renderLr3CopyPdfBuffer } from "@/core/pdf/templates";

describe("Gap Closure Unit Regressions", () => {
  it("detects MySQL/MariaDB duplicate-key errors across top-level and Drizzle cause shapes", () => {
    expect(isDuplicateKeyError({ errno: 1062 })).toBe(true);
    expect(isDuplicateKeyError({ code: "ER_DUP_ENTRY" })).toBe(true);
    expect(isDuplicateKeyError({ cause: { errno: 1062 } })).toBe(true);
    expect(isDuplicateKeyError({ cause: { code: "ER_DUP_ENTRY" } })).toBe(true);
    expect(isDuplicateKeyError({ errno: 1452 })).toBe(false);
    expect(isDuplicateKeyError(new Error("boom"))).toBe(false);
    expect(isDuplicateKeyError(null)).toBe(false);
    expect(isDuplicateKeyError("ER_DUP_ENTRY")).toBe(false);
  });

  it("formats multilingual WhatsApp reminders accurately for overdue, due-today, and future bills", () => {
    const base = {
      businessName: "Vidarbha Traders",
      partyName: "Shree Agro",
      refNumber: "INV/26-27/0001",
      amountDue: "1250.00",
      upiLink: null,
    };

    expect(buildMultilingualReminder({ ...base, language: "en", daysOverdue: 5 })).toContain("5 days overdue");
    expect(buildMultilingualReminder({ ...base, language: "en", daysOverdue: 0 })).toContain("due today");
    expect(buildMultilingualReminder({ ...base, language: "en", daysOverdue: -3 })).toContain("due in 3 days");

    expect(buildMultilingualReminder({ ...base, language: "mr", daysOverdue: 0 })).toContain("आज देय");
    expect(buildMultilingualReminder({ ...base, language: "mr", daysOverdue: -4 })).toContain("4 दिवसांत देय");

    expect(buildMultilingualReminder({ ...base, language: "hi", daysOverdue: 0 })).toContain("आज देय");
    expect(buildMultilingualReminder({ ...base, language: "hi", daysOverdue: -2 })).toContain("2 दिनों में देय");

    expect(classifyAgingBucket(-5)).toBe("DUE_SOON");
    expect(classifyAgingBucket(0)).toBe("DUE_SOON");
    expect(classifyAgingBucket(7)).toBe("0_7");
    expect(classifyAgingBucket(15)).toBe("8_15");
    expect(classifyAgingBucket(30)).toBe("16_30");
    expect(classifyAgingBucket(45)).toBe("30_PLUS");
  });

  it("forces zero GST/tax when billing mode is NON_GST (e.g., Bill of Supply)", () => {
    const totals = computeMultiLineInvoiceTotals(
      [{ qty: "2", rate: "500", taxRate: "18" }],
      { taxMode: "NON_GST", isInterState: false },
    );
    expect(totals.subtotal).toBe("1000.00");
    expect(totals.taxTotal).toBe("0.00");
    expect(totals.cgstTotal).toBe("0.00");
    expect(totals.sgstTotal).toBe("0.00");
    expect(totals.igstTotal).toBe("0.00");
    expect(totals.grandTotal).toBe("1000.00");
  });

  it("computes IST YYYY-MM-DD calendar date consistently across UTC boundaries", () => {
    expect(todayIsoIst(new Date("2026-12-28T20:00:00.000Z"))).toBe("2026-12-29");
    expect(todayIsoIst(new Date("2026-12-28T18:29:59.000Z"))).toBe("2026-12-28");
  });

  it("renders valid PDF buffers for cancelled, draft, mandi-on-A4, freight invoice, and cancelled LR documents", async () => {
    const baseInv = {
      docId: "DOC-ABCDEFGH1234",
      verifyUrl: "https://obaf.dev/verify/DOC-ABCDEFGH1234",
      tenantName: "A".repeat(120),
      tenantLegalName: "Vidarbha Test Traders Pvt Ltd",
      tenantAddress: "Nagpur, MH",
      tenantGstin: "27AAECA1234F1Z5",
      tenantPhone: "+919822000000",
      upiVpa: "test@upi",
      invoiceNumber: "INV/26-27/0009",
      invoiceType: "TAX_INVOICE",
      taxMode: "GST",
      issueDate: "29 Dec 2026",
      dueDate: "15 Jan 2027",
      partyName: "Buyer Co",
      partyAddress: "Pune",
      partyGstin: null,
      partyPhone: null,
      subtotal: "1000.00",
      discountTotal: "0.00",
      cgstTotal: "90.00",
      sgstTotal: "90.00",
      igstTotal: "0.00",
      roundOff: "0.00",
      grandTotal: "1180.00",
      paidAmount: "0.00",
      notes: "Test note",
      lines: [
        { description: "Item A", hsnSac: "3004", qty: "1.0000", unit: "BOX", rate: "1000.00", taxRate: "18.00", lineTotal: "1180.00" },
      ],
      sigFingerprint: "0123456789abcdef",
    };

    const cancelledA4 = await renderInvoicePdfBuffer({
      ...baseInv,
      template: "a4_gst_invoice",
      status: "CANCELLED",
      isSigned: false,
    });
    expect(cancelledA4.subarray(0, 5).toString("utf8")).toBe("%PDF-");

    const draftThermal = await renderInvoicePdfBuffer({
      ...baseInv,
      docId: "DRAFT",
      template: "thermal_80mm",
      status: "DRAFT",
      isSigned: false,
      sigFingerprint: "unsigned-draft",
    });
    expect(draftThermal.subarray(0, 5).toString("utf8")).toBe("%PDF-");

    const pattiA4 = await renderInvoicePdfBuffer({
      ...baseInv,
      template: "a4_gst_invoice",
      invoiceType: "PATTI",
      taxMode: "NON_GST",
      status: "FINALIZED",
      isSigned: true,
      mandi: {
        commodity: "Soybean",
        bagsCount: 10,
        grossWeightKg: "520.00",
        tareWeightKg: "20.00",
        netWeightKg: "500.00",
        ratePerQuintal: "4600.00",
        grossValue: "23000.00",
        hamaliCharge: "150.00",
        tulaiCharge: "50.00",
        commissionPct: "2.50",
        commissionAmount: "575.00",
        netPayable: "22225.00",
      },
    });
    expect(pattiA4.subarray(0, 5).toString("utf8")).toBe("%PDF-");

    const freightInv = await renderInvoicePdfBuffer({
      ...baseInv,
      template: "a4_gst_invoice",
      invoiceType: "FREIGHT_INVOICE",
      taxMode: "NON_GST",
      status: "FINALIZED",
      isSigned: true,
    });
    expect(freightInv.subarray(0, 5).toString("utf8")).toBe("%PDF-");

    const cancelledLr = await renderLr3CopyPdfBuffer({
      docId: "LR-ABCDEFGH1234",
      verifyUrl: "https://obaf.dev/verify/LR-ABCDEFGH1234",
      status: "CANCELLED",
      isSigned: false,
      tenantName: "Vidarbha Logistics",
      tenantAddress: "Nagpur",
      tenantPhone: null,
      lrNumber: "LR/26-27/0004",
      lrDate: "29 Dec 2026",
      originCity: "Nagpur",
      destinationCity: "Pune",
      paymentType: "TBB",
      consignorName: "Sender",
      consigneeName: "Receiver",
      descriptionOfGoods: "Cartons",
      packagesCount: 10,
      actualWeightKg: "250.00",
      chargedWeightKg: "250.00",
      freightAmount: "2400.00",
      hamaliAmount: "100.00",
      docketCharge: "50.00",
      totalFreight: "2550.00",
      sigFingerprint: "unsigned",
    });
    expect(cancelledLr.subarray(0, 5).toString("utf8")).toBe("%PDF-");
  });
});
