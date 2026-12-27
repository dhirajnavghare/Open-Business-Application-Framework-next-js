import nodeCrypto from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db, type DbOrTx } from "@/db";
import { tenantCryptoKeys, tenants } from "@/db/schema";
import { getMasterKeyBytes } from "@/lib/env";
import { canonicalJson } from "@/lib/canonical-json";
import { getActiveCryptoProvider } from "./provider";
import { unwrapKeyHybrid, wrapKeyHybrid } from "./hybrid-kem";
import { signHybrid, signSlhAnchor, verifyHybrid, verifySlhAnchor } from "./signatures";
import type {
  EncryptedFieldEnvelopeV1,
  FieldAadContext,
  HybridKemPrivateKey,
  HybridKemPublicKey,
  HybridSignatureV1,
  HybridSigningPrivateKey,
  HybridSigningPublicKey,
  SlhDsaAnchorV1,
  SlhDsaPrivateKey,
  SlhDsaPublicKey,
  WrappedKeyEnvelopeV1,
} from "./types";

const PLATFORM_KEM_KID = "platform-master-kem-v1";
const PLATFORM_SIGN_KID = "platform-signing-v1";
const PLATFORM_SLH_KID = "platform-slh-root-v1";

type MasterKeyring = {
  kemKid: string;
  kemPub: HybridKemPublicKey;
  kemPriv: HybridKemPrivateKey;
  signKid: string;
  signPub: HybridSigningPublicKey;
  signPriv: HybridSigningPrivateKey;
  slhKid: string;
  slhPub: SlhDsaPublicKey;
  slhPriv: SlhDsaPrivateKey;
};

let cachedMasterKeyHex: string | null = null;
let cachedMasterRing: MasterKeyring | null = null;

/**
 * Deterministically derives (and caches per master key) the Platform Master Hybrid KEM,
 * Hybrid Signing, and SLH-DSA Root keypairs from OBAF_MASTER_KEY_HEX via HKDF-SHA-512.
 */
export function getPlatformMasterKeyring(): MasterKeyring {
  const provider = getActiveCryptoProvider();
  const master = getMasterKeyBytes();
  const masterHex = `${provider.name}:${master.toString("hex")}`;
  if (cachedMasterRing && cachedMasterKeyHex === masterHex) {
    return cachedMasterRing;
  }
  const salt = provider.sha3_256(new TextEncoder().encode("obaf-master-keyring-salt-v1"));

  const x25519Priv = provider.hkdfSha512(master, salt, new TextEncoder().encode("obaf-master-x25519-v1"), 32);
  const mlkemSeed = provider.hkdfSha512(master, salt, new TextEncoder().encode("obaf-master-mlkem768-v1"), 64);
  const ed25519Seed = provider.hkdfSha512(master, salt, new TextEncoder().encode("obaf-master-ed25519-v1"), 32);
  const mldsaSeed = provider.hkdfSha512(master, salt, new TextEncoder().encode("obaf-master-mldsa65-v1"), 32);
  const slhSeed = provider.hkdfSha512(master, salt, new TextEncoder().encode("obaf-master-slhdsa128s-v1"), 48);

  const x25519Kp = provider.x25519Keygen(x25519Priv);
  const mlkemKp = provider.mlKem768Keygen(mlkemSeed);
  const ed25519Kp = provider.ed25519Keygen(ed25519Seed);
  const mldsaKp = provider.mlDsa65Keygen(mldsaSeed);
  const slhKp = provider.slhDsa128sKeygen(slhSeed);

  cachedMasterRing = {
    kemKid: PLATFORM_KEM_KID,
    kemPub: { x25519Pub: x25519Kp.publicKey, mlkem768Pub: mlkemKp.publicKey },
    kemPriv: { x25519Priv: x25519Kp.privateKey, mlkem768Seed: mlkemKp.seed },
    signKid: PLATFORM_SIGN_KID,
    signPub: { ed25519Pub: ed25519Kp.publicKey, mldsa65Pub: mldsaKp.publicKey },
    signPriv: { ed25519Seed: ed25519Kp.seed, mldsa65Seed: mldsaKp.seed },
    slhKid: PLATFORM_SLH_KID,
    slhPub: { publicKey: slhKp.publicKey },
    slhPriv: { secretKey: slhKp.secretKey },
  };
  cachedMasterKeyHex = masterHex;
  return cachedMasterRing;
}

