import { describe, expect, it } from "vitest";
import { buildGstr1Report, gstr1ToCsv } from "@/modules/billing/gstr1";
import { computeReceivablesPulse } from "@/core/insights/pulse";

describe("World-Class Capabilities: GSTR-1 Export & Receivables Pulse", () => {
  it("classifies B2B, B2CS, Exempt, HSN, skips DRAFT/CANCELLED, and emits pre-flight warnings", () => {
    const report = buildGstr1Report({
      period: "2026-12",
      supplierGstin: "27AAECA1234F1Z5",
      supplierStateCode: "27",
      invoices: [
        {
          invoiceNumber: "INV/26-27/0001",
          invoiceType: "TAX_INVOICE",
          taxMode: "GST",
          status: "FINALIZED",
          issueDateIso: "2026-12-10",
          partyName: "Vidarbha Pharma",
          partyGstin: "27AAECV9999F1Z2",
          partyStateCode: "27",
          subtotal: "1000.00",
          cgstTotal: "90.00",
          sgstTotal: "90.00",
          igstTotal: "0.00",
          grandTotal: "1180.00",
          lines: [
            { description: "Medicine", hsnSac: "3004", qty: "10.0000", unit: "BOX", rate: "100.00", taxRate: "18.00", lineTotal: "1180.00" },
          ],
        },
        {
          invoiceNumber: "INV/26-27/0002",
          invoiceType: "TAX_INVOICE",
          taxMode: "GST",
          status: "PAID",
          issueDateIso: "2026-12-12",
          partyName: "=HYPERLINK(\"evil\")",
          partyGstin: "BADGSTIN",
          partyStateCode: null,
          subtotal: "500.00",
          cgstTotal: "0.00",
          sgstTotal: "0.00",
          igstTotal: "60.00",
          grandTotal: "560.00",
          lines: [
            { description: "Gadget", hsnSac: null, qty: "1.0000", unit: "PCS", rate: "500.00", taxRate: "12.00", lineTotal: "560.00" },
          ],
        },
        {
          invoiceNumber: "BOS/26-27/0001",
          invoiceType: "BILL_OF_SUPPLY",
          taxMode: "GST",
          status: "FINALIZED",
          issueDateIso: "2026-12-14",
          partyName: "Exempt Buyer",
          partyGstin: null,
          partyStateCode: "27",
          subtotal: "200.00",
          cgstTotal: "0.00",
          sgstTotal: "0.00",
          igstTotal: "0.00",
          grandTotal: "200.00",
          lines: [
            { description: "Grain", hsnSac: "1001", qty: "2.0000", unit: "BAG", rate: "100.00", taxRate: "0.00", lineTotal: "200.00" },
          ],
        },
        {
          invoiceNumber: "INV/26-27/0003",
          invoiceType: "TAX_INVOICE",
          taxMode: "GST",
          status: "DRAFT",
          issueDateIso: "2026-12-15",
          partyName: "Draft Party",
          partyGstin: null,
          partyStateCode: "27",
          subtotal: "9999.00",
          cgstTotal: "0.00",
          sgstTotal: "0.00",
          igstTotal: "0.00",
          grandTotal: "9999.00",
          lines: [],
        },
        {
          invoiceNumber: "INV/26-27/0004",
          invoiceType: "TAX_INVOICE",
          taxMode: "GST",
          status: "CANCELLED",
          issueDateIso: "2026-12-15",
          partyName: "Cancelled Party",
          partyGstin: null,
          partyStateCode: "27",
          subtotal: "8888.00",
          cgstTotal: "0.00",
          sgstTotal: "0.00",
          igstTotal: "0.00",
          grandTotal: "8888.00",
          lines: [],
        },
      ],
    });

    expect(report.fp).toBe("122026");
    expect(report.summary.includedInvoices).toBe(3);
    expect(report.summary.skippedDraftOrCancelled).toBe(2);
    expect(report.summary.b2bCount).toBe(1);
    expect(report.summary.b2csCount).toBe(1);
    expect(report.summary.exemptCount).toBe(1);
    expect(report.summary.totalTaxable).toBe("1500.00");
    expect(report.summary.totalCgst).toBe("90.00");
    expect(report.summary.totalSgst).toBe("90.00");
    expect(report.summary.totalIgst).toBe("60.00");
    expect(report.summary.totalGrand).toBe("1940.00");
    expect(report.hsn).toHaveLength(2);
    expect(report.warnings.map((w) => w.code)).toEqual(
      expect.arrayContaining(["INVALID_GSTIN", "MISSING_STATE_CODE", "MISSING_HSN"]),
    );

    const csv = gstr1ToCsv(report);
    expect(csv).toContain("B2B");
    expect(csv).toContain("B2CS");
    expect(csv).toContain("EXEMPT");
    expect(csv).toContain("HSN");
    // Formula injection neutralized cleanly
    expect(csv).not.toContain(",=HYPERLINK");
  });

  it("computes exact 30-day cashflow metrics and all 5 IST aging buckets", () => {
    const now = new Date("2026-12-29T06:00:00.000Z"); // 2026-12-29 11:30 IST
    const pulse = computeReceivablesPulse(
      [
        { grandTotal: "1000.00", paidAmount: "1000.00", status: "PAID", issueDate: "2026-12-20T05:00:00Z", dueDate: "2026-12-25T05:00:00Z" },
        { grandTotal: "500.00", paidAmount: "0.00", status: "FINALIZED", issueDate: "2026-12-28T05:00:00Z", dueDate: "2027-01-05T05:00:00Z" }, // DUE_SOON
        { grandTotal: "200.00", paidAmount: "50.00", status: "PARTIAL", issueDate: "2026-12-10T05:00:00Z", dueDate: "2026-12-25T05:00:00Z" }, // 4d late
        { grandTotal: "300.00", paidAmount: "0.00", status: "FINALIZED", issueDate: "2026-12-01T05:00:00Z", dueDate: "2026-12-18T05:00:00Z" }, // 11d late
        { grandTotal: "400.00", paidAmount: "0.00", status: "FINALIZED", issueDate: "2026-11-10T05:00:00Z", dueDate: "2026-12-09T05:00:00Z" }, // 20d late (older than 30d issue)
        { grandTotal: "600.00", paidAmount: "0.00", status: "FINALIZED", issueDate: "2026-10-01T05:00:00Z", dueDate: "2026-11-01T05:00:00Z" }, // 58d late
        { grandTotal: "9999.00", paidAmount: "0.00", status: "CANCELLED", issueDate: "2026-12-28T05:00:00Z", dueDate: "2026-12-28T05:00:00Z" },
      ],
      now,
    );

    expect(pulse.billed30d).toBe("2000.00");
    expect(pulse.collected30d).toBe("1050.00");
    expect(pulse.collectionRatePct).toBe(53);
    expect(pulse.outstandingTotal).toBe("1950.00");
    expect(pulse.overdueCount).toBe(4);
    expect(pulse.buckets.find((b) => b.key === "DUE_SOON")?.amount).toBe("500.00");
    expect(pulse.buckets.find((b) => b.key === "0_7")?.amount).toBe("150.00");
    expect(pulse.buckets.find((b) => b.key === "8_15")?.amount).toBe("300.00");
    expect(pulse.buckets.find((b) => b.key === "16_30")?.amount).toBe("400.00");
    expect(pulse.buckets.find((b) => b.key === "30_PLUS")?.amount).toBe("600.00");
  });

  it("splits mixed-rate multi-line B2CS and HSN taxable values and taxes exactly", () => {
    const report = buildGstr1Report({
      period: "2026-12",
      supplierGstin: "27AAECA1234F1Z5",
      supplierStateCode: "27",
      invoices: [
        {
          invoiceNumber: "INV/26-27/0099",
          invoiceType: "TAX_INVOICE",
          taxMode: "GST",
          status: "FINALIZED",
          issueDateIso: "2026-12-20",
          partyName: "Retail Walk-In",
          partyGstin: null,
          partyStateCode: "27",
          subtotal: "1500.00",
          cgstTotal: "120.00",
          sgstTotal: "120.00",
          igstTotal: "0.00",
          grandTotal: "1740.00",
          lines: [
            {
              description: "Item A 12%",
              hsnSac: "3004",
              qty: "2.0000",
              unit: "BOX",
              rate: "250.00",
              taxRate: "12.00",
              cgstAmount: "30.00",
              sgstAmount: "30.00",
              igstAmount: "0.00",
              lineTotal: "560.00",
            },
            {
              description: "Item B 18%",
              hsnSac: "8471",
              qty: "1.0000",
              unit: "PCS",
              rate: "1000.00",
              taxRate: "18.00",
              cgstAmount: "90.00",
              sgstAmount: "90.00",
              igstAmount: "0.00",
              lineTotal: "1180.00",
            },
          ],
        },
      ],
    });

    expect(report.b2cs).toHaveLength(2);
    expect(report.b2cs.find((b) => b.rt === "12.00")).toMatchObject({ txval: "500.00", camt: "30.00", samt: "30.00" });
    expect(report.b2cs.find((b) => b.rt === "18.00")).toMatchObject({ txval: "1000.00", camt: "90.00", samt: "90.00" });
    expect(report.hsn.find((h) => h.hsn_sc === "3004")).toMatchObject({ txval: "500.00", camt: "30.00", samt: "30.00", iamt: "0.00" });
    expect(report.hsn.find((h) => h.hsn_sc === "8471")).toMatchObject({ txval: "1000.00", camt: "90.00", samt: "90.00", iamt: "0.00" });
  });
});
