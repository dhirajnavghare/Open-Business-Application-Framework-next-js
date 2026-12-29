/**
 * Zero-dependency, ReDoS-free RFC-4180 CSV parser & formula-safe exporter.
 * Replaces vulnerable npm `xlsx@0.18.5` for catalog CSV imports.
 * Uses `Object.create(null)` records to prevent prototype pollution completely.
 */
const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function parseCsvMatrix(csvText: string, maxRows = 205, maxFieldLength = 16384): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  const input = csvText.replace(/^\uFEFF/, ""); // Strip optional UTF-8 BOM

  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    const next = input[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        if (field.length >= maxFieldLength) {
          throw new Error("CSV field exceeds maximum allowed length.");
        }
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        if (field.length >= maxFieldLength) {
          throw new Error("CSV field exceeds maximum allowed length.");
        }
        field += ch;
      }
      continue;
    }

    if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\r" && next === "\n") {
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = "";
      i++;
      if (rows.length >= maxRows) return rows;
    } else if (ch === "\n" || ch === "\r") {
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = "";
      if (rows.length >= maxRows) return rows;
    } else {
      if (field.length >= maxFieldLength) {
        throw new Error("CSV field exceeds maximum allowed length.");
      }
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((c) => c.length > 0)) rows.push(row);
  }
  return rows;
}

export function parseCsvObjects(
  csvText: string,
  maxDataRows = 200,
): Array<Record<string, string>> {
  const matrix = parseCsvMatrix(csvText, maxDataRows + 1);
  if (matrix.length < 2) return [];
  const rawHeaders = matrix[0]!;
  const headers = rawHeaders.map((h) => h.trim().toLowerCase());
  const out: Array<Record<string, string>> = [];

  for (let r = 1; r < matrix.length && out.length < maxDataRows; r++) {
    const vals = matrix[r]!;
    const obj: Record<string, string> = Object.create(null) as Record<string, string>;
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c];
      if (!key || DANGEROUS_KEYS.has(key)) continue;
      obj[key] = vals[c] ?? "";
    }
    out.push(obj);
  }
  return out;
}

/**
 * Formula-injection-safe RFC 4180 CSV serializer & browser download helper.
 * Neutralizes cells starting with `=`, `+`, `-`, `@`, `\t`, or `\r` for Excel/Sheets safety.
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^\s*[=+\-@|]/.test(raw) || /^[\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildCsvContent(headers: string[], rows: unknown[][]): string {
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((row) => row.map(escapeCsvCell).join(",")),
  ];
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export function downloadCsv(filename: string, headers: string[], rows: unknown[][]): void {
  const csv = buildCsvContent(headers, rows);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const safeBase = filename.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^\.+/, "") || "export";
  const link = document.createElement("a");
  link.href = url;
  link.download = safeBase.endsWith(".csv") ? safeBase : `${safeBase}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
