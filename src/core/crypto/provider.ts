import nodeCrypto from "node:crypto";
import { ml_kem768 } from "@noble/post-quantum/ml-kem.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { slh_dsa_sha2_128s } from "@noble/post-quantum/slh-dsa.js";
import { argon2id as nobleArgon2id } from "@noble/hashes/argon2.js";
import {
  ed25519Pkcs8ToRaw,
  ed25519RawToPkcs8,
  ed25519RawToSpki,
  ed25519SpkiToRaw,
  mldsa65Pkcs8ToSeed,
  mldsa65RawToSpki,
  mldsa65SeedToPkcs8,
  mldsa65SpkiToRaw,
  mlkem768Pkcs8ToSeed,
  mlkem768RawToSpki,
  mlkem768SeedToPkcs8,
  mlkem768SpkiToRaw,
  slhdsa128sPkcs8ToSecret,
  slhdsa128sRawToSpki,
  slhdsa128sSecretToPkcs8,
  slhdsa128sSpkiToRaw,
  x25519Pkcs8ToRaw,
  x25519RawToPkcs8,
  x25519RawToSpki,
  x25519SpkiToRaw,
} from "./der";
import type { CryptoProviderName, PqcCryptoProvider } from "./types";

// OWASP ASVS 5.0 Argon2id parameters (memory=19 MiB, iterations=2, parallelism=1, tag=32B)
// Balanced for Hostinger Shared Web Hosting RAM headroom while exceeding OWASP minimum floor.
const ARGON2_M = 19456;
const ARGON2_T = 2;
const ARGON2_P = 1;
const ARGON2_DKLEN = 32;

function toB64NoPad(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64").replace(/=+$/g, "");
}

function fromB64NoPad(str: string): Uint8Array {
  return new Uint8Array(Buffer.from(str, "base64"));
}

function parsePhc(phc: string): { m: number; t: number; p: number; salt: Uint8Array; hash: Uint8Array } | null {
  const parts = phc.split("$");
  // ["", "argon2id", "v=19", "m=...,t=...,p=...", "<salt>", "<hash>"]
  if (parts.length !== 6 || parts[1] !== "argon2id" || parts[2] !== "v=19") return null;
  const paramStr = parts[3];
  const saltStr = parts[4];
  const hashStr = parts[5];
  if (!paramStr || !saltStr || !hashStr) return null;
  const params = Object.fromEntries(
    paramStr.split(",").map((kv) => {
      const [k, v] = kv.split("=");
      return [k, Number(v)];
    }),
  ) as Record<string, number>;
  const m = params.m;
  const t = params.t;
  const p = params.p;
  if (
    !m || !t || !p ||
    !Number.isInteger(m) || !Number.isInteger(t) || !Number.isInteger(p) ||
    m < 1024 || m > 262_144 || t < 1 || t > 16 || p < 1 || p > 16
  ) {
    return null;
  }
  return {
    m,
    t,
    p,
    salt: fromB64NoPad(saltStr),
    hash: fromB64NoPad(hashStr),
  };
}

// Classical primitives — always backed by native OpenSSL via node:crypto in both providers.
function sha3_256(data: Uint8Array): Uint8Array {
  return new Uint8Array(nodeCrypto.createHash("sha3-256").update(data).digest());
}

function sha3_256Hex(data: Uint8Array | string): string {
  return nodeCrypto
    .createHash("sha3-256")
    .update(typeof data === "string" ? Buffer.from(data, "utf8") : data)
    .digest("hex");
}

function hkdfSha512(
  ikm: Uint8Array,
  salt: Uint8Array,
  info: Uint8Array,
  length: number,
): Uint8Array {
  return new Uint8Array(nodeCrypto.hkdfSync("sha512", ikm, salt, info, length));
}