function buildAadBytes(ctx: FieldAadContext): Uint8Array {
  return new TextEncoder().encode(
    `${ctx.tenantId}:${ctx.tableName}:${ctx.recordId}:${ctx.columnName}`,
  );
}

// Bounded short-lived LRU DEK cache returning defensive copies and zeroing buffers on eviction.
const MAX_DEK_CACHE = 512;
const dekCache = new Map<string, { dek: Uint8Array; expiresAt: number }>();
const DEK_CACHE_TTL_MS = 30_000;

function cacheDek(key: string, dek: Uint8Array) {
  const existing = dekCache.get(key);
  if (existing) {
    existing.dek.fill(0);
    dekCache.delete(key);
  }
  if (dekCache.size >= MAX_DEK_CACHE) {
    const oldest = dekCache.keys().next().value;
    if (oldest) {
      dekCache.get(oldest)?.dek.fill(0);
      dekCache.delete(oldest);
    }
  }
  dekCache.set(key, { dek: new Uint8Array(dek), expiresAt: Date.now() + DEK_CACHE_TTL_MS });
}

function readCachedDek(key: string): Uint8Array | null {
  const entry = dekCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    entry.dek.fill(0);
    dekCache.delete(key);
    return null;
  }
  dekCache.delete(key);
  dekCache.set(key, entry);
  return new Uint8Array(entry.dek);
}

export function clearDekCache(tenantId?: string) {
  if (!tenantId) {
    for (const v of dekCache.values()) v.dek.fill(0);
    dekCache.clear();
    return;
  }
  for (const [key, val] of dekCache.entries()) {
    if (key.startsWith(`${tenantId}:`)) {
      val.dek.fill(0);
      dekCache.delete(key);
    }
  }
}

export async function ensurePlatformCryptoMetadata(conn: DbOrTx = db): Promise<void> {
  const provider = getActiveCryptoProvider();
  const ring = getPlatformMasterKeyring();
  const entries: Array<{
    kid: string;
    purpose: string;
    alg: string;
    wrapAlg: string;
    publicKeyJson: Record<string, string>;
  }> = [
    {
      kid: ring.kemKid,
      purpose: "PLATFORM_MASTER_KEM",
      alg: "hybrid-x25519-mlkem768-hkdf-sha512",
      wrapAlg: "hkdf-sha512",
      publicKeyJson: {
        x25519Pub: Buffer.from(ring.kemPub.x25519Pub).toString("base64"),
        mlkem768Pub: Buffer.from(ring.kemPub.mlkem768Pub).toString("base64"),
      },
    },
    {
      kid: ring.signKid,
      purpose: "PLATFORM_SIGNING",
      alg: "hybrid-ed25519-mldsa65",
      wrapAlg: "hkdf-sha512",
      publicKeyJson: {
        ed25519Pub: Buffer.from(ring.signPub.ed25519Pub).toString("base64"),
        mldsa65Pub: Buffer.from(ring.signPub.mldsa65Pub).toString("base64"),
      },
    },
    {
      kid: ring.slhKid,
      purpose: "PLATFORM_SLH_ROOT",
      alg: "slh-dsa-sha2-128s",
      wrapAlg: "hkdf-sha512",
      publicKeyJson: {
        publicKey: Buffer.from(ring.slhPub.publicKey).toString("base64"),
      },
    },
  ];

  for (const e of entries) {
    const existing = await conn
      .select({ id: tenantCryptoKeys.id })
      .from(tenantCryptoKeys)
      .where(and(eq(tenantCryptoKeys.kid, e.kid), isNull(tenantCryptoKeys.tenantId)))
      .limit(1);
    if (existing.length === 0) {
      await conn.insert(tenantCryptoKeys).values({
        id: nodeCrypto.randomUUID(),
        tenantId: null,
        kid: e.kid,
        purpose: e.purpose,
        alg: e.alg,
        wrapAlg: e.wrapAlg,
        provider: provider.name,
        keyVersion: 1,
        status: "ACTIVE",
        publicKeyJson: e.publicKeyJson,
        wrappedSecretJson: null,
      });
    }
  }
}

