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
    test: (b) => b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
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
    const sample = buffer.subarray(0, Math.min(512, buffer.length));
    const hasNull = sample.includes(0x00);
    if (!hasNull) return { ok: true, mime: "text/csv", ext: "csv" };
  }
  return { ok: false, reason: "File magic bytes do not match an allowed upload type." };
}

export function generateStorageKey(tenantId: string, ext: string): string {
  const safeTenant = tenantId.replace(/[^a-zA-Z0-9-]/g, "");
  const safeExt = ext.replace(/[^a-z0-9]/gi, "").toLowerCase() || "bin";
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return path.posix.join(safeTenant, datePart, `${nodeCrypto.randomUUID()}.${safeExt}`);
}

export function signDownloadToken(attachmentId: string, tenantId: string, ttlSeconds = 300): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${attachmentId}.${tenantId}.${exp}`;
  const sig = nodeCrypto
    .createHmac("sha256", getBetterAuthSecret())
    .update(payload)
    .digest("base64url");
  return `${exp}.${sig}`;
}

export function verifyDownloadToken(attachmentId: string, tenantId: string, token: string): boolean {
  const [expStr, sig] = token.split(".");
  if (!expStr || !sig) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const expected = nodeCrypto
    .createHmac("sha256", getBetterAuthSecret())
    .update(`${attachmentId}.${tenantId}.${exp}`)
    .digest("base64url");
  return timingSafeEqualStr(sig, expected);
}