function aes256GcmEncrypt(key: Uint8Array, plaintext: Uint8Array, aad?: Uint8Array) {
  if (key.byteLength !== 32) {
    throw new Error(`AES-256-GCM requires a 32-byte key, got ${key.byteLength}`);
  }
  const iv = nodeCrypto.randomBytes(12);
  const cipher = nodeCrypto.createCipheriv("aes-256-gcm", key, iv);
  if (aad) cipher.setAAD(aad);
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return { iv: new Uint8Array(iv), tag: new Uint8Array(tag), ct: new Uint8Array(ct) };
}

function aes256GcmDecrypt(
  key: Uint8Array,
  iv: Uint8Array,
  tag: Uint8Array,
  ct: Uint8Array,
  aad?: Uint8Array,
): Uint8Array {
  if (key.byteLength !== 32) {
    throw new Error(`AES-256-GCM requires a 32-byte key, got ${key.byteLength}`);
  }
  if (iv.byteLength !== 12) {
    throw new Error(`AES-256-GCM requires a 12-byte IV, got ${iv.byteLength}`);
  }
  if (tag.byteLength !== 16) {
    throw new Error(`AES-256-GCM requires a 16-byte authentication tag, got ${tag.byteLength}`);
  }
  const decipher = nodeCrypto.createDecipheriv("aes-256-gcm", key, iv, {
    authTagLength: 16,
  });
  if (aad) decipher.setAAD(aad);
  decipher.setAuthTag(tag);
  return new Uint8Array(Buffer.concat([decipher.update(ct), decipher.final()]));
}

function x25519Keygen(seed?: Uint8Array) {
  if (seed) {
    const privateKeyObj = nodeCrypto.createPrivateKey({
      key: x25519RawToPkcs8(seed),
      format: "der",
      type: "pkcs8",
    });
    const publicKeyObj = nodeCrypto.createPublicKey(privateKeyObj);
    const pubDer = publicKeyObj.export({ type: "spki", format: "der" });
    return {
      publicKey: x25519SpkiToRaw(pubDer),
      privateKey: new Uint8Array(seed),
    };
  }
  const kp = nodeCrypto.generateKeyPairSync("x25519");
  return {
    publicKey: x25519SpkiToRaw(kp.publicKey.export({ type: "spki", format: "der" })),
    privateKey: x25519Pkcs8ToRaw(kp.privateKey.export({ type: "pkcs8", format: "der" })),
  };
}

function x25519Derive(privateKey: Uint8Array, peerPublicKey: Uint8Array): Uint8Array {
  const privObj = nodeCrypto.createPrivateKey({
    key: x25519RawToPkcs8(privateKey),
    format: "der",
    type: "pkcs8",
  });
  const pubObj = nodeCrypto.createPublicKey({
    key: x25519RawToSpki(peerPublicKey),
    format: "der",
    type: "spki",
  });
  return new Uint8Array(nodeCrypto.diffieHellman({ privateKey: privObj, publicKey: pubObj }));
}

function ed25519Keygen(seed?: Uint8Array) {
  if (seed) {
    const privObj = nodeCrypto.createPrivateKey({
      key: ed25519RawToPkcs8(seed),
      format: "der",
      type: "pkcs8",
    });
    const pubObj = nodeCrypto.createPublicKey(privObj);
    return {
      publicKey: ed25519SpkiToRaw(pubObj.export({ type: "spki", format: "der" })),
      seed: new Uint8Array(seed),
    };
  }
  const kp = nodeCrypto.generateKeyPairSync("ed25519");
  return {
    publicKey: ed25519SpkiToRaw(kp.publicKey.export({ type: "spki", format: "der" })),
    seed: ed25519Pkcs8ToRaw(kp.privateKey.export({ type: "pkcs8", format: "der" })),
  };
}

function ed25519Sign(seed: Uint8Array, message: Uint8Array): Uint8Array {
  const privObj = nodeCrypto.createPrivateKey({
    key: ed25519RawToPkcs8(seed),
    format: "der",
    type: "pkcs8",
  });
  return new Uint8Array(nodeCrypto.sign(null, message, privObj));
}