export async function ensureTenantDek(
  tenantId: string,
  conn?: DbOrTx,
): Promise<{ kid: string; dek: Uint8Array; keyVersion: number }> {
  if (!conn) {
    return db.transaction((tx) => ensureTenantDek(tenantId, tx));
  }
  // Serialize initial DEK creation/rotation per tenant row to avoid duplicate ACTIVE DEKs
  await conn
    .select({ id: tenants.id })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1)
    .for("update");

  const existing = await conn
    .select()
    .from(tenantCryptoKeys)
    .where(
      and(
        eq(tenantCryptoKeys.tenantId, tenantId),
        eq(tenantCryptoKeys.purpose, "TENANT_DEK"),
        eq(tenantCryptoKeys.status, "ACTIVE"),
      ),
    )
    .orderBy(desc(tenantCryptoKeys.keyVersion))
    .limit(1);

  const ring = getPlatformMasterKeyring();
  const provider = getActiveCryptoProvider();

  if (existing[0]) {
    const row = existing[0];
    const cacheKey = `${tenantId}:${row.kid}`;
    const cached = readCachedDek(cacheKey);
    if (cached) {
      return { kid: row.kid, dek: cached, keyVersion: row.keyVersion };
    }
    const wrapped = row.wrappedSecretJson as unknown as WrappedKeyEnvelopeV1;
    const dek = unwrapKeyHybrid(
      wrapped,
      ring.kemPriv,
      ring.kemPub,
      `tenant-dek:${tenantId}:v${row.keyVersion}`,
      provider,
    );
    cacheDek(cacheKey, dek);
    return { kid: row.kid, dek, keyVersion: row.keyVersion };
  }

  const latest = await conn
    .select({ keyVersion: tenantCryptoKeys.keyVersion })
    .from(tenantCryptoKeys)
    .where(
      and(
        eq(tenantCryptoKeys.tenantId, tenantId),
        eq(tenantCryptoKeys.purpose, "TENANT_DEK"),
      ),
    )
    .orderBy(desc(tenantCryptoKeys.keyVersion))
    .limit(1);

  const nextVersion = (latest[0]?.keyVersion ?? 0) + 1;
  const kid = `tenant-${tenantId.slice(0, 8)}-dek-v${nextVersion}-${nodeCrypto.randomBytes(3).toString("hex")}`;
  const dek = new Uint8Array(nodeCrypto.randomBytes(32));
  const wrapped = wrapKeyHybrid(
    dek,
    ring.kemPub,
    ring.kemKid,
    `tenant-dek:${tenantId}:v${nextVersion}`,
    provider,
  );

  await conn.insert(tenantCryptoKeys).values({
    id: nodeCrypto.randomUUID(),
    tenantId,
    kid,
    purpose: "TENANT_DEK",
    alg: "aes-256-gcm",
    wrapAlg: "hybrid-x25519-mlkem768-hkdf-sha512",
    provider: provider.name,
    keyVersion: nextVersion,
    status: "ACTIVE",
    publicKeyJson: null,
    wrappedSecretJson: wrapped as unknown as Record<string, unknown>,
  });

  cacheDek(`${tenantId}:${kid}`, dek);
  return { kid, dek, keyVersion: nextVersion };
}

