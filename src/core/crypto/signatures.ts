import nodeCrypto from "node:crypto";
import { getActiveCryptoProvider } from "./provider";
import type {
  HybridSignatureV1,
  HybridSigningPrivateKey,
  HybridSigningPublicKey,
  PqcCryptoProvider,
  SlhDsaAnchorV1,
  SlhDsaPrivateKey,
  SlhDsaPublicKey,
} from "./types";

function toBytes(payload: Uint8Array | string): Uint8Array {
  return typeof payload === "string" ? new TextEncoder().encode(payload) : payload;
}

/**
 * Dual-signature hybrid signing (Ed25519 + ML-DSA-65).
 * Verification succeeds ONLY if BOTH classical and PQC signatures verify.
 */
export function signHybrid(
  payload: Uint8Array | string,
  priv: HybridSigningPrivateKey,
  kid: string,
  provider: PqcCryptoProvider = getActiveCryptoProvider(),
): HybridSignatureV1 {
  const bytes = toBytes(payload);
  const sigClassical = provider.ed25519Sign(priv.ed25519Seed, bytes);
  const sigPqc = provider.mlDsa65Sign(priv.mldsa65Seed, bytes);
  return {
    v: 1,
    alg: "hybrid-ed25519-mldsa65",
    kid,
    sigClassical: Buffer.from(sigClassical).toString("base64"),
    sigPqc: Buffer.from(sigPqc).toString("base64"),
  };
}

export function verifyHybrid(
  payload: Uint8Array | string,
  signature: HybridSignatureV1,
  pub: HybridSigningPublicKey,
  provider: PqcCryptoProvider = getActiveCryptoProvider(),
): boolean {
  if (
    !signature ||
    signature.v !== 1 ||
    signature.alg !== "hybrid-ed25519-mldsa65" ||
    typeof signature.sigClassical !== "string" ||
    typeof signature.sigPqc !== "string"
  ) {
    return false;
  }
  try {
    const bytes = toBytes(payload);
    const sigClassical = new Uint8Array(Buffer.from(signature.sigClassical, "base64"));
    const sigPqc = new Uint8Array(Buffer.from(signature.sigPqc, "base64"));
    const classicalOk = provider.ed25519Verify(pub.ed25519Pub, bytes, sigClassical);
    const pqcOk = provider.mlDsa65Verify(pub.mldsa65Pub, bytes, sigPqc);
    return classicalOk && pqcOk;
  } catch {
    return false;
  }
}

/**
 * Stateless hash-based root anchor (SLH-DSA-SHA2-128s, NIST FIPS 205).
 */
export function signSlhAnchor(
  payload: Uint8Array | string,
  priv: SlhDsaPrivateKey,
  kid: string,
  provider: PqcCryptoProvider = getActiveCryptoProvider(),
): SlhDsaAnchorV1 {
  const sig = provider.slhDsa128sSign(priv.secretKey, toBytes(payload));
  return {
    v: 1,
    alg: "slh-dsa-sha2-128s",
    kid,
    sigPqc: Buffer.from(sig).toString("base64"),
  };
}

export function verifySlhAnchor(
  payload: Uint8Array | string,
  anchor: SlhDsaAnchorV1,
  pub: SlhDsaPublicKey,
  provider: PqcCryptoProvider = getActiveCryptoProvider(),
): boolean {
  if (
    !anchor ||
    anchor.v !== 1 ||
    anchor.alg !== "slh-dsa-sha2-128s" ||
    typeof anchor.sigPqc !== "string"
  ) {
    return false;
  }
  try {
    const sig = new Uint8Array(Buffer.from(anchor.sigPqc, "base64"));
    return provider.slhDsa128sVerify(pub.publicKey, toBytes(payload), sig);
  } catch {
    return false;
  }
}

/**
 * Format outbound webhook header `X-OBAF-Sig-PQC`.
 * Combines timestamp-bound HMAC-SHA256 with tenant hybrid Ed25519 + ML-DSA-65 signature (base64url).
 */
export function formatWebhookSignatureHeader(
  rawBody: string,
  webhookSecret: string,
  priv: HybridSigningPrivateKey,
  kid: string,
  timestamp = Math.floor(Date.now() / 1000),
): string {
  const signedMessage = `${timestamp}.${rawBody}`;
  const hmac = nodeCrypto
    .createHmac("sha256", webhookSecret)
    .update(signedMessage)
    .digest("hex");
  const sigEnv = signHybrid(signedMessage, priv, kid);
  const pqcB64 = Buffer.from(JSON.stringify(sigEnv), "utf8").toString("base64url");
  return `t=${timestamp},v1=${hmac},pqc=${pqcB64}`;
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.byteLength !== bufB.byteLength) return false;
  return nodeCrypto.timingSafeEqual(bufA, bufB);
}
