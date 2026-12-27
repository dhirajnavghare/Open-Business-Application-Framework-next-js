/* eslint-disable jsx-a11y/alt-text */
import path from "node:path";
import React from "react";
import { Document, Font, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import QRCode from "qrcode";
import { compareMoney, subMoney } from "@/lib/decimal";

let fontsRegistered = false;

function ensureFontsRegistered() {
  if (fontsRegistered) return;
  const fontsDir = path.resolve(process.cwd(), "assets/fonts");
  Font.register({
    family: "NotoSans",
    fonts: [
      { src: path.join(fontsDir, "NotoSans-Regular.ttf"), fontWeight: "normal" },
      { src: path.join(fontsDir, "NotoSans-Bold.ttf"), fontWeight: "bold" },
    ],
  });
  Font.register({
    family: "NotoDevanagari",
    src: path.join(fontsDir, "NotoSansDevanagari-Regular.ttf"),
  });
  fontsRegistered = true;
}

export type PdfTemplateType =
  | "a4_gst_invoice"
  | "thermal_80mm"
  | "a5_bilingual_patti"
  | "lr_3copy_bilty";

export type PdfInvoiceData = {
  docId: string;
  verifyUrl: string;
  template: PdfTemplateType;
  tenantName: string;
  tenantLegalName: string;
  tenantAddress: string;
  tenantGstin: string | null;
  tenantPhone: string | null;
  upiVpa: string | null;
  invoiceNumber: string;
  invoiceType: string;
  taxMode: string;
  issueDate: string;
  dueDate: string | null;
  partyName: string;
  partyAddress: string;
  partyGstin: string | null;
  partyPhone: string | null;
  subtotal: string;
  discountTotal: string;
  cgstTotal: string;
  sgstTotal: string;
  igstTotal: string;
  roundOff: string;
  grandTotal: string;
  paidAmount: string;
  notes: string | null;
  lines: Array<{
    description: string;
    hsnSac: string | null;
    qty: string;
    unit: string;
    rate: string;
    taxRate: string;
    lineTotal: string;
  }>;
  mandi?: {
    commodity: string;
    bagsCount: number;
    grossWeightKg: string;
    tareWeightKg: string;
    netWeightKg: string;
    ratePerQuintal: string;
    grossValue: string;
    hamaliCharge: string;
    tulaiCharge: string;
    commissionPct: string;
    commissionAmount: string;
    netPayable: string;
  } | null;
  sigFingerprint: string;
};

export type PdfLrData = {
  docId: string;
  verifyUrl: string;
  tenantName: string;
  tenantAddress: string;
  tenantPhone: string | null;
  lrNumber: string;
  lrDate: string;
  originCity: string;
  destinationCity: string;
  paymentType: string;
  consignorName: string;
  consigneeName: string;
  descriptionOfGoods: string;
  packagesCount: number;
  actualWeightKg: string;
  chargedWeightKg: string;
  freightAmount: string;
  hamaliAmount: string;
  docketCharge: string;
  totalFreight: string;
  sigFingerprint: string;
};

const styles = StyleSheet.create({
  pageA4: {
    fontFamily: "NotoSans",
    fontSize: 9,
    padding: 28,
    color: "#0f172a",
  },
  pageA5: {
    fontFamily: "NotoSans",
    fontSize: 8.5,
    padding: 20,
    color: "#0f172a",
  },
  pageThermal: {
    fontFamily: "NotoSans",
    fontSize: 7.5,
    padding: 10,
    color: "#000000",
  },
  deva: {
    fontFamily: "NotoDevanagari",
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderBottomWidth: 1.5,
    borderBottomColor: "#0f766e",
    paddingBottom: 10,
    marginBottom: 12,
  },
  title: {
    fontSize: 16,
    fontWeight: "bold",
    color: "#0f766e",
  },
  subtitle: {
    fontSize: 8.5,
    color: "#475569",
    marginTop: 2,
  },
  metaBox: {
    borderWidth: 0.75,
    borderColor: "#cbd5e1",
    borderRadius: 3,
    padding: 8,
    marginBottom: 10,
    flexDirection: "row",
    justifyContent: "space-between",
  },
  tableHeader: {
    flexDirection: "row",
    backgroundColor: "#f1f5f9",
    borderTopWidth: 0.75,
    borderBottomWidth: 0.75,
    borderColor: "#94a3b8",
    paddingVertical: 4,
    paddingHorizontal: 4,
    fontWeight: "bold",
    fontSize: 8,
  },
  tableRow: {
    flexDirection: "row",
    borderBottomWidth: 0.5,
    borderColor: "#e2e8f0",
    paddingVertical: 4,
    paddingHorizontal: 4,
    fontSize: 8.2,
  },
  totalsBox: {
    marginTop: 10,
    marginLeft: "auto",
    width: 210,
    borderWidth: 0.75,
    borderColor: "#cbd5e1",
    padding: 8,
  },
  totalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 3,
    fontSize: 8.5,
  },
  grandTotalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: "#0f172a",
    paddingTop: 4,
    marginTop: 3,
    fontWeight: "bold",
    fontSize: 10,
  },
  footer: {
    marginTop: 16,
    borderTopWidth: 0.75,
    borderTopColor: "#cbd5e1",
    paddingTop: 8,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  qrImg: {
    width: 68,
    height: 68,
  },
  lrCopyBadge: {
    backgroundColor: "#0f766e",
    color: "#ffffff",
    paddingHorizontal: 6,
    paddingVertical: 2,
    fontSize: 7.5,
    fontWeight: "bold",
    borderRadius: 2,
  },
});

