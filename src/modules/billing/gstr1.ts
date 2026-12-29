import {
  addMoney,
  addQty,
  compareMoney,
  subMoney,
} from "@/lib/decimal";
import { buildCsvContent } from "@/lib/csv";

export type Gstr1InvoiceInput = {
  invoiceNumber: string;
  invoiceType: string;
  taxMode: string;
  status: string;
  issueDateIso: string; // YYYY-MM-DD (IST)
  partyName: string;
  partyGstin: string | null; // Decrypted server-side ONLY for authorized finalize/admin role
  partyStateCode: string | null;
  subtotal: string;
  discountTotal?: string;
  roundOff?: string;
  cgstTotal: string;
  sgstTotal: string;
  igstTotal: string;
  grandTotal: string;
  lines: Array<{
    description: string;
    hsnSac: string | null;
    qty: string;
    unit: string;
    rate: string;
    taxRate: string;
    cgstAmount?: string;
    sgstAmount?: string;
    igstAmount?: string;
    lineTotal: string;
  }>;
};

export type Gstr1Warning = {
  invoiceNumber: string;
  code:
    | "MISSING_HSN"
    | "MISSING_STATE_CODE"
    | "INVALID_GSTIN"
    | "ZERO_TAX_ON_GST_INVOICE"
    | "PLACE_OF_SUPPLY_MISMATCH"
    | "NON_GST_EXCLUDED"
    | "PATTI_INWARD_EXCLUDED";
  message: string;
};

export type Gstr1ExportResult = {
  period: string; // YYYY-MM
  fp: string; // MMYYYY (GST portal format)
  supplierGstin: string | null;
  supplierStateCode: string | null;
  summary: {
    includedInvoices: number;
    skippedDraftOrCancelled: number;
    excludedPattiOrNonGst: number;
    b2bCount: number;
    b2csCount: number;
    exemptCount: number;
    totalTaxable: string;
    totalCgst: string;
    totalSgst: string;
    totalIgst: string;
    totalGrand: string;
  };
  b2b: Array<{
    ctin: string;
    partyName: string;
    pos: string;
    inum: string;
    idt: string;
    val: string;
    txval: string;
    cgst: string;
    sgst: string;
    igst: string;
  }>;
  b2cs: Array<{
    pos: string;
    sply_ty: "INTRA" | "INTER";
    rt: string;
    txval: string;
    camt: string;
    samt: string;
    iamt: string;
  }>;
  exempt: Array<{
    inum: string;
    idt: string;
    invoiceType: string;
    partyName: string;
    val: string;
  }>;
  hsn: Array<{
    hsn_sc: string;
    uqc: string;
    qty: string;
    txval: string;
    camt: string;
    samt: string;
    iamt: string;
  }>;
  warnings: Gstr1Warning[];
};

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const STATE_CODE_RE = /^(0[1-9]|[12]\d|3[0-8]|97)$/;

const UQC_MAP: Record<string, string> = {
  PCS: "PCS-PIECES",
  PC: "PCS-PIECES",
  PIECE: "PCS-PIECES",
  PIECES: "PCS-PIECES",
  NOS: "NOS-NUMBERS",
  NO: "NOS-NUMBERS",
  UNIT: "UNT-UNITS",
  KG: "KGS-KILOGRAMS",
  KGS: "KGS-KILOGRAMS",
  GM: "GMS-GRAMMES",
  GMS: "GMS-GRAMMES",
  QTL: "QTL-QUINTAL",
  QUINTAL: "QTL-QUINTAL",
  TON: "TON-TONNES",
  MT: "MTS-METRIC TON",
  BOX: "BOX-BOX",
  BAG: "BAG-BAGS",
  LTR: "LTR-LITRES",
  L: "LTR-LITRES",
  ML: "MLT-MILLILITRE",
  MTR: "MTR-METERS",
  M: "MTR-METERS",
  SQFT: "SQF-SQUARE FEET",
  CUM: "CBM-CUBIC METERS",
  CBM: "CBM-CUBIC METERS",
  SET: "SET-SETS",
  STRIP: "OTH-OTHERS",
  PACK: "PAC-PACKS",
  TRIP: "OTH-OTHERS",
};

function mapUqc(rawUnit: string): string {
  const clean = rawUnit.trim().toUpperCase();
  if (!clean) return "OTH-OTHERS";
  return UQC_MAP[clean] ?? "OTH-OTHERS";
}

function toGstDate(isoDate: string): string {
  const [y, m, d] = isoDate.split("-");
  return y && m && d ? `${d}-${m}-${y}` : isoDate;
}