function ed25519Verify(publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array): boolean {
  try {
    const pubObj = nodeCrypto.createPublicKey({
      key: ed25519RawToSpki(publicKey),
      format: "der",
      type: "spki",
    });
    return nodeCrypto.verify(null, message, pubObj, signature);
  } catch {
    return false;
  }
}

type NodeCryptoWithPqc = typeof nodeCrypto & {
  encapsulate?: (key: nodeCrypto.KeyObject) => {
    sharedKey: Buffer;
    ciphertext: Buffer;
  };
  decapsulate?: (key: nodeCrypto.KeyObject, ciphertext: Uint8Array) => Buffer;
  argon2?: (
    algorithm: "argon2id",
    options: {
      message: string | Buffer;
      nonce: Uint8Array;
      parallelism: number;
      tagLength: number;
      memory: number;
      passes: number;
    },
    callback: (err: Error | null, derivedKey: Buffer) => void,
  ) => void;
};

const nc = nodeCrypto as NodeCryptoWithPqc;

type GeneratedKeyPair = {
  publicKey: nodeCrypto.KeyObject;
  privateKey: nodeCrypto.KeyObject;
};

export function detectNativePqcSupport(): boolean {
  try {
    if (typeof nc.encapsulate !== "function" || typeof nc.decapsulate !== "function") {
      return false;
    }
    const gen = nodeCrypto.generateKeyPairSync as unknown as (type: string) => GeneratedKeyPair;
    const kem = gen("ml-kem-768");
    const dsa = gen("ml-dsa-65");
    const slh = gen("slh-dsa-sha2-128s");
    // Ensure canonical seed-based PKCS8 DER lengths match our cross-provider format
    mlkem768Pkcs8ToSeed(kem.privateKey.export({ type: "pkcs8", format: "der" }));
    mldsa65Pkcs8ToSeed(dsa.privateKey.export({ type: "pkcs8", format: "der" }));
    slhdsa128sPkcs8ToSecret(slh.privateKey.export({ type: "pkcs8", format: "der" }));
    return true;
  } catch {
    return false;
  }
}