async function makeQr(data: string): Promise<string> {
  return QRCode.toDataURL(data, { margin: 1, width: 180 });
}

export async function renderInvoicePdfBuffer(data: PdfInvoiceData): Promise<Buffer> {
  ensureFontsRegistered();
  const verifyQr = await makeQr(data.verifyUrl);
  const balanceDue = subMoney(data.grandTotal, data.paidAmount);
  const upiAmount = compareMoney(balanceDue, "0.00") > 0 ? balanceDue : "0.00";
  const upiQr =
    data.upiVpa && compareMoney(upiAmount, "0.00") > 0
      ? await makeQr(
          `upi://pay?pa=${encodeURIComponent(data.upiVpa)}&pn=${encodeURIComponent(data.tenantName)}&am=${encodeURIComponent(upiAmount)}&cu=INR&tn=${encodeURIComponent(data.invoiceNumber)}`,
        )
      : null;

  if (data.template === "thermal_80mm") {
    const estimatedHeight = Math.max(360, 260 + data.lines.length * 24);
    const doc = (
      <Document>
        <Page size={{ width: 226.77, height: estimatedHeight }} style={styles.pageThermal}>
          <Text style={{ fontWeight: "bold", fontSize: 10, textAlign: "center" }}>
            {data.tenantLegalName}
          </Text>
          <Text style={{ textAlign: "center", marginTop: 1 }}>{data.tenantAddress}</Text>
          {data.tenantGstin && <Text style={{ textAlign: "center" }}>GSTIN: {data.tenantGstin}</Text>}
          <Text style={{ marginTop: 6, borderTopWidth: 0.5, borderColor: "#000", paddingTop: 4 }}>
            No: {data.invoiceNumber}
          </Text>
          <Text>Date: {data.issueDate}</Text>
          <Text>Party: {data.partyName}</Text>
          <View style={{ marginTop: 6, borderTopWidth: 0.5, borderBottomWidth: 0.5, borderColor: "#000", paddingVertical: 3 }}>
            {data.lines.map((l, idx) => (
              <View key={idx} style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 2 }}>
                <Text style={{ width: "60%" }}>{l.description} ({l.qty} {l.unit})</Text>
                <Text style={{ width: "38%", textAlign: "right" }}>Rs. {l.lineTotal}</Text>
              </View>
            ))}
          </View>
          <View style={{ marginTop: 4, flexDirection: "row", justifyContent: "space-between", fontWeight: "bold", fontSize: 9 }}>
            <Text>TOTAL</Text>
            <Text>Rs. {data.grandTotal}</Text>
          </View>
          <View style={{ alignItems: "center", marginTop: 8 }}>
            <Image src={verifyQr} style={{ width: 64, height: 64 }} />
            <Text style={{ fontSize: 6.5, marginTop: 2 }}>PQC Signed: {data.sigFingerprint}</Text>
          </View>
        </Page>
      </Document>
    );
    return Buffer.from(await renderToBuffer(doc));
  }

  if (data.template === "a5_bilingual_patti") {
    const doc = (
      <Document>
        <Page size="A5" style={styles.pageA5}>
          <View style={styles.headerRow}>
            <View>
              <Text style={styles.title}>{data.tenantLegalName}</Text>
              <Text style={[styles.deva, { fontSize: 9, color: "#0f766e", marginTop: 2 }]}>
                विक्री पट्टी / हिशोब पत्रक (Bilingual Mandi Patti)
              </Text>
              <Text style={styles.subtitle}>{data.tenantAddress}</Text>
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <Text style={{ fontWeight: "bold" }}>{data.invoiceNumber}</Text>
              <Text style={styles.subtitle}>दिनांक / Date: {data.issueDate}</Text>
            </View>
          </View>

          <View style={styles.metaBox}>
            <View>
              <Text style={styles.deva}>शेतकरी / व्यापारी (Party): {data.partyName}</Text>
              <Text style={styles.subtitle}>{data.partyPhone ?? ""}</Text>
            </View>
            <Text style={styles.subtitle}>Mode: {data.taxMode}</Text>
          </View>

          {data.mandi ? (
            <View style={{ borderWidth: 0.75, borderColor: "#cbd5e1", padding: 8, marginBottom: 8 }}>
              <Text style={styles.deva}>माल / Commodity: {data.mandi.commodity}</Text>
              <Text style={styles.deva}>पोती / Bags: {data.mandi.bagsCount} | Gross: {data.mandi.grossWeightKg} kg | Tare: {data.mandi.tareWeightKg} kg</Text>
              <Text style={{ fontWeight: "bold", marginTop: 2 }}>
                Net Weight: {data.mandi.netWeightKg} kg | Rate/Qtl: Rs. {data.mandi.ratePerQuintal}
              </Text>
              <Text style={{ marginTop: 4 }}>Gross Value: Rs. {data.mandi.grossValue}</Text>
              <Text style={styles.deva}>वजा हमाली (Less Hamali): Rs. {data.mandi.hamaliCharge}</Text>
              <Text style={styles.deva}>वजा तुलाई (Less Tulai): Rs. {data.mandi.tulaiCharge}</Text>
              <Text style={styles.deva}>वजा कमिशन (Commission {data.mandi.commissionPct}%): Rs. {data.mandi.commissionAmount}</Text>
              <Text style={[styles.deva, { fontSize: 10, marginTop: 4 }]}>
                निव्वळ देय / Net Payable: Rs. {data.mandi.netPayable}
              </Text>
            </View>
          ) : (
            <View>
              <View style={styles.tableHeader}>
                <Text style={[styles.deva, { width: "45%" }]}>तपशील / Item</Text>
                <Text style={{ width: "15%", textAlign: "right" }}>Qty</Text>
                <Text style={{ width: "20%", textAlign: "right" }}>Rate</Text>
                <Text style={{ width: "20%", textAlign: "right" }}>Amount</Text>
              </View>
              {data.lines.map((l, i) => (
                <View key={i} style={styles.tableRow}>
                  <Text style={[styles.deva, { width: "45%" }]}>{l.description}</Text>
                  <Text style={{ width: "15%", textAlign: "right" }}>{l.qty}</Text>
                  <Text style={{ width: "20%", textAlign: "right" }}>{l.rate}</Text>
                  <Text style={{ width: "20%", textAlign: "right" }}>{l.lineTotal}</Text>
                </View>
              ))}
              <View style={styles.totalsBox}>
                <View style={styles.grandTotalRow}>
                  <Text style={styles.deva}>एकूण / Total</Text>
                  <Text>Rs. {data.grandTotal}</Text>
                </View>
              </View>
            </View>
          )}

          <View style={styles.footer}>
            <View>
              <Text style={{ fontSize: 7.5, fontWeight: "bold" }}>OBAF Quantum-Safe Verification</Text>
              <Text style={{ fontSize: 6.5, color: "#475569" }}>Ed25519 + ML-DSA-65 • {data.sigFingerprint}</Text>
              <Text style={{ fontSize: 6.5, color: "#475569" }}>{data.verifyUrl}</Text>
            </View>
            <Image src={verifyQr} style={{ width: 56, height: 56 }} />
          </View>
        </Page>
      </Document>
    );
    return Buffer.from(await renderToBuffer(doc));
  }

  // Default: A4 GST / Non-GST Invoice
  const doc = (
    <Document>
      <Page size="A4" style={styles.pageA4}>
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.title}>{data.tenantLegalName}</Text>
            <Text style={styles.subtitle}>{data.tenantAddress}</Text>
            {data.tenantGstin && <Text style={styles.subtitle}>GSTIN: {data.tenantGstin}</Text>}
            {data.tenantPhone && <Text style={styles.subtitle}>Ph: {data.tenantPhone}</Text>}
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={{ fontSize: 11, fontWeight: "bold" }}>
              {data.taxMode === "GST" ? "TAX INVOICE" : "BILL OF SUPPLY"}
            </Text>
            <Text style={{ fontSize: 10, fontWeight: "bold", marginTop: 3 }}>
              {data.invoiceNumber}
            </Text>
            <Text style={styles.subtitle}>Issue Date: {data.issueDate}</Text>
            {data.dueDate && <Text style={styles.subtitle}>Due Date: {data.dueDate}</Text>}
          </View>
        </View>

        <View style={styles.metaBox}>
          <View style={{ width: "60%" }}>
            <Text style={{ fontSize: 7.5, fontWeight: "bold", color: "#64748b" }}>BILL TO</Text>
            <Text style={{ fontSize: 10, fontWeight: "bold", marginTop: 2 }}>{data.partyName}</Text>
            <Text style={styles.subtitle}>{data.partyAddress}</Text>
            {data.partyGstin && <Text style={styles.subtitle}>GSTIN: {data.partyGstin}</Text>}
          </View>
          <View style={{ width: "36%", alignItems: "flex-end" }}>
            <Text style={{ fontSize: 7.5, fontWeight: "bold", color: "#64748b" }}>STATUS</Text>
            <Text style={{ fontSize: 9, fontWeight: "bold", marginTop: 2 }}>
              Paid: Rs. {data.paidAmount}
            </Text>
            <Text style={styles.subtitle}>Tax Mode: {data.taxMode}</Text>
          </View>
        </View>

        <View style={styles.tableHeader}>
          <Text style={{ width: "36%" }}>Description</Text>
          <Text style={{ width: "10%" }}>HSN</Text>
          <Text style={{ width: "10%", textAlign: "right" }}>Qty</Text>
          <Text style={{ width: "14%", textAlign: "right" }}>Rate (Rs.)</Text>
          <Text style={{ width: "10%", textAlign: "right" }}>Tax %</Text>
          <Text style={{ width: "20%", textAlign: "right" }}>Line Total (Rs.)</Text>
        </View>
        {data.lines.map((l, idx) => (
          <View key={idx} style={styles.tableRow}>
            <Text style={{ width: "36%" }}>{l.description}</Text>
            <Text style={{ width: "10%" }}>{l.hsnSac ?? "—"}</Text>
            <Text style={{ width: "10%", textAlign: "right" }}>{l.qty} {l.unit}</Text>
            <Text style={{ width: "14%", textAlign: "right" }}>{l.rate}</Text>
            <Text style={{ width: "10%", textAlign: "right" }}>{l.taxRate}%</Text>
            <Text style={{ width: "20%", textAlign: "right" }}>{l.lineTotal}</Text>
          </View>
        ))}

        <View style={styles.totalsBox}>
          <View style={styles.totalRow}>
            <Text>Subtotal</Text>
            <Text>Rs. {data.subtotal}</Text>
          </View>
          {Number(data.discountTotal) > 0 && (
            <View style={styles.totalRow}>
              <Text>Discount</Text>
              <Text>-Rs. {data.discountTotal}</Text>
            </View>
          )}
          {Number(data.cgstTotal) > 0 && (
            <View style={styles.totalRow}>
              <Text>CGST</Text>
              <Text>Rs. {data.cgstTotal}</Text>
            </View>
          )}
          {Number(data.sgstTotal) > 0 && (
            <View style={styles.totalRow}>
              <Text>SGST</Text>
              <Text>Rs. {data.sgstTotal}</Text>
            </View>
          )}
          {Number(data.igstTotal) > 0 && (
            <View style={styles.totalRow}>
              <Text>IGST</Text>
              <Text>Rs. {data.igstTotal}</Text>
            </View>
          )}
          {Number(data.roundOff) !== 0 && (
            <View style={styles.totalRow}>
              <Text>Round Off</Text>
              <Text>Rs. {data.roundOff}</Text>
            </View>
          )}
          <View style={styles.grandTotalRow}>
            <Text>Grand Total</Text>
            <Text>Rs. {data.grandTotal}</Text>
          </View>
        </View>

        {data.notes && (
          <View style={{ marginTop: 10 }}>
            <Text style={{ fontSize: 7.5, fontWeight: "bold", color: "#64748b" }}>NOTES</Text>
            <Text style={{ fontSize: 8, color: "#334155", marginTop: 2 }}>{data.notes}</Text>
          </View>
        )}

        <View style={styles.footer}>
          <View style={{ width: "62%" }}>
            <Text style={{ fontSize: 8, fontWeight: "bold", color: "#0f766e" }}>
              Quantum-Safe Authenticity Seal (NIST FIPS 204)
            </Text>
            <Text style={{ fontSize: 7, color: "#475569", marginTop: 2 }}>
              Signed with Hybrid Ed25519 + ML-DSA-65 • Fingerprint: {data.sigFingerprint}
            </Text>
            <Text style={{ fontSize: 7, color: "#475569", marginTop: 1 }}>
              Verify: {data.verifyUrl}
            </Text>
          </View>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {upiQr && (
              <View style={{ alignItems: "center" }}>
                <Image src={upiQr} style={styles.qrImg} />
                <Text style={{ fontSize: 6.5 }}>Scan to Pay UPI</Text>
              </View>
            )}
            <View style={{ alignItems: "center" }}>
              <Image src={verifyQr} style={styles.qrImg} />
              <Text style={{ fontSize: 6.5 }}>Verify PQC Sig</Text>
            </View>
          </View>
        </View>
      </Page>
    </Document>
  );
  return Buffer.from(await renderToBuffer(doc));
}

