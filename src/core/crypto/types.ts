export type CryptoProviderName = "openssl-3.5-native" | "noble-pqc-audited";

export type FieldAadContext = {
  tenantId: string;
  tableName: string;
  recordId: string;
  columnName: string;
};

export type EncryptedFieldEnvelopeV1 = {
  v: 1;
  alg: "aes-256-gcm";
  wrapAlg: "hybrid-x25519-mlkem768-hkdf-sha512";
  kid: string;
  iv: string; // base64 (12 bytes)
  tag: string; // base64 (16 bytes)
  ct: string; // base64
};

export type WrappedKeyEnvelopeV1 = {
  v: 1;
  alg: "aes-256-gcm";
  wrapAlg: "hybrid-x25519-mlkem768-hkdf-sha512";
  kid: string; // master key id
  ephemX25519Pub: string; // base64 (32 bytes raw)
  mlkemCt: string; // base64 (1088 bytes)
  iv: string; // base64 (12 bytes)
  tag: string; // base64 (16 bytes)
  ct: string; // base64 (wrapped 32-byte DEK)
};

export type HybridSignatureV1 = {
  v: 1;
  alg: "hybrid-ed25519-mldsa65";
  kid: string;
  sigClassical: string; // base64 (64 bytes Ed25519)
  sigPqc: string; // base64 (3309 bytes ML-DSA-65)
};

export type SlhDsaAnchorV1 = {
  v: 1;
  alg: "slh-dsa-sha2-128s";
  kid: string;
  sigPqc: string; // base64 (7856 bytes SLH-DSA-SHA2-128s)
};

export type HybridKemPublicKey = {
  x25519Pub: Uint8Array; // 32 bytes raw
  mlkem768Pub: Uint8Array; // 1184 bytes raw
};

export type HybridKemPrivateKey = {
  x25519Priv: Uint8Array; // 32 bytes raw PKCS8 seed scalar
  mlkem768Seed: Uint8Array; // 64 bytes raw FIPS-203 seed (d || z)
};

export type HybridSigningPublicKey = {
  ed25519Pub: Uint8Array; // 32 bytes raw
  mldsa65Pub: Uint8Array; // 1952 bytes raw
};

export type HybridSigningPrivateKey = {
  ed25519Seed: Uint8Array; // 32 bytes raw
  mldsa65Seed: Uint8Array; // 32 bytes raw FIPS-204 seed (xi)
};

export type SlhDsaPublicKey = {
  publicKey: Uint8Array; // 32 bytes raw
};

export type SlhDsaPrivateKey = {
  secretKey: Uint8Array; // 64 bytes raw FIPS-205 sk
};

export interface PqcCryptoProvider {
  readonly name: CryptoProviderName;
  readonly nodeVersion: string;
  readonly opensslVersion: string;
  readonly isNativePqc: boolean;

  sha3_256(data: Uint8Array): Uint8Array;
  sha3_256Hex(data: Uint8Array | string): string;
  hkdfSha512(ikm: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number): Uint8Array;
  aes256GcmEncrypt(
    key: Uint8Array,
    plaintext: Uint8Array,
    aad?: Uint8Array,
  ): { iv: Uint8Array; tag: Uint8Array; ct: Uint8Array };
  aes256GcmDecrypt(
    key: Uint8Array,
    iv: Uint8Array,
    tag: Uint8Array,
    ct: Uint8Array,
    aad?: Uint8Array,
  ): Uint8Array;

  x25519Keygen(seed?: Uint8Array): { publicKey: Uint8Array; privateKey: Uint8Array };
  x25519Derive(privateKey: Uint8Array, peerPublicKey: Uint8Array): Uint8Array;

  ed25519Keygen(seed?: Uint8Array): { publicKey: Uint8Array; seed: Uint8Array };
  ed25519Sign(seed: Uint8Array, message: Uint8Array): Uint8Array;
  ed25519Verify(publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array): boolean;

  mlKem768Keygen(seed?: Uint8Array): { publicKey: Uint8Array; seed: Uint8Array };
  mlKem768Encapsulate(publicKey: Uint8Array): { ciphertext: Uint8Array; sharedSecret: Uint8Array };
  mlKem768Decapsulate(seed: Uint8Array, ciphertext: Uint8Array): Uint8Array;

  mlDsa65Keygen(seed?: Uint8Array): { publicKey: Uint8Array; seed: Uint8Array };
  mlDsa65Sign(seed: Uint8Array, message: Uint8Array): Uint8Array;
  mlDsa65Verify(publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array): boolean;

  slhDsa128sKeygen(seed?: Uint8Array): { publicKey: Uint8Array; secretKey: Uint8Array };
  slhDsa128sSign(secretKey: Uint8Array, message: Uint8Array): Uint8Array;
  slhDsa128sVerify(publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array): boolean;

  argon2idHash(password: string): Promise<string>;
  argon2idVerify(password: string, phcHash: string): Promise<boolean>;
}

export type SelfTestReport = {
  ok: boolean;
  provider: CryptoProviderName;
  checkedAt: string;
  durationMs: number;
  checks: Record<string, { ok: boolean; detail?: string }>;
};