function createNativeProvider(): PqcCryptoProvider {
  const gen = nodeCrypto.generateKeyPairSync as unknown as (type: string) => GeneratedKeyPair;

  const deriveArgon2Native = (password: string, nonce: Uint8Array, m: number, t: number, p: number, tagLength: number) =>
    new Promise<Uint8Array>((resolve, reject) => {
      if (typeof nc.argon2 === "function") {
        nc.argon2(
          "argon2id",
          {
            message: Buffer.from(password, "utf8"),
            nonce,
            memory: m,
            passes: t,
            parallelism: p,
            tagLength,
          },
          (err, derived) => {
            if (err) reject(err);
            else resolve(new Uint8Array(derived));
          },
        );
        return;
      }
      resolve(
        nobleArgon2id(new TextEncoder().encode(password), nonce, {
          m,
          t,
          p,
          dkLen: tagLength,
        }),
      );
    });

  return {
    name: "openssl-3.5-native",
    nodeVersion: process.version,
    opensslVersion: process.versions.openssl,
    isNativePqc: true,

    sha3_256,
    sha3_256Hex,
    hkdfSha512,
    aes256GcmEncrypt,
    aes256GcmDecrypt,
    x25519Keygen,
    x25519Derive,
    ed25519Keygen,
    ed25519Sign,
    ed25519Verify,

    mlKem768Keygen(seed?: Uint8Array) {
      if (seed) {
        const priv = nodeCrypto.createPrivateKey({
          key: mlkem768SeedToPkcs8(seed),
          format: "der",
          type: "pkcs8",
        });
        const pub = nodeCrypto.createPublicKey(priv);
        return {
          publicKey: mlkem768SpkiToRaw(pub.export({ type: "spki", format: "der" })),
          seed: new Uint8Array(seed),
        };
      }
      const kp = gen("ml-kem-768");
      return {
        publicKey: mlkem768SpkiToRaw(kp.publicKey.export({ type: "spki", format: "der" })),
        seed: mlkem768Pkcs8ToSeed(kp.privateKey.export({ type: "pkcs8", format: "der" })),
      };
    },

    mlKem768Encapsulate(publicKey: Uint8Array) {
      const pubObj = nodeCrypto.createPublicKey({
        key: mlkem768RawToSpki(publicKey),
        format: "der",
        type: "spki",
      });
      const res = nc.encapsulate!(pubObj);
      return {
        ciphertext: new Uint8Array(res.ciphertext),
        sharedSecret: new Uint8Array(res.sharedKey),
      };
    },

    mlKem768Decapsulate(seed: Uint8Array, ciphertext: Uint8Array) {
      const privObj = nodeCrypto.createPrivateKey({
        key: mlkem768SeedToPkcs8(seed),
        format: "der",
        type: "pkcs8",
      });
      return new Uint8Array(nc.decapsulate!(privObj, ciphertext));
    },

    mlDsa65Keygen(seed?: Uint8Array) {
      if (seed) {
        const priv = nodeCrypto.createPrivateKey({
          key: mldsa65SeedToPkcs8(seed),
          format: "der",
          type: "pkcs8",
        });
        const pub = nodeCrypto.createPublicKey(priv);
        return {
          publicKey: mldsa65SpkiToRaw(pub.export({ type: "spki", format: "der" })),
          seed: new Uint8Array(seed),
        };
      }
      const kp = gen("ml-dsa-65");
      return {
        publicKey: mldsa65SpkiToRaw(kp.publicKey.export({ type: "spki", format: "der" })),
        seed: mldsa65Pkcs8ToSeed(kp.privateKey.export({ type: "pkcs8", format: "der" })),
      };
    },

    mlDsa65Sign(seed: Uint8Array, message: Uint8Array) {
      const priv = nodeCrypto.createPrivateKey({
        key: mldsa65SeedToPkcs8(seed),
        format: "der",
        type: "pkcs8",
      });
      return new Uint8Array(nodeCrypto.sign(null, message, priv));
    },

    mlDsa65Verify(publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array) {
      try {
        const pub = nodeCrypto.createPublicKey({
          key: mldsa65RawToSpki(publicKey),
          format: "der",
          type: "spki",
        });
        return nodeCrypto.verify(null, message, pub, signature);
      } catch {
        return false;
      }
    },

    slhDsa128sKeygen(seed?: Uint8Array) {
      if (seed) {
        // FIPS 205 seed expansion via audited Noble matches OpenSSL 3.5+/4.x identically
        const kp = slh_dsa_sha2_128s.keygen(seed);
        return {
          publicKey: new Uint8Array(kp.publicKey),
          secretKey: new Uint8Array(kp.secretKey),
        };
      }
      const kp = gen("slh-dsa-sha2-128s");
      return {
        publicKey: slhdsa128sSpkiToRaw(kp.publicKey.export({ type: "spki", format: "der" })),
        secretKey: slhdsa128sPkcs8ToSecret(kp.privateKey.export({ type: "pkcs8", format: "der" })),
      };
    },

    slhDsa128sSign(secretKey: Uint8Array, message: Uint8Array) {
      const priv = nodeCrypto.createPrivateKey({
        key: slhdsa128sSecretToPkcs8(secretKey),
        format: "der",
        type: "pkcs8",
      });
      return new Uint8Array(nodeCrypto.sign(null, message, priv));
    },

    slhDsa128sVerify(publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array) {
      try {
        const pub = nodeCrypto.createPublicKey({
          key: slhdsa128sRawToSpki(publicKey),
          format: "der",
          type: "spki",
        });
        return nodeCrypto.verify(null, message, pub, signature);
      } catch {
        return false;
      }
    },

    async argon2idHash(password: string) {
      const salt = new Uint8Array(nodeCrypto.randomBytes(16));
      const hash = await deriveArgon2Native(password, salt, ARGON2_M, ARGON2_T, ARGON2_P, ARGON2_DKLEN);
      return `$argon2id$v=19$m=${ARGON2_M},t=${ARGON2_T},p=${ARGON2_P}$${toB64NoPad(salt)}$${toB64NoPad(hash)}`;
    },

    async argon2idVerify(password: string, phcHash: string) {
      const parsed = parsePhc(phcHash);
      if (!parsed) return false;
      const derived = await deriveArgon2Native(
        password,
        parsed.salt,
        parsed.m,
        parsed.t,
        parsed.p,
        parsed.hash.byteLength,
      );
      if (derived.byteLength !== parsed.hash.byteLength) return false;
      return nodeCrypto.timingSafeEqual(derived, parsed.hash);
    },
  };
}

