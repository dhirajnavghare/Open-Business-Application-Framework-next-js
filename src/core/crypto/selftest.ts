import { getActiveCryptoProvider } from "./provider";
import type { PqcCryptoProvider, SelfTestReport } from "./types";

let cachedReport: SelfTestReport | null = null;

/**
 * Boot-time cryptographic self-test (fails closed on any primitive mismatch).
 * Verifies round-trip ML-KEM-768, ML-DSA-65, SLH-DSA-SHA2-128s, AES-256-GCM, SHA3-256, and Argon2id.
 */
export async function runCryptoSelfTest(
  provider: PqcCryptoProvider = getActiveCryptoProvider(),
): Promise<SelfTestReport> {
  const start = Date.now();
  const checks: SelfTestReport["checks"] = {};
  const message = new TextEncoder().encode("OBAF-CRYPTO-SELFTEST-FIPS-203-204-205");

  // 1. SHA3-256 known-answer check (empty string NIST vector)
  const emptySha3 = provider.sha3_256Hex("");
  checks.sha3_256 = {
    ok:
      emptySha3 ===
      "a7ffc6f8bf1ed76651c14756a061d662f580ff4de43b49fa82d80a4b80f8434a",
  };

  // 2. AES-256-GCM round-trip + tamper rejection
  const key = new Uint8Array(32).fill(0x5a);
  const aad = new TextEncoder().encode("t1:tbl:r1:col");
  const enc = provider.aes256GcmEncrypt(key, message, aad);
  const dec = provider.aes256GcmDecrypt(key, enc.iv, enc.tag, enc.ct, aad);
  let aadTamperRejected = false;
  try {
    provider.aes256GcmDecrypt(key, enc.iv, enc.tag, enc.ct, new TextEncoder().encode("t2:tbl:r1:col"));
  } catch {
    aadTamperRejected = true;
  }
  checks.aes_256_gcm = {
    ok: Buffer.from(dec).equals(message) && aadTamperRejected,
  };

  // 3. ML-KEM-768 encapsulate/decapsulate
  const kemKp = provider.mlKem768Keygen();
  const kemEnc = provider.mlKem768Encapsulate(kemKp.publicKey);
  const kemSs = provider.mlKem768Decapsulate(kemKp.seed, kemEnc.ciphertext);
  checks.ml_kem_768 = {
    ok: Buffer.from(kemSs).equals(kemEnc.sharedSecret),
    detail: `pub=${kemKp.publicKey.byteLength}B ct=${kemEnc.ciphertext.byteLength}B`,
  };

  // 4. ML-DSA-65 sign/verify + negative tamper check
  const dsaKp = provider.mlDsa65Keygen();
  const dsaSig = provider.mlDsa65Sign(dsaKp.seed, message);
  const dsaOk = provider.mlDsa65Verify(dsaKp.publicKey, message, dsaSig);
  const tamperedMsg = new Uint8Array(message);
  tamperedMsg[0] = (tamperedMsg[0] ?? 0) ^ 0xff;
  const dsaBad = provider.mlDsa65Verify(dsaKp.publicKey, tamperedMsg, dsaSig);
  checks.ml_dsa_65 = {
    ok: dsaOk && !dsaBad,
    detail: `pub=${dsaKp.publicKey.byteLength}B sig=${dsaSig.byteLength}B`,
  };

  // 5. SLH-DSA-SHA2-128s sign/verify (FIPS 205 hash-based backup anchor)
  const slhKp = provider.slhDsa128sKeygen();
  const slhSig = provider.slhDsa128sSign(slhKp.secretKey, message);
  const slhOk = provider.slhDsa128sVerify(slhKp.publicKey, message, slhSig);
  const slhBad = provider.slhDsa128sVerify(slhKp.publicKey, tamperedMsg, slhSig);
  checks.slh_dsa_sha2_128s = {
    ok: slhOk && !slhBad,
    detail: `pub=${slhKp.publicKey.byteLength}B sig=${slhSig.byteLength}B`,
  };

  // 6. Argon2id hash/verify
  const pwHash = await provider.argon2idHash("OBAF-SelfTest-Pw#2026");
  const pwOk = await provider.argon2idVerify("OBAF-SelfTest-Pw#2026", pwHash);
  const pwBad = await provider.argon2idVerify("Wrong-Password", pwHash);
  checks.argon2id = {
    ok: pwOk && !pwBad,
  };

  const allOk = Object.values(checks).every((c) => c.ok);
  const report: SelfTestReport = {
    ok: allOk,
    provider: provider.name,
    checkedAt: new Date().toISOString(),
    durationMs: Date.now() - start,
    checks,
  };

  if (!allOk) {
    throw new Error(`OBAF Crypto Self-Test FAILED (fail-closed): ${JSON.stringify(report)}`);
  }
  return report;
}

export async function ensureBootSelfTest(): Promise<SelfTestReport> {
  if (!cachedReport) {
    cachedReport = await runCryptoSelfTest();
  }
  return cachedReport;
}

export function getCachedSelfTestReport(): SelfTestReport | null {
  return cachedReport;
}
