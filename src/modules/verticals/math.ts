import {
  addMoney,
  addQty,
  compareQty,
  mulQtyByRate,
  parseScaled,
  percentOfMoney,
  subMoney,
  subQty,
  toMoneyString,
  toQtyString,
} from "@/lib/decimal";

export const MAX_DECIMAL_12_2 = 9_999_999_999.99;

export function assertMoneyFitsDecimal12(value: string, label = "Amount"): string {
  const normalized = toMoneyString(value);
  const absScaled = parseScaled(normalized, 2);
  const max = parseScaled("9999999999.99", 2);
  if (absScaled > max || absScaled < -max) {
    throw new Error(`${label} exceeds supported maximum (₹999,99,99,999.99).`);
  }
  return normalized;
}

export function computeBrokerLoad(input: {
  grossFreight: number;
  advancePaid: number;
  dieselDeduction: number;
  dalaliPct: number;
}) {
  const gross = toMoneyString(input.grossFreight);
  const dalaliAmount = percentOfMoney(gross, input.dalaliPct);
  const deductions = addMoney(addMoney(input.advancePaid, input.dieselDeduction), dalaliAmount);
  const balancePayable = assertMoneyFitsDecimal12(subMoney(gross, deductions), "Balance payable");
  return { gross, dalaliAmount, balancePayable };
}

export function computeFleetTripProfit(input: {
  revenueAmount: number;
  vendorHireCost: number;
  fuelCost: number;
  tollCost: number;
  otherCost: number;
}) {
  const totalCost = addMoney(
    addMoney(input.vendorHireCost, input.fuelCost),
    addMoney(input.tollCost, input.otherCost),
  );
  const netProfit = assertMoneyFitsDecimal12(
    subMoney(toMoneyString(input.revenueAmount), totalCost),
    "Net profit",
  );
  return { totalCost, netProfit };
}

export function computeGateDetention(params: {
  gateInAt: Date;
  gateOutAt: Date;
  freeHours: number;
  detentionRatePerHr: string | number;
}) {
  const tatMinutes = Math.max(0, Math.round((params.gateOutAt.getTime() - params.gateInAt.getTime()) / 60_000));
  const freeMinutes = params.freeHours * 60;
  const billableMinutes = Math.max(0, tatMinutes - freeMinutes);
  const billableHours = billableMinutes === 0 ? 0 : Math.ceil(billableMinutes / 60);
  const detentionAmount = assertMoneyFitsDecimal12(
    mulQtyByRate(toQtyString(billableHours), toMoneyString(params.detentionRatePerHr)),
    "Detention amount",
  );
  return { tatMinutes, billableHours, detentionAmount };
}

export function computeMillYield(input: {
  inputWeightKg: number;
  outputWeightKg: number;
  byproductWeightKg: number;
}) {
  const inputStr = toQtyString(input.inputWeightKg);
  const outputStr = toQtyString(input.outputWeightKg);
  const bypStr = toQtyString(input.byproductWeightKg);

  const recovered = addQty(outputStr, bypStr);
  if (compareQty(inputStr, "0.0000") > 0 && compareQty(recovered, inputStr) > 0) {
    throw new Error("Output + byproduct weight cannot exceed input weight.");
  }

  const rawLoss = subQty(inputStr, recovered);
  const lossWeightKg = compareQty(rawLoss, "0.0000") < 0 ? "0.0000" : rawLoss;

  let yieldPct = "0.00";
  if (compareQty(inputStr, "0.0000") > 0) {
    const inScaled = parseScaled(inputStr, 4);
    const outScaled = parseScaled(outputStr, 4);
    // Percentage scaled to 2 decimals: (out * 10000) / in, rounded half-up
    const num = outScaled * 10_000n;
    const rounded = (num + inScaled / 2n) / inScaled;
    if (rounded > 10_000n) {
      throw new Error("Yield percentage cannot exceed 100.00%.");
    }
    const intPart = rounded / 100n;
    const fracPart = (rounded % 100n).toString().padStart(2, "0");
    yieldPct = `${intPart.toString()}.${fracPart}`;
  }

  return {
    inputWeightKg: inputStr,
    outputWeightKg: outputStr,
    byproductWeightKg: bypStr,
    lossWeightKg,
    yieldPct,
  };
}

export function computeFineWeightG(grossWeightG: number, purityPct: number): string {
  const gross = parseScaled(toQtyString(grossWeightG), 4);
  const purity = parseScaled(purityPct.toFixed(4), 4);
  const prod = gross * purity; // scale 8, need scale 4 after /100 (divide by 10^6)
  const rounded = (prod + 500_000n) / 1_000_000n;
  const intPart = rounded / 10_000n;
  const fracPart = (rounded % 10_000n).toString().padStart(4, "0");
  return `${intPart.toString()}.${fracPart}`;
}