function createNobleProvider(): PqcCryptoProvider {
  return {
    name: "noble-pqc-audited",
    nodeVersion: process.version,
    opensslVersion: process.versions.openssl,
    isNativePqc: false,

    sha3_256,
    sha3_256Hex,
    hkdfSha512,
    aes256GcmEncrypt,
    aes256GcmDecrypt,
    x25519Keygen,
    x25519Derive,
    ed25519Keygen,
    ed25519Sign,
    ed25519Verify,

    mlKem768Keygen(seed?: Uint8Array) {
      const s = seed ? new Uint8Array(seed) : new Uint8Array(nodeCrypto.randomBytes(64));
      if (s.byteLength !== 64) {
        throw new Error(`ML-KEM-768 seed must be 64 bytes, got ${s.byteLength}`);
      }
      const kp = ml_kem768.keygen(s);
      return { publicKey: new Uint8Array(kp.publicKey), seed: s };
    },

    mlKem768Encapsulate(publicKey: Uint8Array) {
      const res = ml_kem768.encapsulate(publicKey);
      return {
        ciphertext: new Uint8Array(res.cipherText),
        sharedSecret: new Uint8Array(res.sharedSecret),
      };
    },

    mlKem768Decapsulate(seed: Uint8Array, ciphertext: Uint8Array) {
      const kp = ml_kem768.keygen(seed);
      return new Uint8Array(ml_kem768.decapsulate(ciphertext, kp.secretKey));
    },

    mlDsa65Keygen(seed?: Uint8Array) {
      const s = seed ? new Uint8Array(seed) : new Uint8Array(nodeCrypto.randomBytes(32));
      if (s.byteLength !== 32) {
        throw new Error(`ML-DSA-65 seed must be 32 bytes, got ${s.byteLength}`);
      }
      const kp = ml_dsa65.keygen(s);
      return { publicKey: new Uint8Array(kp.publicKey), seed: s };
    },

    mlDsa65Sign(seed: Uint8Array, message: Uint8Array) {
      const kp = ml_dsa65.keygen(seed);
      return new Uint8Array(ml_dsa65.sign(message, kp.secretKey));
    },

    mlDsa65Verify(publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array) {
      try {
        return ml_dsa65.verify(signature, message, publicKey);
      } catch {
        return false;
      }
    },

    slhDsa128sKeygen(seed?: Uint8Array) {
      const s = seed ? new Uint8Array(seed) : new Uint8Array(nodeCrypto.randomBytes(48));
      const kp = slh_dsa_sha2_128s.keygen(s);
      return {
        publicKey: new Uint8Array(kp.publicKey),
        secretKey: new Uint8Array(kp.secretKey),
      };
    },

    slhDsa128sSign(secretKey: Uint8Array, message: Uint8Array) {
      return new Uint8Array(slh_dsa_sha2_128s.sign(message, secretKey));
    },

    slhDsa128sVerify(publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array) {
      try {
        return slh_dsa_sha2_128s.verify(signature, message, publicKey);
      } catch {
        return false;
      }
    },

    async argon2idHash(password: string) {
      const salt = new Uint8Array(nodeCrypto.randomBytes(16));
      const hash = nobleArgon2id(new TextEncoder().encode(password), salt, {
        m: ARGON2_M,
        t: ARGON2_T,
        p: ARGON2_P,
        dkLen: ARGON2_DKLEN,
      });
      return `$argon2id$v=19$m=${ARGON2_M},t=${ARGON2_T},p=${ARGON2_P}$${toB64NoPad(salt)}$${toB64NoPad(hash)}`;
    },

    async argon2idVerify(password: string, phcHash: string) {
      const parsed = parsePhc(phcHash);
      if (!parsed) return false;
      const derived = nobleArgon2id(new TextEncoder().encode(password), parsed.salt, {
        m: parsed.m,
        t: parsed.t,
        p: parsed.p,
        dkLen: parsed.hash.byteLength,
      });
      if (derived.byteLength !== parsed.hash.byteLength) return false;
      return nodeCrypto.timingSafeEqual(derived, parsed.hash);
    },
  };
}

