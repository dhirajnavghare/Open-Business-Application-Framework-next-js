import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

const DEFAULT_TIMEZONE = "Asia/Kolkata";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function formatDateShort(
  date: Date | string | null | undefined,
  timeZone = DEFAULT_TIMEZONE,
): string {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone,
  }).format(d);
}

export function formatDateTime(
  date: Date | string | null | undefined,
  timeZone = DEFAULT_TIMEZONE,
): string {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  }).format(d);
}

export function getIndianFinancialYear(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: DEFAULT_TIMEZONE,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);
  const year = Number(parts.find((p) => p.type === "year")?.value ?? date.getUTCFullYear());
  const month = Number(parts.find((p) => p.type === "month")?.value ?? date.getUTCMonth() + 1);
  if (month >= 4) {
    return `${year}-${String((year + 1) % 100).padStart(2, "0")}`;
  }
  return `${year - 1}-${String(year % 100).padStart(2, "0")}`;
}

export function maskSensitive(value: string | null | undefined, keepEnd = 4): string {
  if (!value) return "—";
  if (value.length <= keepEnd) return "•".repeat(value.length);
  return `${"•".repeat(Math.min(8, value.length - keepEnd))}${value.slice(-keepEnd)}`;
}

/**
 * Computes WCAG-contrasting foreground text color (`#0f172a` or `#ffffff`)
 * for arbitrary tenant-configured hex brand backgrounds.
 */
export function getContrastForeground(hexColor: string): "#0f172a" | "#ffffff" {
  const clean = hexColor.replace("#", "").trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return "#ffffff";
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const bgLum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  // Compare true WCAG 2.x contrast ratios against #ffffff (L=1.0) vs #0f172a (L≈0.008568)
  const whiteRatio = (1.0 + 0.05) / (bgLum + 0.05);
  const darkLum = 0.2126 * lin(15 / 255) + 0.7152 * lin(23 / 255) + 0.0722 * lin(42 / 255);
  const darkRatio = (Math.max(bgLum, darkLum) + 0.05) / (Math.min(bgLum, darkLum) + 0.05);
  return darkRatio > whiteRatio ? "#0f172a" : "#ffffff";
}

/**
 * Neutralizes spreadsheet formula injection when exporting CSV cells.
 */
export function sanitizeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? "");
  if (/^\s*[=+\-@|]/.test(str) || /^[\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

/**
 * Validates internal relative redirect paths (blocks protocol-relative //, backslashes, control chars, and /login loops).
 */
export function safeRedirectPath(raw: string | null | undefined, fallback = "/dashboard"): string {
  if (!raw) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\") || /[\x00-\x1f\x7f]/.test(raw)) {
    return fallback;
  }
  try {
    const parsed = new URL(raw, "https://local.invalid");
    if (parsed.origin !== "https://local.invalid") return fallback;
    if (parsed.pathname === "/login" || parsed.pathname.startsWith("/login/")) return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}
