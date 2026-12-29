import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { io } from "next/cache";
import { eq } from "drizzle-orm";
import { CheckCircle2, XCircle, ShieldCheck, ArrowLeft } from "lucide-react";
import { db } from "@/db";
import { coreDocumentSignatures } from "@/db/schema";
import { sha3Hex, verifyPlatformSignedPayload } from "@/core/crypto";
import type { HybridSignatureV1, SlhDsaAnchorV1 } from "@/core/crypto/types";
import { checkRateLimit } from "@/core/security/rate-limiter";
import { getTrustedClientIp } from "@/core/security/client-ip";
import { canonicalJson } from "@/lib/canonical-json";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatINR } from "@/lib/decimal";
import { formatDateTime } from "@/lib/utils";

export const instant = false;

export const metadata: Metadata = {
  title: "Verify Quantum-Safe Document",
  robots: { index: false, follow: false },
};

/**
 * Public quantum-safe document verification page (`/verify/[docId]`).
 * - Rate-limited per IP
 * - Recomputes and verifies SHA3-256 canonicalPayloadHash AND Hybrid Ed25519 + ML-DSA-65 + SLH-DSA anchor
 */
export default async function VerifyDocumentPage({
  params,
}: {
  params: Promise<{ docId: string }>;
}) {
  const { docId } = await params;

  const hdrs = await headers();
  await io();
  const ip = getTrustedClientIp(hdrs) ?? "anon";
  const rl = await checkRateLimit({
    bucketKey: `verify:${ip}`,
    limit: ip === "anon" ? 240 : 60,
    windowMs: 60_000,
  });

  if (!rl.allowed) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4">
        <Card className="w-full max-w-md text-center shadow-lg">
          <CardHeader>
            <CardTitle as="h1">Please wait a moment</CardTitle>
            <CardDescription>
              You have checked many documents quickly. Wait one minute and refresh this page.
            </CardDescription>
          </CardHeader>
        </Card>
      </main>
    );
  }

  const validFormat = /^(DOC|LR)-[A-Z0-9]{8,24}$/.test(docId);
  const [doc] = validFormat
    ? await db
        .select()
        .from(coreDocumentSignatures)
        .where(eq(coreDocumentSignatures.docId, docId))
        .limit(1)
    : [];

  if (!doc) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-12">
        <Card className="w-full max-w-lg border-red-200 shadow-lg">
          <CardHeader className="items-center text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-red-100 text-red-700">
              <XCircle className="h-8 w-8" aria-hidden="true" />
            </div>
            <CardTitle as="h1" className="mt-2 text-xl">Document Not Found</CardTitle>
            <CardDescription>
              We could not find a genuine signed record for code{" "}
              <code className="break-all font-mono font-semibold text-slate-900">{docId.slice(0, 64)}</code>.
              Please double-check the QR code or contact the business that issued your bill.
            </CardDescription>
          </CardHeader>
          <CardContent className="text-center">
            <Link href="/" className="inline-flex items-center gap-1.5 text-sm font-medium text-teal-700 hover:underline">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Go to OBAF home
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  // Match signed payload schema (supports docs signed with `issuedAt` AND legacy pre-audit rows)
  const payloadWithIssuedAt = {
    currency: doc.currency,
    docId: doc.docId,
    docType: doc.docType,
    issuedAt: new Date(doc.issuedAt).toISOString(),
    issuerName: doc.issuerName,
    recipientName: doc.recipientName,
    refId: doc.refId,
    refNumber: doc.refNumber,
    tenantId: doc.tenantId,
    totalAmount: doc.totalAmount,
  };
  const payloadLegacy = {
    currency: doc.currency,
    docId: doc.docId,
    docType: doc.docType,
    issuerName: doc.issuerName,
    recipientName: doc.recipientName,
    refId: doc.refId,
    refNumber: doc.refNumber,
    tenantId: doc.tenantId,
    totalAmount: doc.totalAmount,
  };

  const hashWithIssuedAt = sha3Hex(canonicalJson(payloadWithIssuedAt));
  const hashLegacy = sha3Hex(canonicalJson(payloadLegacy));
  const activePayload =
    doc.canonicalPayloadHash === hashWithIssuedAt
      ? payloadWithIssuedAt
      : doc.canonicalPayloadHash === hashLegacy
        ? payloadLegacy
        : null;

  const verification = activePayload
    ? verifyPlatformSignedPayload(
        activePayload,
        doc.signatureHybridJson as unknown as HybridSignatureV1,
        (doc.anchorSlhJson as unknown as SlhDsaAnchorV1) ?? null,
      )
    : { hybridValid: false, slhValid: false };

  const digestMatch = activePayload !== null;
  const isRevoked = Boolean(doc.revokedAt);
  const valid =
    !isRevoked &&
    digestMatch &&
    verification.hybridValid &&
    verification.slhValid === true;

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-12">
      <Card className="w-full max-w-2xl shadow-xl">
        <CardHeader className="border-b border-slate-100">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-center gap-3">
              {valid ? (
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                  <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
                </div>
              ) : (
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-700">
                  <XCircle className="h-8 w-8" aria-hidden="true" />
                </div>
              )}
              <div>
                <CardTitle as="h1" className="text-xl">
                  {valid
                    ? "Genuine — Quantum-Safe Signature Verified"
                    : isRevoked
                      ? "This document has been cancelled"
                      : "Warning — Signature Verification FAILED"}
                </CardTitle>
                <CardDescription className="mt-1">
                  {valid
                    ? "This bill or LR matches the original signed record and has not been altered."
                    : isRevoked
                      ? "The business cancelled this document. Ask them for an updated copy."
                      : "Do not rely on this copy. Please contact the issuing business directly."}
                </CardDescription>
              </div>
            </div>
            <Badge variant={valid ? "success" : "danger"} className="self-start">
              {valid ? "GENUINE" : isRevoked ? "CANCELLED" : "INVALID"}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-5 pt-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-medium uppercase text-slate-500">Document Type</div>
              <div className="mt-0.5 text-sm font-semibold">{doc.docType}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-medium uppercase text-slate-500">Reference Number</div>
              <div className="mt-0.5 font-mono text-sm font-semibold">{doc.refNumber}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-medium uppercase text-slate-500">Issued By</div>
              <div className="mt-0.5 text-sm font-semibold">{doc.issuerName}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-medium uppercase text-slate-500">Issued To</div>
              <div className="mt-0.5 text-sm font-semibold">{doc.recipientName}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-medium uppercase text-slate-500">Document Total</div>
              <div className="mt-0.5 text-sm font-bold text-slate-900">{formatINR(doc.totalAmount)}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] font-medium uppercase text-slate-500">Issued At</div>
              <div className="mt-0.5 text-sm font-semibold">{formatDateTime(doc.issuedAt)}</div>
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-teal-200 bg-teal-50/70 p-4 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-teal-900">
              <ShieldCheck className="h-4 w-4 text-teal-700" aria-hidden="true" />
              Post-Quantum Cryptographic Proof
            </div>
            <div className="grid gap-1.5 text-teal-900/90 sm:grid-cols-2">
              <div>
                <span className="font-medium">Algorithm:</span>{" "}
                <code className="font-mono">hybrid-ed25519-mldsa65</code>
              </div>
              <div>
                <span className="font-medium">Digest Match:</span>{" "}
                {digestMatch ? "SHA3-256 MATCH" : "MISMATCH"}
              </div>
              <div>
                <span className="font-medium">Hybrid Check:</span>{" "}
                {verification.hybridValid ? "BOTH Ed25519 & ML-DSA-65 PASS" : "FAILED"}
              </div>
              <div>
                <span className="font-medium">SLH-DSA Anchor:</span>{" "}
                {verification.slhValid === true ? "PASS (FIPS 205)" : "MISSING / INVALID"}
              </div>
            </div>
            <div className="break-all pt-1 font-mono text-[10px] text-teal-800">
              SHA3-256 Digest: {doc.canonicalPayloadHash}
            </div>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