let cachedNativeSupport: boolean | null = null;
let cachedNative: PqcCryptoProvider | null = null;
let cachedNoble: PqcCryptoProvider | null = null;

export function hasNativePqc(): boolean {
  if (cachedNativeSupport === null) {
    cachedNativeSupport = detectNativePqcSupport();
  }
  return cachedNativeSupport;
}

export function getNativeProvider(): PqcCryptoProvider {
  if (!hasNativePqc()) {
    throw new Error(
      "Native OpenSSL 3.5+ PQC provider is unavailable in this Node.js runtime.",
    );
  }
  if (!cachedNative) cachedNative = createNativeProvider();
  return cachedNative;
}

export function getNobleProvider(): PqcCryptoProvider {
  if (!cachedNoble) cachedNoble = createNobleProvider();
  return cachedNoble;
}

export function getCryptoProviderByName(name: CryptoProviderName): PqcCryptoProvider {
  return name === "openssl-3.5-native" ? getNativeProvider() : getNobleProvider();
}

export function getActiveCryptoProvider(): PqcCryptoProvider {
  const mode = (process.env.CRYPTO_PROVIDER ?? "auto").trim().toLowerCase();
  const requireNative =
    process.env.CRYPTO_REQUIRE_NATIVE === "true" ||
    process.env.CRYPTO_REQUIRE_NATIVE === "1";

  const nativeAvailable = hasNativePqc();

  if (requireNative && !nativeAvailable) {
    throw new Error(
      "CRYPTO_REQUIRE_NATIVE=true is set, but OpenSSL 3.5+ native PQC (ML-KEM-768, ML-DSA-65, SLH-DSA) is not available. Failing closed.",
    );
  }

  if (mode === "noble") {
    if (requireNative) {
      throw new Error("Conflicting crypto config: CRYPTO_REQUIRE_NATIVE=true cannot be combined with CRYPTO_PROVIDER=noble.");
    }
    return getNobleProvider();
  }

  if (mode === "native") {
    return getNativeProvider();
  }

  return nativeAvailable ? getNativeProvider() : getNobleProvider();
}

export function getCryptoInventory() {
  const provider = getActiveCryptoProvider();
  return {
    provider: provider.name,
    isNativePqc: provider.isNativePqc,
    nativeAvailable: hasNativePqc(),
    nodeVersion: provider.nodeVersion,
    opensslVersion: provider.opensslVersion,
    requireNative:
      process.env.CRYPTO_REQUIRE_NATIVE === "true" ||
      process.env.CRYPTO_REQUIRE_NATIVE === "1",
    algorithms: {
      kem: "hybrid-x25519-mlkem768-hkdf-sha512 (NIST FIPS 203 + RFC 7748)",
      aead: "aes-256-gcm (with tenantId:table:record:column AAD)",
      signature: "hybrid-ed25519-mldsa65 (NIST FIPS 204 + RFC 8032)",
      rootAnchor: "slh-dsa-sha2-128s (NIST FIPS 205 hash-based backup)",
      hash: "sha3-256 (NIST FIPS 202)",
      passwordHash: "argon2id (m=19456 KiB, t=2, p=1, OWASP ASVS 5.0)",
      edgeTls: "TLS 1.3 X25519MLKEM768 (RFC 10024)",
    },
  };
}
