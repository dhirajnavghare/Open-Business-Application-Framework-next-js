/**
 * Exact fixed-point decimal helpers using BigInt scaled integers.
 * Prevents IEEE-754 floating-point drift in money (scale=2) and qty/weight (scale=4).
 */

/**
 * Parses a decimal string/number into a scaled BigInt integer.
 * IMPORTANT: When passed a `bigint`, it is assumed to already be scaled by `10^scale`.
 */
function numberToPlainDecimal(value: number): string {
  const s = String(value);
  if (!/[eE]/.test(s)) return s;
  const [mantissa = "0", expRaw = "0"] = s.split(/[eE]/);
  const exp = Number(expRaw);
  const neg = mantissa.startsWith("-");
  const unsigned = mantissa.replace(/^[+-]/, "");
  const [intPart = "0", fracPart = ""] = unsigned.split(".");
  const digits = intPart + fracPart;
  const decPos = intPart.length + exp;
  let plain: string;
  if (decPos <= 0) {
    plain = `0.${"0".repeat(-decPos)}${digits}`;
  } else if (decPos >= digits.length) {
    plain = `${digits}${"0".repeat(decPos - digits.length)}`;
  } else {
    plain = `${digits.slice(0, decPos)}.${digits.slice(decPos)}`;
  }
  return neg ? `-${plain}` : plain;
}

export function parseScaled(value: string | number | bigint, scale: number): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && !Number.isFinite(value)) {
    throw new Error(`Invalid non-finite decimal value: ${value}`);
  }
  const raw = typeof value === "number" ? numberToPlainDecimal(value) : value.trim();
  if (!raw || raw === "-" || raw === "+") return 0n;
  const negative = raw.startsWith("-");
  const unsigned = raw.replace(/^[+-]/, "");
  // Reject malformed comma grouping and mixed Western/Indian grouping
  if (
    unsigned.includes(",") &&
    !/^(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d+)?$/.test(unsigned)
  ) {
    throw new Error(`Invalid grouped decimal value: "${value}"`);
  }
  const cleaned = unsigned.replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(cleaned)) {
    throw new Error(`Invalid decimal value: "${value}"`);
  }
  const [intPart = "0", fracPart = ""] = cleaned.split(".");
  const padded = fracPart.padEnd(scale + 1, "0");
  const mainFrac = padded.slice(0, scale);
  const roundDigit = Number(padded[scale] ?? "0");
  let scaled = BigInt(intPart) * 10n ** BigInt(scale) + (scale > 0 ? BigInt(mainFrac) : 0n);
  if (roundDigit >= 5) {
    scaled += 1n;
  }
  if (scaled === 0n) return 0n; // Avoid -0
  return negative ? -scaled : scaled;
}

export function formatScaled(value: bigint, scale: number): string {
  if (value === 0n) {
    return scale === 0 ? "0" : `0.${"0".repeat(scale)}`;
  }
  const negative = value < 0n;
  const abs = negative ? -value : value;
  if (scale === 0) return `${negative ? "-" : ""}${abs.toString()}`;
  const factor = 10n ** BigInt(scale);
  const intPart = abs / factor;
  const fracPart = (abs % factor).toString().padStart(scale, "0");
  return `${negative ? "-" : ""}${intPart.toString()}.${fracPart}`;
}

export function toMoneyString(value: string | number | bigint): string {
  return formatScaled(parseScaled(value, 2), 2);
}

export function toQtyString(value: string | number | bigint): string {
  return formatScaled(parseScaled(value, 4), 4);
}

export function addMoney(a: string | number, b: string | number): string {
  return formatScaled(parseScaled(a, 2) + parseScaled(b, 2), 2);
}

export function subMoney(a: string | number, b: string | number): string {
  return formatScaled(parseScaled(a, 2) - parseScaled(b, 2), 2);
}

export function addQty(a: string | number, b: string | number): string {
  return formatScaled(parseScaled(a, 4) + parseScaled(b, 4), 4);
}

export function subQty(a: string | number, b: string | number): string {
  return formatScaled(parseScaled(a, 4) - parseScaled(b, 4), 4);
}

/**
 * Multiply quantity (scale 4) by unit price (scale 2) -> money (scale 2), rounded half-up.
 */
export function mulQtyByRate(qty: string | number, rate: string | number): string {
  const q = parseScaled(qty, 4);
  const r = parseScaled(rate, 2);
  const prod = q * r; // scale 6
  const sign = prod < 0n ? -1n : 1n;
  const abs = prod < 0n ? -prod : prod;
  const rounded = (abs + 5000n) / 10000n;
  return formatScaled(sign * rounded, 2);
}

/**
 * Exact Mandi weight settlement: (netWeightKg / 100) * ratePerQuintal using pure BigInt math.
 */
export function mulWeightKgByQuintalRate(weightKg: string | number, ratePerQuintal: string | number): string {
  const w = parseScaled(weightKg, 4); // kg * 10^4
  const r = parseScaled(ratePerQuintal, 2); // rupees * 10^2
  // (w / 10^4) / 100 * (r / 10^2) * 10^2 = (w * r) / 10^6
  const prod = w * r;
  const sign = prod < 0n ? -1n : 1n;
  const abs = prod < 0n ? -prod : prod;
  const rounded = (abs + 500_000n) / 1_000_000n;
  return formatScaled(sign * rounded, 2);
}

/**
 * Percentage of money (scale 2), e.g., GST 18% or mandi commission 2.5%.
 */
export function percentOfMoney(amount: string | number, pct: string | number): string {
  const a = parseScaled(amount, 2);
  const p = parseScaled(pct, 4); // allows e.g. 2.5000%
  const prod = a * p; // scale 6 -> need scale 2 after /100 (divide by 10^6)
  const sign = prod < 0n ? -1n : 1n;
  const abs = prod < 0n ? -prod : prod;
  const rounded = (abs + 500_000n) / 1_000_000n;
  return formatScaled(sign * rounded, 2);
}

/**
 * Splits total GST tax cleanly into CGST + SGST so cgst + sgst ALWAYS equals total tax exactly.
 */
export function splitGstHalf(totalTax: string | number): { cgst: string; sgst: string } {
  const paise = parseScaled(totalTax, 2);
  const cgst = paise / 2n;
  const sgst = paise - cgst;
  return { cgst: formatScaled(cgst, 2), sgst: formatScaled(sgst, 2) };
}

export function compareMoney(a: string | number, b: string | number): -1 | 0 | 1 {
  const x = parseScaled(a, 2);
  const y = parseScaled(b, 2);
  return x < y ? -1 : x > y ? 1 : 0;
}

export function compareQty(a: string | number, b: string | number): -1 | 0 | 1 {
  const x = parseScaled(a, 4);
  const y = parseScaled(b, 4);
  return x < y ? -1 : x > y ? 1 : 0;
}

/**
 * Exact BigInt-based Indian rupee formatting (avoids float drift and "-₹0.00").
 */
export function formatINR(amount: string | number): string {
  const normalized = toMoneyString(amount);
  const negative = normalized.startsWith("-");
  const unsigned = negative ? normalized.slice(1) : normalized;
  const [intRaw = "0", frac = "00"] = unsigned.split(".");
  let grouped = intRaw;
  if (intRaw.length > 3) {
    const last3 = intRaw.slice(-3);
    const head = intRaw.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
    grouped = `${head},${last3}`;
  }
  return `${negative ? "-" : ""}₹${grouped}.${frac}`;
}