async function getTenantDekByKid(
  tenantId: string,
  kid: string,
  conn: DbOrTx = db,
): Promise<Uint8Array> {
  const cacheKey = `${tenantId}:${kid}`;
  const cached = readCachedDek(cacheKey);
  if (cached) {
    return cached;
  }
  const rows = await conn
    .select()
    .from(tenantCryptoKeys)
    .where(
      and(
        eq(tenantCryptoKeys.tenantId, tenantId),
        eq(tenantCryptoKeys.kid, kid),
        eq(tenantCryptoKeys.purpose, "TENANT_DEK"),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row || !row.wrappedSecretJson) {
    throw new Error(`DEK ${kid} not found for tenant ${tenantId}`);
  }
  if (row.status === "RETIRED") {
    throw new Error(`DEK ${kid} is RETIRED and cannot decrypt data.`);
  }
  const ring = getPlatformMasterKeyring();
  const dek = unwrapKeyHybrid(
    row.wrappedSecretJson as unknown as WrappedKeyEnvelopeV1,
    ring.kemPriv,
    ring.kemPub,
    `tenant-dek:${tenantId}:v${row.keyVersion}`,
  );
  cacheDek(cacheKey, dek);
  return dek;
}

export async function rotateTenantDek(
  tenantId: string,
  conn?: DbOrTx,
): Promise<{ previousKid: string | null; newKid: string; newVersion: number }> {
  if (!conn) {
    return db.transaction((tx) => rotateTenantDek(tenantId, tx));
  }
  // Serialize concurrent rotations on the tenant row BEFORE reading activeRows
  await conn
    .select({ id: tenants.id })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1)
    .for("update");

  const activeRows = await conn
    .select()
    .from(tenantCryptoKeys)
    .where(
      and(
        eq(tenantCryptoKeys.tenantId, tenantId),
        eq(tenantCryptoKeys.purpose, "TENANT_DEK"),
        eq(tenantCryptoKeys.status, "ACTIVE"),
      ),
    );
  const previousKid = activeRows[0]?.kid ?? null;
  for (const row of activeRows) {
    await conn
      .update(tenantCryptoKeys)
      .set({ status: "DECRYPT_ONLY", rotatedAt: new Date() })
      .where(eq(tenantCryptoKeys.id, row.id));
  }
  clearDekCache(tenantId);
  const next = await ensureTenantDek(tenantId, conn);
  return { previousKid, newKid: next.kid, newVersion: next.keyVersion };
}

export function encryptWithDek(
  dek: Uint8Array,
  kid: string,
  plaintext: string,
  ctx: FieldAadContext,
): EncryptedFieldEnvelopeV1 {
  const provider = getActiveCryptoProvider();
  const aad = buildAadBytes(ctx);
  const { iv, tag, ct } = provider.aes256GcmEncrypt(
    dek,
    new TextEncoder().encode(plaintext),
    aad,
  );
  return {
    v: 1,
    alg: "aes-256-gcm",
    wrapAlg: "hybrid-x25519-mlkem768-hkdf-sha512",
    kid,
    iv: Buffer.from(iv).toString("base64"),
    tag: Buffer.from(tag).toString("base64"),
    ct: Buffer.from(ct).toString("base64"),
  };
}

export function decryptWithDek(
  dek: Uint8Array,
  envelope: EncryptedFieldEnvelopeV1,
  ctx: FieldAadContext,
): string {
  if (envelope.v !== 1 || envelope.alg !== "aes-256-gcm") {
    throw new Error("Invalid encrypted field envelope.");
  }
  const provider = getActiveCryptoProvider();
  const pt = provider.aes256GcmDecrypt(
    dek,
    new Uint8Array(Buffer.from(envelope.iv, "base64")),
    new Uint8Array(Buffer.from(envelope.tag, "base64")),
    new Uint8Array(Buffer.from(envelope.ct, "base64")),
    buildAadBytes(ctx),
  );
  return new TextDecoder().decode(pt);
}

export async function encryptFieldForTenant(
  plaintext: string | null | undefined,
  ctx: FieldAadContext,
  conn: DbOrTx = db,
): Promise<string | null> {
  if (!plaintext) return null;
  const { kid, dek } = await ensureTenantDek(ctx.tenantId, conn);
  return JSON.stringify(encryptWithDek(dek, kid, plaintext, ctx));
}

