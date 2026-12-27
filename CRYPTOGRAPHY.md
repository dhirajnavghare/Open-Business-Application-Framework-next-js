# OBAF Cryptography Specification (NIST FIPS 203 / 204 / 205)

**Golden Rule:** OBAF never implements raw cryptographic primitives by hand. Every operation delegates to native Node.js OpenSSL 3.5+/4.x or audited `@noble/post-quantum` / `@noble/hashes` libraries.

## Dual-Provider Engine (`src/core/crypto/provider.ts`)
| Provider | When Selected | PQC Backend | Classical / AEAD |
|---|---|---|---|
| `openssl-3.5-native` | Node 24.7+ / OpenSSL 3.5+ with native FIPS 203/204/205 | `node:crypto` native `ml-kem-768`, `ml-dsa-65`, `slh-dsa-sha2-128s`, `argon2` | `node:crypto` native |
| `noble-pqc-audited` | Shared hosting with older Node 24 minor | `@noble/post-quantum` + `@noble/hashes/argon2` | `node:crypto` native |

Both providers store **canonical raw key bytes** (ML-KEM-768: 1184B pub / 64B seed; ML-DSA-65: 1952B pub / 32B seed; SLH-DSA-SHA2-128s: 32B pub / 64B sk) and emit **100% byte-identical, cross-verifiable envelopes**. Set `CRYPTO_REQUIRE_NATIVE=true` on hardened VPS nodes to fail closed if native OpenSSL PQC is unavailable.

## Versioned Crypto-Agile Envelopes
1. **Field Encryption Envelope (`v: 1`):**
   `{ v: 1, alg: "aes-256-gcm", wrapAlg: "hybrid-x25519-mlkem768-hkdf-sha512", kid, iv, tag, ct }`
   - Every ciphertext binds `AAD = tenantId:tableName:recordId:columnName`.
   - Swapping a ciphertext across tenants, rows, or columns fails AES-GCM authentication immediately.
2. **Per-Tenant DEK Wrapping (`tenant_crypto_keys`):**
   - Unique 256-bit DEK per tenant wrapped with **Hybrid X25519 + ML-KEM-768 + HKDF-SHA-512**.
   - Zero-downtime rotation via `pnpm crypto:rotate-keys` or `/platform-admin/security` (`ACTIVE` → `DECRYPT_ONLY`).
3. **Hybrid Digital Signatures (`v: 1`):**
   `{ v: 1, alg: "hybrid-ed25519-mldsa65", kid, sigClassical, sigPqc }`
   - Verification succeeds **ONLY if both Ed25519 and ML-DSA-65 verify**.
   - Powers `/verify/[docId]` QR seals and outbound `X-OBAF-Sig-PQC` webhook headers.
4. **Long-Term Root Anchor (`v: 1`):**
   `{ v: 1, alg: "slh-dsa-sha2-128s", kid, sigPqc }` (NIST FIPS 205 hash-based diversity backup).
5. **Tamper-Evident Audit Chain:**
   `entry_hash = SHA3-256(prev_hash || tenant_id || canonical_json_payload || timestamp)`
   Periodic checkpoints signed with `hybrid-ed25519-mldsa65` + `slh-dsa-sha2-128s`.
6. **Passwords & Sessions:**
   - Argon2id PHC strings (`m=19456 KiB, t=2, p=1`, cross-verifiable across providers).
   - Opaque CSPRNG browser session cookies (minimal size, < 4 KB; never JWTs/PQC blobs inside cookies).
   - Boot self-test (`src/core/crypto/selftest.ts`) verifies all primitives fail-closed at startup.
