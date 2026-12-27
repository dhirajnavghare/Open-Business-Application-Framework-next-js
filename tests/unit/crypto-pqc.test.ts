import { describe, expect, it } from "vitest";
import nodeCrypto from "node:crypto";
import {
  decryptWithDek,
  encryptWithDek,
  getCryptoProviderByName,
  getNativeProvider,
  getNobleProvider,
  hasNativePqc,
  runCryptoSelfTest,
  signHybrid,
  signSlhAnchor,
  unwrapKeyHybrid,
  verifyHybrid,
  verifySlhAnchor,
  wrapKeyHybrid,
} from "@/core/crypto";
import { canonicalJson } from "@/lib/canonical-json";
import { computeAuditEntryHash, GENESIS_HASH } from "@/core/audit/chain";

describe("Dual-Provider Quantum-Safe Crypto Engine (NIST FIPS 203/204/205)", () => {
  const samplePayload = new TextEncoder().encode("OBAF quantum-safe invoice payload ₹1,23,456.78 मराठी हिंदी");

  it("passes full boot self-test on noble-pqc-audited provider", async () => {
    const noble = getNobleProvider();
    const report = await runCryptoSelfTest(noble);
    expect(report.ok).toBe(true);
    expect(report.provider).toBe("noble-pqc-audited");
    expect(Object.values(report.checks).every((c) => c.ok)).toBe(true);
  });

  it("passes full boot self-test on openssl-3.5-native provider (when runtime supports it)", async () => {
    if (!hasNativePqc()) return;
    const native = getNativeProvider();
    const report = await runCryptoSelfTest(native);
    expect(report.ok).toBe(true);
    expect(report.provider).toBe("openssl-3.5-native");
    expect(Object.values(report.checks).every((c) => c.ok)).toBe(true);
  });

  it("achieves 100% cross-provider interoperability (openssl-3.5-native <-> noble-pqc-audited)", async () => {
    if (!hasNativePqc()) {
      console.warn("Native PQC unavailable in this runtime; skipping cross-provider matrix.");
      return;
    }
    const native = getCryptoProviderByName("openssl-3.5-native");
    const noble = getCryptoProviderByName("noble-pqc-audited");

    // 1. Seed-derived ML-KEM-768 keys MUST be byte-identical across providers
    const kemSeed = new Uint8Array(nodeCrypto.randomBytes(64));
    const nKem = native.mlKem768Keygen(kemSeed);
    const bKem = noble.mlKem768Keygen(kemSeed);
    expect(Buffer.from(nKem.publicKey).equals(bKem.publicKey)).toBe(true);

    // Native encap -> Noble decap
    const nEnc = native.mlKem768Encapsulate(bKem.publicKey);
    const bDec = noble.mlKem768Decapsulate(nKem.seed, nEnc.ciphertext);
    expect(Buffer.from(bDec).equals(nEnc.sharedSecret)).toBe(true);

    // Noble encap -> Native decap
    const bEnc = noble.mlKem768Encapsulate(nKem.publicKey);
    const nDec = native.mlKem768Decapsulate(bKem.seed, bEnc.ciphertext);
    expect(Buffer.from(nDec).equals(bEnc.sharedSecret)).toBe(true);

    // 2. Hybrid X25519 + ML-KEM-768 wrap/unwrap across providers
    const xPriv = new Uint8Array(nodeCrypto.randomBytes(32));
    const xKp = native.x25519Keygen(xPriv);
    const dek = new Uint8Array(nodeCrypto.randomBytes(32));
    const pub = { x25519Pub: xKp.publicKey, mlkem768Pub: nKem.publicKey };
    const priv = { x25519Priv: xKp.privateKey, mlkem768Seed: kemSeed };

    const wrappedByNative = wrapKeyHybrid(dek, pub, "master-v1", "tenant-dek:t1:v1", native);
    const unwrappedByNoble = unwrapKeyHybrid(wrappedByNative, priv, pub, "tenant-dek:t1:v1", noble);
    expect(Buffer.from(unwrappedByNoble).equals(dek)).toBe(true);

    const wrappedByNoble = wrapKeyHybrid(dek, pub, "master-v1", "tenant-dek:t1:v1", noble);
    const unwrappedByNative = unwrapKeyHybrid(wrappedByNoble, priv, pub, "tenant-dek:t1:v1", native);
    expect(Buffer.from(unwrappedByNative).equals(dek)).toBe(true);

    // Wrong AAD MUST fail unwrap
    expect(() =>
      unwrapKeyHybrid(wrappedByNative, priv, pub, "tenant-dek:t2:v1", noble),
    ).toThrow();

    // 3. Seed-derived ML-DSA-65 + Ed25519 hybrid signatures cross-verify
    const dsaSeed = new Uint8Array(nodeCrypto.randomBytes(32));
    const edSeed = new Uint8Array(nodeCrypto.randomBytes(32));
    const nDsa = native.mlDsa65Keygen(dsaSeed);
    const bDsa = noble.mlDsa65Keygen(dsaSeed);
    expect(Buffer.from(nDsa.publicKey).equals(bDsa.publicKey)).toBe(true);
    const edKp = native.ed25519Keygen(edSeed);

    const signPub = { ed25519Pub: edKp.publicKey, mldsa65Pub: nDsa.publicKey };
    const signPriv = { ed25519Seed: edKp.seed, mldsa65Seed: dsaSeed };

    const sigNative = signHybrid(samplePayload, signPriv, "k1", native);
    expect(verifyHybrid(samplePayload, sigNative, signPub, noble)).toBe(true);

    const sigNoble = signHybrid(samplePayload, signPriv, "k1", noble);
    expect(verifyHybrid(samplePayload, sigNoble, signPub, native)).toBe(true);

    // Mutating Ed25519 signature ONLY must cause hybrid verification to fail
    const badClassical = {
      ...sigNative,
      sigClassical: Buffer.from(
        Buffer.from(sigNative.sigClassical, "base64").map((b, i) => (i === 0 ? b ^ 1 : b)),
      ).toString("base64"),
    };
    expect(verifyHybrid(samplePayload, badClassical, signPub, noble)).toBe(false);

    // Mutating ML-DSA-65 signature ONLY must cause hybrid verification to fail
    const badPqc = {
      ...sigNative,
      sigPqc: Buffer.from(
        Buffer.from(sigNative.sigPqc, "base64").map((b, i) => (i === 5 ? b ^ 1 : b)),
      ).toString("base64"),
    };
    expect(verifyHybrid(samplePayload, badPqc, signPub, native)).toBe(false);

    // 4. SLH-DSA-SHA2-128s cross-provider sign/verify
    const slhSeed = new Uint8Array(nodeCrypto.randomBytes(48));
    const nSlh = native.slhDsa128sKeygen(slhSeed);
    const bSlh = noble.slhDsa128sKeygen(slhSeed);
    expect(Buffer.from(nSlh.publicKey).equals(bSlh.publicKey)).toBe(true);

    const anchorNative = signSlhAnchor(samplePayload, { secretKey: nSlh.secretKey }, "root-1", native);
    expect(verifySlhAnchor(samplePayload, anchorNative, { publicKey: bSlh.publicKey }, noble)).toBe(true);

    const anchorNoble = signSlhAnchor(samplePayload, { secretKey: bSlh.secretKey }, "root-1", noble);
    expect(verifySlhAnchor(samplePayload, anchorNoble, { publicKey: nSlh.publicKey }, native)).toBe(true);

    // 5. Argon2id cross-provider password verification
    const hashFromNative = await native.argon2idHash("StrongPass!2026");
    expect(await noble.argon2idVerify("StrongPass!2026", hashFromNative)).toBe(true);
    expect(await noble.argon2idVerify("WrongPass!2026", hashFromNative)).toBe(false);

    const hashFromNoble = await noble.argon2idHash("StrongPass!2026");
    expect(await native.argon2idVerify("StrongPass!2026", hashFromNoble)).toBe(true);
    expect(await native.argon2idVerify("WrongPass!2026", hashFromNoble)).toBe(false);
  });

  it("rejects AES-256-GCM AAD cross-tenant, cross-record, and cross-column ciphertext swaps", () => {
    const dek = new Uint8Array(nodeCrypto.randomBytes(32));
    const env = encryptWithDek(dek, "dek-v1", "27AAECA1234F1Z5", {
      tenantId: "tenant-A",
      tableName: "core_parties",
      recordId: "party-1",
      columnName: "gstin_encrypted",
    });

    // Exact context succeeds
    expect(
      decryptWithDek(dek, env, {
        tenantId: "tenant-A",
        tableName: "core_parties",
        recordId: "party-1",
        columnName: "gstin_encrypted",
      }),
    ).toBe("27AAECA1234F1Z5");

    // Cross-tenant swap fails
    expect(() =>
      decryptWithDek(dek, env, {
        tenantId: "tenant-B",
        tableName: "core_parties",
        recordId: "party-1",
        columnName: "gstin_encrypted",
      }),
    ).toThrow();

    // Cross-record swap fails
    expect(() =>
      decryptWithDek(dek, env, {
        tenantId: "tenant-A",
        tableName: "core_parties",
        recordId: "party-2",
        columnName: "gstin_encrypted",
      }),
    ).toThrow();

    // Cross-column swap fails
    expect(() =>
      decryptWithDek(dek, env, {
        tenantId: "tenant-A",
        tableName: "core_parties",
        recordId: "party-1",
        columnName: "pan_encrypted",
      }),
    ).toThrow();
  });

  it("produces deterministic canonical JSON and detects SHA3-256 audit chain tampering", () => {
    const a = canonicalJson({ b: 2, a: { y: 1, x: undefined, z: 3 } });
    const b = canonicalJson({ a: { z: 3, y: 1 }, b: 2 });
    expect(a).toBe(b);

    const h1 = computeAuditEntryHash({
      prevHash: GENESIS_HASH,
      tenantId: "t1",
      payload: { action: "invoice.finalized", total: "1000.00" },
      timestampIso: "2026-12-27T08:00:00.000Z",
    });
    const h2 = computeAuditEntryHash({
      prevHash: h1,
      tenantId: "t1",
      payload: { action: "payment.recorded", total: "1000.00" },
      timestampIso: "2026-12-27T08:01:00.000Z",
    });
    const h1Tampered = computeAuditEntryHash({
      prevHash: GENESIS_HASH,
      tenantId: "t1",
      payload: { action: "invoice.finalized", total: "900.00" },
      timestampIso: "2026-12-27T08:00:00.000Z",
    });
    expect(h1).not.toBe(h1Tampered);
    expect(h2).not.toBe(h1);
  });

  it("enforces fail-closed CRYPTO_REQUIRE_NATIVE conflict guard", async () => {
    const prevReq = process.env.CRYPTO_REQUIRE_NATIVE;
    const prevProv = process.env.CRYPTO_PROVIDER;
    try {
      process.env.CRYPTO_REQUIRE_NATIVE = "true";
      process.env.CRYPTO_PROVIDER = "noble";
      expect(() => getCryptoProviderByName("noble-pqc-audited")).not.toThrow();
      const { getActiveCryptoProvider } = await import("@/core/crypto/provider");
      expect(() => getActiveCryptoProvider()).toThrow();
    } finally {
      process.env.CRYPTO_REQUIRE_NATIVE = prevReq;
      process.env.CRYPTO_PROVIDER = prevProv;
    }
  });
});
