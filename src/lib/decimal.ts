/**
 * Exact fixed-point decimal helpers using BigInt scaled integers.
 * Prevents IEEE-754 floating-point drift in money (scale=2) and qty/weight (scale=4).
 */

export function parseScaled(value: string | number | bigint, scale: number): bigint {
  if (typeof value === "bigint") return value;
  const raw = typeof value === "number" ? value.toFixed(scale) : value.trim();
  if (!raw || raw === "-" || raw === "+") return 0n;
  const negative = raw.startsWith("-");
  const cleaned = raw.replace(/^[+-]/, "").replace(/,/g, "");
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
  return negative ? -scaled : scaled;
}

export function formatScaled(value: bigint, scale: number): string {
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

export function formatINR(amount: string | number): string {
  const n = Number(toMoneyString(amount));
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}
