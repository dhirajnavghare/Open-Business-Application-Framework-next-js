import { getActiveCryptoProvider } from "./provider";
import type {
  HybridKemPrivateKey,
  HybridKemPublicKey,
  PqcCryptoProvider,
  WrappedKeyEnvelopeV1,
} from "./types";

function deriveWrapKey(
  provider: PqcCryptoProvider,
  x25519Shared: Uint8Array,
  mlkemShared: Uint8Array,
  ephemX25519Pub: Uint8Array,
  recipientX25519Pub: Uint8Array,
  mlkemCt: Uint8Array,
  kid: string,
): Uint8Array {
  const ikm = Buffer.concat([x25519Shared, mlkemShared]);
  const salt = provider.sha3_256(
    Buffer.concat([ephemX25519Pub, recipientX25519Pub, mlkemCt]),
  );
  const info = new TextEncoder().encode(`obaf-hybrid-x25519-mlkem768-v1:${kid}`);
  return provider.hkdfSha512(ikm, salt, info, 32);
}

/**
 * Wraps a 32-byte DEK using Hybrid X25519 + ML-KEM-768 + HKDF-SHA-512 + AES-256-GCM.
 */
export function wrapKeyHybrid(
  dek: Uint8Array,
  recipientPub: HybridKemPublicKey,
  kid: string,
  aadContext: string,
  provider: PqcCryptoProvider = getActiveCryptoProvider(),
): WrappedKeyEnvelopeV1 {
  if (dek.byteLength !== 32) {
    throw new Error(`DEK must be 32 bytes, got ${dek.byteLength}`);
  }
  const ephem = provider.x25519Keygen();
  const x25519Shared = provider.x25519Derive(ephem.privateKey, recipientPub.x25519Pub);
  const mlkem = provider.mlKem768Encapsulate(recipientPub.mlkem768Pub);

  const kek = deriveWrapKey(
    provider,
    x25519Shared,
    mlkem.sharedSecret,
    ephem.publicKey,
    recipientPub.x25519Pub,
    mlkem.ciphertext,
    kid,
  );

  const aad = new TextEncoder().encode(aadContext);
  const { iv, tag, ct } = provider.aes256GcmEncrypt(kek, dek, aad);

  return {
    v: 1,
    alg: "aes-256-gcm",
    wrapAlg: "hybrid-x25519-mlkem768-hkdf-sha512",
    kid,
    ephemX25519Pub: Buffer.from(ephem.publicKey).toString("base64"),
    mlkemCt: Buffer.from(mlkem.ciphertext).toString("base64"),
    iv: Buffer.from(iv).toString("base64"),
    tag: Buffer.from(tag).toString("base64"),
    ct: Buffer.from(ct).toString("base64"),
  };
}

/**
 * Unwraps a DEK previously wrapped by `wrapKeyHybrid`. Works seamlessly across providers.
 */
export function unwrapKeyHybrid(
  envelope: WrappedKeyEnvelopeV1,
  recipientPriv: HybridKemPrivateKey,
  recipientPub: HybridKemPublicKey,
  aadContext: string,
  provider: PqcCryptoProvider = getActiveCryptoProvider(),
): Uint8Array {
  if (envelope.v !== 1 || envelope.wrapAlg !== "hybrid-x25519-mlkem768-hkdf-sha512") {
    throw new Error(`Unsupported wrapped key envelope version/algorithm: ${envelope.v}/${envelope.wrapAlg}`);
  }
  const ephemX25519Pub = new Uint8Array(Buffer.from(envelope.ephemX25519Pub, "base64"));
  const mlkemCt = new Uint8Array(Buffer.from(envelope.mlkemCt, "base64"));
  const iv = new Uint8Array(Buffer.from(envelope.iv, "base64"));
  const tag = new Uint8Array(Buffer.from(envelope.tag, "base64"));
  const ct = new Uint8Array(Buffer.from(envelope.ct, "base64"));

  if (ephemX25519Pub.byteLength !== 32) {
    throw new Error(`Invalid ephemeral X25519 public key length: ${ephemX25519Pub.byteLength}`);
  }
  if (mlkemCt.byteLength !== 1088) {
    throw new Error(`Invalid ML-KEM-768 ciphertext length: ${mlkemCt.byteLength}`);
  }

  const x25519Shared = provider.x25519Derive(recipientPriv.x25519Priv, ephemX25519Pub);
  // RFC 7748 §6.1: reject low-order all-zero X25519 shared secret
  if (x25519Shared.every((b) => b === 0)) {
    throw new Error("Rejected all-zero X25519 shared secret (RFC 7748).");
  }
  const mlkemShared = provider.mlKem768Decapsulate(recipientPriv.mlkem768Seed, mlkemCt);

  const kek = deriveWrapKey(
    provider,
    x25519Shared,
    mlkemShared,
    ephemX25519Pub,
    recipientPub.x25519Pub,
    mlkemCt,
    envelope.kid,
  );

  const aad = new TextEncoder().encode(aadContext);
  return provider.aes256GcmDecrypt(kek, iv, tag, ct, aad);
}
