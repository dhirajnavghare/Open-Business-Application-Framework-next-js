/**
 * Fixed ASN.1 DER framing constants for NIST FIPS 203/204/205 & RFC 8410 keys.
 * Strictly converts between OpenSSL/Node KeyObject DER and canonical raw bytes
 * so `openssl-3.5-native` and `noble-pqc-audited` share byte-identical key material.
 */

const X25519_SPKI_PREFIX = Buffer.from("302a300506032b656e032100", "hex");
const X25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b656e04220420", "hex");

const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
const ED25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

// ML-KEM-768 (OID 2.16.840.1.101.3.4.4.2) — RFC 9935 / FIPS 203 seed format
const MLKEM768_SPKI_PREFIX = Buffer.from(
  "308204b2300b0609608648016503040402038204a100",
  "hex",
);
const MLKEM768_PKCS8_SEED_PREFIX = Buffer.from(
  "3054020100300b060960864801650304040204428040",
  "hex",
);

// ML-DSA-65 (OID 2.16.840.1.101.3.4.3.18) — FIPS 204 seed format
const MLDSA65_SPKI_PREFIX = Buffer.from(
  "308207b2300b0609608648016503040312038207a100",
  "hex",
);
const MLDSA65_PKCS8_SEED_PREFIX = Buffer.from(
  "3034020100300b060960864801650304031204228020",
  "hex",
);

// SLH-DSA-SHA2-128s (OID 2.16.840.1.101.3.4.3.20) — FIPS 205
const SLHDSA128S_SPKI_PREFIX = Buffer.from(
  "3030300b0609608648016503040314032100",
  "hex",
);
const SLHDSA128S_PKCS8_PREFIX = Buffer.from(
  "3052020100300b06096086480165030403140440",
  "hex",
);

function wrapPrefix(prefix: Buffer, raw: Uint8Array, expectedLen: number, label: string): Buffer {
  if (raw.byteLength !== expectedLen) {
    throw new Error(`${label} invalid byte length: expected ${expectedLen}, got ${raw.byteLength}`);
  }
  return Buffer.concat([prefix, raw]);
}

function unwrapPrefix(prefix: Buffer, der: Uint8Array, expectedLen: number, label: string): Uint8Array {
  const buf = Buffer.from(der);
  if (buf.byteLength !== prefix.byteLength + expectedLen) {
    throw new Error(
      `${label} unexpected DER length: expected ${prefix.byteLength + expectedLen}, got ${buf.byteLength}`,
    );
  }
  if (!buf.subarray(0, prefix.byteLength).equals(prefix)) {
    throw new Error(`${label} unexpected DER header`);
  }
  return new Uint8Array(buf.subarray(prefix.byteLength));
}

export const x25519RawToSpki = (raw: Uint8Array) => wrapPrefix(X25519_SPKI_PREFIX, raw, 32, "X25519 SPKI");
export const x25519SpkiToRaw = (der: Uint8Array) => unwrapPrefix(X25519_SPKI_PREFIX, der, 32, "X25519 SPKI");
export const x25519RawToPkcs8 = (raw: Uint8Array) => wrapPrefix(X25519_PKCS8_PREFIX, raw, 32, "X25519 PKCS8");
export const x25519Pkcs8ToRaw = (der: Uint8Array) => unwrapPrefix(X25519_PKCS8_PREFIX, der, 32, "X25519 PKCS8");

export const ed25519RawToSpki = (raw: Uint8Array) => wrapPrefix(ED25519_SPKI_PREFIX, raw, 32, "Ed25519 SPKI");
export const ed25519SpkiToRaw = (der: Uint8Array) => unwrapPrefix(ED25519_SPKI_PREFIX, der, 32, "Ed25519 SPKI");
export const ed25519RawToPkcs8 = (raw: Uint8Array) => wrapPrefix(ED25519_PKCS8_PREFIX, raw, 32, "Ed25519 PKCS8");
export const ed25519Pkcs8ToRaw = (der: Uint8Array) => unwrapPrefix(ED25519_PKCS8_PREFIX, der, 32, "Ed25519 PKCS8");

export const mlkem768RawToSpki = (raw: Uint8Array) => wrapPrefix(MLKEM768_SPKI_PREFIX, raw, 1184, "ML-KEM-768 SPKI");
export const mlkem768SpkiToRaw = (der: Uint8Array) => unwrapPrefix(MLKEM768_SPKI_PREFIX, der, 1184, "ML-KEM-768 SPKI");
export const mlkem768SeedToPkcs8 = (seed: Uint8Array) => wrapPrefix(MLKEM768_PKCS8_SEED_PREFIX, seed, 64, "ML-KEM-768 PKCS8");
export const mlkem768Pkcs8ToSeed = (der: Uint8Array) => unwrapPrefix(MLKEM768_PKCS8_SEED_PREFIX, der, 64, "ML-KEM-768 PKCS8");

export const mldsa65RawToSpki = (raw: Uint8Array) => wrapPrefix(MLDSA65_SPKI_PREFIX, raw, 1952, "ML-DSA-65 SPKI");
export const mldsa65SpkiToRaw = (der: Uint8Array) => unwrapPrefix(MLDSA65_SPKI_PREFIX, der, 1952, "ML-DSA-65 SPKI");
export const mldsa65SeedToPkcs8 = (seed: Uint8Array) => wrapPrefix(MLDSA65_PKCS8_SEED_PREFIX, seed, 32, "ML-DSA-65 PKCS8");
export const mldsa65Pkcs8ToSeed = (der: Uint8Array) => unwrapPrefix(MLDSA65_PKCS8_SEED_PREFIX, der, 32, "ML-DSA-65 PKCS8");

export const slhdsa128sRawToSpki = (raw: Uint8Array) => wrapPrefix(SLHDSA128S_SPKI_PREFIX, raw, 32, "SLH-DSA-128s SPKI");
export const slhdsa128sSpkiToRaw = (der: Uint8Array) => unwrapPrefix(SLHDSA128S_SPKI_PREFIX, der, 32, "SLH-DSA-128s SPKI");
export const slhdsa128sSecretToPkcs8 = (sk: Uint8Array) => wrapPrefix(SLHDSA128S_PKCS8_PREFIX, sk, 64, "SLH-DSA-128s PKCS8");
export const slhdsa128sPkcs8ToSecret = (der: Uint8Array) => unwrapPrefix(SLHDSA128S_PKCS8_PREFIX, der, 64, "SLH-DSA-128s PKCS8");