/**
 * Pure deterministic GSTR-1 aggregator and pre-flight validator using exact BigInt math.
 * - Excludes DRAFT and CANCELLED invoices.
 * - Excludes inward Mandi PATTI and COMPOSITION/NON_GST records from outward GST totals (with explicit warnings).
 * - Uses `subtotal - discountTotal` (never folds `roundOff` into taxable value).
 * - Prefers valid buyer GSTIN state prefix over stale/default state code for Place of Supply.
 * - Uses exact per-line `cgstAmount`/`sgstAmount`/`igstAmount` for mixed-rate B2CS & HSN buckets.
 */
export function buildGstr1Report(params: {
  period: string; // YYYY-MM
  supplierGstin: string | null;
  supplierStateCode: string | null;
  invoices: Gstr1InvoiceInput[];
  initialSkippedCount?: number;
}): Gstr1ExportResult {
  const [year, month] = params.period.split("-");
  const fp = `${month ?? "01"}${year ?? "2026"}`;
  const rawSupState = (params.supplierStateCode ?? "").trim().padStart(2, "0").slice(-2);
  const supGstinClean = (params.supplierGstin ?? "").trim().toUpperCase();
  const supplierState =
    supGstinClean.length >= 2 && STATE_CODE_RE.test(supGstinClean.slice(0, 2))
      ? supGstinClean.slice(0, 2)
      : STATE_CODE_RE.test(rawSupState)
        ? rawSupState
        : "";

  let includedInvoices = 0;
  let skippedDraftOrCancelled = params.initialSkippedCount ?? 0;
  let excludedPattiOrNonGst = 0;
  let totalTaxable = "0.00";
  let totalCgst = "0.00";
  let totalSgst = "0.00";
  let totalIgst = "0.00";
  let totalGrand = "0.00";

  const b2b: Gstr1ExportResult["b2b"] = [];
  const exempt: Gstr1ExportResult["exempt"] = [];
  const warnings: Gstr1Warning[] = [];

  const b2csMap = new Map<
    string,
    { pos: string; sply_ty: "INTRA" | "INTER"; rt: string; txval: string; camt: string; samt: string; iamt: string }
  >();
  const hsnMap = new Map<
    string,
    { hsn_sc: string; uqc: string; qty: string; txval: string; camt: string; samt: string; iamt: string }
  >();

  for (const inv of params.invoices) {
    if (inv.status === "DRAFT" || inv.status === "CANCELLED") {
      skippedDraftOrCancelled++;
      continue;
    }

    // Inward Mandi Patti is a purchase/farmer settlement bill, NOT an outward GST supply
    if (inv.invoiceType === "PATTI") {
      excludedPattiOrNonGst++;
      warnings.push({
        invoiceNumber: inv.invoiceNumber,
        code: "PATTI_INWARD_EXCLUDED",
        message: "Mandi Patti settlement excluded from outward GSTR-1 totals.",
      });
      continue;
    }

    // Composition (CMP-08) and Non-GST bills are excluded from regular GSTR-1 tax/exempt tables
    if (inv.taxMode !== "GST") {
      excludedPattiOrNonGst++;
      warnings.push({
        invoiceNumber: inv.invoiceNumber,
        code: "NON_GST_EXCLUDED",
        message: `${inv.taxMode} bill excluded from regular GST outward GSTR-1 tables.`,
      });
      continue;
    }

    includedInvoices++;
    totalGrand = addMoney(totalGrand, inv.grandTotal);

    if (inv.invoiceType === "BILL_OF_SUPPLY") {
      exempt.push({
        inum: inv.invoiceNumber,
        idt: toGstDate(inv.issueDateIso),
        invoiceType: inv.invoiceType,
        partyName: inv.partyName,
        val: inv.grandTotal,
      });
      continue;
    }

    const totalTax = addMoney(addMoney(inv.cgstTotal, inv.sgstTotal), inv.igstTotal);
    const baseNet = subMoney(inv.subtotal, inv.discountTotal ?? "0.00");
    const roundOff = inv.roundOff ?? "0.00";
    const derivedFromGrand = subMoney(subMoney(inv.grandTotal, totalTax), roundOff);
    const cleanTaxable =
      compareMoney(baseNet, "0.00") > 0
        ? baseNet
        : compareMoney(derivedFromGrand, "0.00") >= 0
          ? derivedFromGrand
          : "0.00";

    const isInter = compareMoney(inv.igstTotal, "0.00") > 0;
    const normalizedGstin = (inv.partyGstin ?? "").trim().toUpperCase();
    const hasValidGstin = Boolean(normalizedGstin && GSTIN_RE.test(normalizedGstin));
    const rawPartyState = (inv.partyStateCode ?? "").trim().padStart(2, "0").slice(-2);
    const validPartyState = STATE_CODE_RE.test(rawPartyState) ? rawPartyState : "";

    // Always prefer valid GSTIN 2-digit prefix over default/stale party stateCode
    const pos = hasValidGstin
      ? normalizedGstin.slice(0, 2)
      : validPartyState || supplierState || "00";

    if (compareMoney(totalTax, "0.00") === 0) {
      warnings.push({
        invoiceNumber: inv.invoiceNumber,
        code: "ZERO_TAX_ON_GST_INVOICE",
        message: "GST invoice carries ₹0.00 tax — verify exempt/nil-rated classification.",
      });
    }
    if (!validPartyState && !hasValidGstin) {
      warnings.push({
        invoiceNumber: inv.invoiceNumber,
        code: "MISSING_STATE_CODE",
        message: "Party state code is missing or invalid; defaulted to supplier state for Place of Supply.",
      });
    }
    if (supplierState && STATE_CODE_RE.test(pos) && compareMoney(totalTax, "0.00") > 0) {
      const sameState = pos === supplierState;
      if (sameState && isInter) {
        warnings.push({
          invoiceNumber: inv.invoiceNumber,
          code: "PLACE_OF_SUPPLY_MISMATCH",
          message: `IGST charged even though Place of Supply (${pos}) matches supplier state (${supplierState}).`,
        });
      } else if (!sameState && !isInter) {
        warnings.push({
          invoiceNumber: inv.invoiceNumber,
          code: "PLACE_OF_SUPPLY_MISMATCH",
          message: `CGST/SGST charged even though Place of Supply (${pos}) differs from supplier state (${supplierState}).`,
        });
      }
    }

    totalTaxable = addMoney(totalTaxable, cleanTaxable);
    totalCgst = addMoney(totalCgst, inv.cgstTotal);
    totalSgst = addMoney(totalSgst, inv.sgstTotal);
    totalIgst = addMoney(totalIgst, inv.igstTotal);

    if (normalizedGstin && !hasValidGstin) {
      warnings.push({
        invoiceNumber: inv.invoiceNumber,
        code: "INVALID_GSTIN",
        message: `Buyer GSTIN "${normalizedGstin.slice(0, 15)}" failed format check; bucketed under B2CS.`,
      });
    }

    if (hasValidGstin) {
      b2b.push({
        ctin: normalizedGstin,
        partyName: inv.partyName,
        pos,
        inum: inv.invoiceNumber,
        idt: toGstDate(inv.issueDateIso),
        val: inv.grandTotal,
        txval: cleanTaxable,
        cgst: inv.cgstTotal,
        sgst: inv.sgstTotal,
        igst: inv.igstTotal,
      });
    } else {
      const sply_ty: "INTRA" | "INTER" = isInter ? "INTER" : "INTRA";
      const hasPerLineTax =
        inv.lines.length > 0 &&
        inv.lines.every(
          (l) => l.cgstAmount !== undefined && l.sgstAmount !== undefined && l.igstAmount !== undefined,
        );
      if (hasPerLineTax) {
        for (const l of inv.lines) {
          const lCgst = l.cgstAmount!;
          const lSgst = l.sgstAmount!;
          const lIgst = l.igstAmount!;
          const lTax = addMoney(addMoney(lCgst, lSgst), lIgst);
          const lTxRaw = subMoney(l.lineTotal, lTax);
          const lTx = compareMoney(lTxRaw, "0.00") >= 0 ? lTxRaw : "0.00";
          const key = `${pos}|${sply_ty}|${l.taxRate}`;
          const existing = b2csMap.get(key) ?? {
            pos,
            sply_ty,
            rt: l.taxRate,
            txval: "0.00",
            camt: "0.00",
            samt: "0.00",
            iamt: "0.00",
          };
          existing.txval = addMoney(existing.txval, lTx);
          existing.camt = addMoney(existing.camt, lCgst);
          existing.samt = addMoney(existing.samt, lSgst);
          existing.iamt = addMoney(existing.iamt, lIgst);
          b2csMap.set(key, existing);
        }
      } else {
        const invRate = inv.lines[0]?.taxRate ?? "0.00";
        const key = `${pos}|${sply_ty}|${invRate}`;
        const existing = b2csMap.get(key) ?? {
          pos,
          sply_ty,
          rt: invRate,
          txval: "0.00",
          camt: "0.00",
          samt: "0.00",
          iamt: "0.00",
        };
        existing.txval = addMoney(existing.txval, cleanTaxable);
        existing.camt = addMoney(existing.camt, inv.cgstTotal);
        existing.samt = addMoney(existing.samt, inv.sgstTotal);
        existing.iamt = addMoney(existing.iamt, inv.igstTotal);
        b2csMap.set(key, existing);
      }
    }

    for (const line of inv.lines) {
      const hsn = (line.hsnSac ?? "").trim();
      if (!hsn) {
        warnings.push({
          invoiceNumber: inv.invoiceNumber,
          code: "MISSING_HSN",
          message: `Line "${line.description.slice(0, 40)}" is missing an HSN/SAC code.`,
        });
      }
      const uqc = mapUqc(line.unit);
      const hsnKey = `${hsn || "UNMAPPED"}|${uqc}`;
      const agg = hsnMap.get(hsnKey) ?? {
        hsn_sc: hsn || "UNMAPPED",
        uqc,
        qty: "0.0000",
        txval: "0.00",
        camt: "0.00",
        samt: "0.00",
        iamt: "0.00",
      };
      agg.qty = addQty(agg.qty, line.qty);
      if (
        line.cgstAmount !== undefined &&
        line.sgstAmount !== undefined &&
        line.igstAmount !== undefined
      ) {
        const lTax = addMoney(addMoney(line.cgstAmount, line.sgstAmount), line.igstAmount);
        const lTxRaw = subMoney(line.lineTotal, lTax);
        agg.txval = addMoney(agg.txval, compareMoney(lTxRaw, "0.00") >= 0 ? lTxRaw : "0.00");
        agg.camt = addMoney(agg.camt, line.cgstAmount);
        agg.samt = addMoney(agg.samt, line.sgstAmount);
        agg.iamt = addMoney(agg.iamt, line.igstAmount);
      } else {
        const lineShareTaxable =
          inv.lines.length === 1
            ? cleanTaxable
            : compareMoney(line.lineTotal, "0.00") > 0
              ? line.lineTotal
              : "0.00";
        agg.txval = addMoney(agg.txval, lineShareTaxable);
        if (inv.lines.length === 1) {
          agg.camt = addMoney(agg.camt, inv.cgstTotal);
          agg.samt = addMoney(agg.samt, inv.sgstTotal);
          agg.iamt = addMoney(agg.iamt, inv.igstTotal);
        }
      }
      hsnMap.set(hsnKey, agg);
    }
  }

  return {
    period: params.period,
    fp,
    supplierGstin: supGstinClean || null,
    supplierStateCode: supplierState || null,
    summary: {
      includedInvoices,
      skippedDraftOrCancelled,
      excludedPattiOrNonGst,
      b2bCount: b2b.length,
      b2csCount: b2csMap.size,
      exemptCount: exempt.length,
      totalTaxable,
      totalCgst,
      totalSgst,
      totalIgst,
      totalGrand,
    },
    b2b,
    b2cs: Array.from(b2csMap.values()),
    exempt,
    hsn: Array.from(hsnMap.values()),
    warnings,
  };
}

export function gstr1ToCsv(report: Gstr1ExportResult): string {
  const headers = ["Section", "InvoiceNo", "Date", "GSTIN_Or_POS", "Party_Or_Type", "TaxableValue", "CGST", "SGST", "IGST", "InvoiceTotal"];
  const rows: string[][] = [];
  for (const r of report.b2b) {
    rows.push(["B2B", r.inum, r.idt, r.ctin, r.partyName, r.txval, r.cgst, r.sgst, r.igst, r.val]);
  }
  for (const r of report.b2cs) {
    rows.push(["B2CS", "", report.period, `${r.pos} (${r.sply_ty})`, `Rate ${r.rt}%`, r.txval, r.camt, r.samt, r.iamt, ""]);
  }
  for (const r of report.exempt) {
    rows.push(["EXEMPT", r.inum, r.idt, "", `${r.partyName} (${r.invoiceType})`, r.val, "0.00", "0.00", "0.00", r.val]);
  }
  for (const h of report.hsn) {
    rows.push(["HSN", "", report.period, h.hsn_sc, `${h.qty} ${h.uqc}`, h.txval, h.camt, h.samt, h.iamt, ""]);
  }
  return buildCsvContent(headers, rows);
}
