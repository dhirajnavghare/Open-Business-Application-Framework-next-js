import {
  addMoney,
  mulQtyByRate,
  percentOfMoney,
  splitGstHalf,
} from "@/lib/decimal";

export type BillingLineDraft = {
  qty: string | number;
  rate: string | number;
  taxRate: string | number;
};

/**
 * Pure exact BigInt multi-line invoice calculator shared across UI previews and unit tests.
 */
export function computeMultiLineInvoiceTotals(
  lines: BillingLineDraft[],
  options: { taxMode: string; isInterState: boolean },
): {
  subtotal: string;
  cgstTotal: string;
  sgstTotal: string;
  igstTotal: string;
  taxTotal: string;
  grandTotal: string;
} {
  let subtotal = "0.00";
  let cgstTotal = "0.00";
  let sgstTotal = "0.00";
  let igstTotal = "0.00";

  for (const line of lines) {
    const qtyNum = Number(line.qty);
    const rateNum = Number(line.rate);
    if (!Number.isFinite(qtyNum) || !Number.isFinite(rateNum) || qtyNum <= 0 || rateNum < 0) {
      continue;
    }
    const lineSub = mulQtyByRate(line.qty, line.rate);
    subtotal = addMoney(subtotal, lineSub);

    const effTax = options.taxMode === "GST" ? Number(line.taxRate) || 0 : 0;
    if (effTax > 0) {
      const taxAmt = percentOfMoney(lineSub, effTax);
      if (options.isInterState) {
        igstTotal = addMoney(igstTotal, taxAmt);
      } else {
        const half = splitGstHalf(taxAmt);
        cgstTotal = addMoney(cgstTotal, half.cgst);
        sgstTotal = addMoney(sgstTotal, half.sgst);
      }
    }
  }

  const taxTotal = addMoney(addMoney(cgstTotal, sgstTotal), igstTotal);
  const grandTotal = addMoney(subtotal, taxTotal);
  return { subtotal, cgstTotal, sgstTotal, igstTotal, taxTotal, grandTotal };
}
