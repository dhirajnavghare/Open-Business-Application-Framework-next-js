import Link from "next/link";
export const instant = false;
import { eq } from "drizzle-orm";
import { CheckCircle2, XCircle, ShieldCheck, ArrowLeft } from "lucide-react";
import { db } from "@/db";
import { coreDocumentSignatures } from "@/db/schema";
import { verifyPlatformSignedPayload } from "@/core/crypto";
import type { HybridSignatureV1, SlhDsaAnchorV1 } from "@/core/crypto/types";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatINR } from "@/lib/decimal";
import { formatDateTime } from "@/lib/utils";

/**
 * Public quantum-safe document verification page (`/verify/[docId]`).
 * Cryptographically verifies Hybrid Ed25519 + ML-DSA-65 (and optional SLH-DSA anchor)
 * without leaking sensitive tenant/party PII.
 */
export default async function VerifyDocumentPage({
  params,
}: {
  params: Promise<{ docId: string }>;
}) {
  const { docId } = await params;

  const [doc] = await db
    .select()
    .from(coreDocumentSignatures)
    .where(eq(coreDocumentSignatures.docId, docId))
    .limit(1);

  if (!doc) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 text-white">
        <Card className="w-full max-w-lg border-red-200">
          <CardHeader className="items-center text-center">
            <XCircle className="h-12 w-12 text-red-600" />
            <CardTitle>Document Not Found</CardTitle>
            <CardDescription>
              No signed OBAF verification record exists for ID{" "}
              <code className="font-mono text-slate-900">{docId}</code>.
            </CardDescription>
          </CardHeader>
          <CardContent className="text-center">
            <Link href="/" className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:underline">
              <ArrowLeft className="h-3.5 w-3.5" /> Return to OBAF
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const canonicalPayload = {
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

  const verification = verifyPlatformSignedPayload(
    canonicalPayload,
    doc.signatureHybridJson as unknown as HybridSignatureV1,
    (doc.anchorSlhJson as unknown as SlhDsaAnchorV1) ?? null,
  );

  const isRevoked = Boolean(doc.revokedAt);
  const valid = !isRevoked && verification.hybridValid && verification.slhValid !== false;

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-12">
      <Card className="w-full max-w-2xl shadow-2xl">
        <CardHeader className="border-b border-slate-100">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              {valid ? (
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                  <CheckCircle2 className="h-7 w-7" />
                </div>
              ) : (
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-100 text-red-700">
                  <XCircle className="h-7 w-7" />
                </div>
              )}
              <div>
                <CardTitle className="text-lg">
                  {valid
                    ? "Quantum-Safe Signature Verified"
                    : isRevoked
                      ? "Document Revoked"
                      : "Signature Verification FAILED"}
                </CardTitle>
                <CardDescription>
                  OBAF Cryptographic Authenticity Receipt • Doc ID:{" "}
                  <code className="font-mono text-slate-900">{doc.docId}</code>
                </CardDescription>
              </div>
            </div>
            <Badge variant={valid ? "success" : "danger"}>
              {valid ? "AUTHENTIC" : isRevoked ? "REVOKED" : "INVALID"}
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

          <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-4 text-xs space-y-2">
            <div className="flex items-center gap-1.5 font-semibold text-teal-900">
              <ShieldCheck className="h-4 w-4 text-teal-700" />
              Post-Quantum Cryptographic Proof
            </div>
            <div className="grid gap-1.5 text-teal-900/90 sm:grid-cols-2">
              <div>
                <span className="font-medium">Algorithm:</span>{" "}
                <code className="font-mono">hybrid-ed25519-mldsa65</code>
              </div>
              <div>
                <span className="font-medium">Signing Key:</span>{" "}
                <code className="font-mono">{doc.keyId}</code>
              </div>
              <div>
                <span className="font-medium">Hybrid Check:</span>{" "}
                {verification.hybridValid ? "BOTH Ed25519 & ML-DSA-65 PASS" : "FAILED"}
              </div>
              <div>
                <span className="font-medium">SLH-DSA Anchor:</span>{" "}
                {verification.slhValid === null
                  ? "Optional (not attached)"
                  : verification.slhValid
                    ? "PASS (FIPS 205)"
                    : "FAILED"}
              </div>
            </div>
            <div className="pt-1 font-mono text-[10px] break-all text-teal-800">
              SHA3-256 Digest: {doc.canonicalPayloadHash}
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