export async function renderLr3CopyPdfBuffer(data: PdfLrData): Promise<Buffer> {
  ensureFontsRegistered();
  const verifyQr = await makeQr(data.verifyUrl);
  const copies = ["CONSIGNOR COPY", "CONSIGNEE COPY", "DRIVER / OFFICE COPY"];

  const doc = (
    <Document>
      {copies.map((copyLabel) => (
        <Page key={copyLabel} size="A4" style={styles.pageA4}>
          <View style={styles.headerRow}>
            <View>
              <Text style={styles.title}>{data.tenantName}</Text>
              <Text style={styles.subtitle}>{data.tenantAddress}</Text>
              {data.tenantPhone && <Text style={styles.subtitle}>Ph: {data.tenantPhone}</Text>}
            </View>
            <View style={{ alignItems: "flex-end", gap: 3 }}>
              <Text style={styles.lrCopyBadge}>{copyLabel}</Text>
              <Text style={{ fontSize: 11, fontWeight: "bold" }}>LR / BILTY: {data.lrNumber}</Text>
              <Text style={styles.subtitle}>Date: {data.lrDate} • {data.paymentType}</Text>
            </View>
          </View>

          <View style={styles.metaBox}>
            <View style={{ width: "48%" }}>
              <Text style={{ fontSize: 7.5, fontWeight: "bold", color: "#64748b" }}>CONSIGNOR (FROM)</Text>
              <Text style={{ fontSize: 10, fontWeight: "bold", marginTop: 2 }}>{data.consignorName}</Text>
              <Text style={styles.subtitle}>Origin: {data.originCity}</Text>
            </View>
            <View style={{ width: "48%" }}>
              <Text style={{ fontSize: 7.5, fontWeight: "bold", color: "#64748b" }}>CONSIGNEE (TO)</Text>
              <Text style={{ fontSize: 10, fontWeight: "bold", marginTop: 2 }}>{data.consigneeName}</Text>
              <Text style={styles.subtitle}>Destination: {data.destinationCity}</Text>
            </View>
          </View>

          <View style={styles.tableHeader}>
            <Text style={{ width: "40%" }}>Description of Goods</Text>
            <Text style={{ width: "15%", textAlign: "right" }}>Packages</Text>
            <Text style={{ width: "22%", textAlign: "right" }}>Actual Wt (kg)</Text>
            <Text style={{ width: "23%", textAlign: "right" }}>Charged Wt (kg)</Text>
          </View>
          <View style={styles.tableRow}>
            <Text style={{ width: "40%" }}>{data.descriptionOfGoods}</Text>
            <Text style={{ width: "15%", textAlign: "right" }}>{data.packagesCount}</Text>
            <Text style={{ width: "22%", textAlign: "right" }}>{data.actualWeightKg}</Text>
            <Text style={{ width: "23%", textAlign: "right" }}>{data.chargedWeightKg}</Text>
          </View>

          <View style={styles.totalsBox}>
            <View style={styles.totalRow}>
              <Text>Freight</Text>
              <Text>Rs. {data.freightAmount}</Text>
            </View>
            <View style={styles.totalRow}>
              <Text>Hamali</Text>
              <Text>Rs. {data.hamaliAmount}</Text>
            </View>
            <View style={styles.totalRow}>
              <Text>Docket Charge</Text>
              <Text>Rs. {data.docketCharge}</Text>
            </View>
            <View style={styles.grandTotalRow}>
              <Text>Total Freight ({data.paymentType})</Text>
              <Text>Rs. {data.totalFreight}</Text>
            </View>
          </View>

          <View style={styles.footer}>
            <View>
              <Text style={{ fontSize: 8, fontWeight: "bold", color: "#0f766e" }}>
                PQC Verified Consignment Note ({data.sigFingerprint})
              </Text>
              <Text style={{ fontSize: 7, color: "#475569" }}>{data.verifyUrl}</Text>
            </View>
            <Image src={verifyQr} style={styles.qrImg} />
          </View>
        </Page>
      ))}
    </Document>
  );
  return Buffer.from(await renderToBuffer(doc));
}