export async function decryptFieldForTenant(
  envelopeJson: string | null | undefined,
  ctx: FieldAadContext,
  conn: DbOrTx = db,
): Promise<string | null> {
  if (!envelopeJson) return null;
  const envelope = JSON.parse(envelopeJson) as EncryptedFieldEnvelopeV1;
  const dek = await getTenantDekByKid(ctx.tenantId, envelope.kid, conn);
  return decryptWithDek(dek, envelope, ctx);
}

export function signPayloadWithPlatform(payload: unknown): {
  payloadHash: string;
  signatureHybrid: HybridSignatureV1;
  keyId: string;
} {
  const provider = getActiveCryptoProvider();
  const ring = getPlatformMasterKeyring();
  const canonical = canonicalJson(payload);
  const payloadHash = provider.sha3_256Hex(canonical);
  const signatureHybrid = signHybrid(canonical, ring.signPriv, ring.signKid, provider);
  return { payloadHash, signatureHybrid, keyId: ring.signKid };
}

export function signCheckpointWithPlatform(payload: unknown): {
  payloadHash: string;
  signatureHybrid: HybridSignatureV1;
  anchorSlh: SlhDsaAnchorV1;
} {
  const provider = getActiveCryptoProvider();
  const ring = getPlatformMasterKeyring();
  const canonical = canonicalJson(payload);
  const payloadHash = provider.sha3_256Hex(canonical);
  const signatureHybrid = signHybrid(canonical, ring.signPriv, ring.signKid, provider);
  const anchorSlh = signSlhAnchor(canonical, ring.slhPriv, ring.slhKid, provider);
  return { payloadHash, signatureHybrid, anchorSlh };
}

export function verifyPlatformSignedPayload(
  payload: unknown,
  signatureHybrid: HybridSignatureV1,
  anchorSlh?: SlhDsaAnchorV1 | null,
): { hybridValid: boolean; slhValid: boolean | null } {
  const provider = getActiveCryptoProvider();
  const ring = getPlatformMasterKeyring();
  const canonical = canonicalJson(payload);
  const hybridValid = verifyHybrid(canonical, signatureHybrid, ring.signPub, provider);
  const slhValid = anchorSlh
    ? verifySlhAnchor(canonical, anchorSlh, ring.slhPub, provider)
    : null;
  return { hybridValid, slhValid };
}

/**
 * Keyed HMAC-SHA256 IP hashing (pepper derived via HKDF from OBAF_MASTER_KEY_HEX)
 * so IPv4 addresses cannot be rainbow-table reversed from audit logs.
 */
export function hashIp(ip: string | null | undefined): string | null {
  if (!ip) return null;
  const provider = getActiveCryptoProvider();
  const master = getMasterKeyBytes();
  const salt = provider.sha3_256(new TextEncoder().encode("obaf-ip-hash-salt-v1"));
  const subkey = provider.hkdfSha512(master, salt, new TextEncoder().encode("obaf-ip-hmac-v1"), 32);
  return nodeCrypto.createHmac("sha256", subkey).update(ip.trim()).digest("hex");
}

export function sha3Hex(input: string | Uint8Array): string {
  return getActiveCryptoProvider().sha3_256Hex(input);
}

export function getPublicPlatformKeySummary() {
  const ring = getPlatformMasterKeyring();
  return {
    kemKid: ring.kemKid,
    kemX25519Fingerprint: sha3Hex(ring.kemPub.x25519Pub).slice(0, 16),
    kemMlKem768Fingerprint: sha3Hex(ring.kemPub.mlkem768Pub).slice(0, 16),
    signKid: ring.signKid,
    signEd25519Fingerprint: sha3Hex(ring.signPub.ed25519Pub).slice(0, 16),
    signMlDsa65Fingerprint: sha3Hex(ring.signPub.mldsa65Pub).slice(0, 16),
    slhKid: ring.slhKid,
    slhFingerprint: sha3Hex(ring.slhPub.publicKey).slice(0, 16),
  };
}
