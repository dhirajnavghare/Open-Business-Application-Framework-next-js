import nodeCrypto from "node:crypto";
import path from "node:path";
import { getBetterAuthSecret } from "@/lib/env";
import { timingSafeEqualStr } from "@/core/crypto/signatures";

export const ALLOWED_UPLOAD_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/pdf",
  "text/csv",
] as const;

export type AllowedMimeType = (typeof ALLOWED_UPLOAD_MIME_TYPES)[number];

const MAGIC_SIGNATURES: Array<{ mime: AllowedMimeType; test: (b: Buffer) => boolean }> = [
  {
    mime: "image/png",
    test: (b) =>
      b.length >= 8 &&
      b[0] === 0x89 &&
      b[1] === 0x50 &&
      b[2] === 0x4e &&
      b[3] === 0x47 &&
      b[4] === 0x0d &&
      b[5] === 0x0a &&
      b[6] === 0x1a &&
      b[7] === 0x0a,
  },
  {
    mime: "image/jpeg",
    test: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  {
    mime: "image/webp",
    test: (b) =>
      b.length >= 12 &&
      b.subarray(0, 4).toString("ascii") === "RIFF" &&
      b.subarray(8, 12).toString("ascii") === "WEBP",
  },
  {
    mime: "application/pdf",
    test: (b) => b.length >= 5 && b.subarray(0, 5).toString("ascii") === "%PDF-",
  },
];

function deriveDownloadSigningKey(): Buffer {
  return Buffer.from(
    nodeCrypto.hkdfSync(
      "sha256",
      Buffer.from(getBetterAuthSecret(), "utf8"),
      Buffer.from("obaf-download-token-salt-v1", "utf8"),
      Buffer.from("obaf-signed-download-v1", "utf8"),
      32,
    ),
  );
}

export function detectAndValidateMime(
  buffer: Buffer,
  declaredMime: string,
): { ok: true; mime: AllowedMimeType; ext: string } | { ok: false; reason: string } {
  if (buffer.byteLength === 0 || buffer.byteLength > 8 * 1024 * 1024) {
    return { ok: false, reason: "File size must be between 1 byte and 8 MB." };
  }
  for (const sig of MAGIC_SIGNATURES) {
    if (sig.test(buffer)) {
      const ext =
        sig.mime === "image/png"
          ? "png"
          : sig.mime === "image/jpeg"
            ? "jpg"
            : sig.mime === "image/webp"
              ? "webp"
              : "pdf";
      return { ok: true, mime: sig.mime, ext };
    }
  }
  if (declaredMime === "text/csv") {
    // Reject binary null bytes, UTF-16 BOMs, and HTML/SVG/XML polyglot payloads across the full file
    if (buffer.includes(0x00)) {
      return { ok: false, reason: "CSV file contains binary bytes." };
    }
    if (
      buffer.length >= 2 &&
      ((buffer[0] === 0xff && buffer[1] === 0xfe) || (buffer[0] === 0xfe && buffer[1] === 0xff))
    ) {
      return { ok: false, reason: "UTF-16 encoded CSV files are not supported; upload UTF-8." };
    }
    const textFull = buffer.toString("utf8");
    if (
      /(?:<!doctype\s+html|<\?xml\b|<html\b|<body\b|<svg\b|<script\b|<iframe\b|<object\b|<embed\b|<meta\b|<form\b|<img\b)/i.test(
        textFull,
      )
    ) {
      return { ok: false, reason: "HTML/SVG/XML content rejected for CSV upload." };
    }
    return { ok: true, mime: "text/csv", ext: "csv" };
  }
  return { ok: false, reason: "File magic bytes do not match an allowed upload type." };
}

export function generateStorageKey(tenantId: string, ext: string): string {
  const safeTenant = tenantId.replace(/[^a-zA-Z0-9-]/g, "");
  if (!safeTenant) {
    throw new Error("Invalid tenantId for storage key generation.");
  }
  const safeExt = ext.replace(/[^a-z0-9]/gi, "").toLowerCase() || "bin";
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return path.posix.join(safeTenant, datePart, `${nodeCrypto.randomUUID()}.${safeExt}`);
}

export function signDownloadToken(
  attachmentId: string,
  tenantId: string,
  ttlSeconds = 300,
  userId = "any",
): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = JSON.stringify([attachmentId, tenantId, userId, exp]);
  const sig = nodeCrypto
    .createHmac("sha256", deriveDownloadSigningKey())
    .update(payload)
    .digest("base64url");
  return `${exp}.${sig}`;
}

export function verifyDownloadToken(
  attachmentId: string,
  tenantId: string,
  token: string,
  userId = "any",
): boolean {
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [expStr, sig] = parts;
  if (!expStr || !sig || !/^\d+$/.test(expStr)) return false;
  const exp = Number(expStr);
  if (!Number.isSafeInteger(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const payload = JSON.stringify([attachmentId, tenantId, userId, exp]);
  const expected = nodeCrypto
    .createHmac("sha256", deriveDownloadSigningKey())
    .update(payload)
    .digest("base64url");
  return timingSafeEqualStr(sig, expected);
}
