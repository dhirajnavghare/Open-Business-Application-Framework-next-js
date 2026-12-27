# ADR-002: Hybrid Dual-Provider Post-Quantum Cryptography

- **Status:** Accepted
- **Context:** Node.js 24.7+ ships native OpenSSL 3.5+ PQC (`ML-KEM-768`, `ML-DSA-65`, `SLH-DSA`), while some shared hosts still run earlier Node 24 minor builds without native PQC.
- **Decision:** Abstract PQC behind a dual-provider interface (`openssl-3.5-native` + `noble-pqc-audited` fallback using `@noble/post-quantum` and `@noble/hashes`) storing canonical raw NIST FIPS 203/204/205 key bytes so both providers emit 100% cross-verifiable envelopes. Compose hybrid `X25519 + ML-KEM-768` and `Ed25519 + ML-DSA-65` plus `SLH-DSA-SHA2-128s` anchors.
- **Consequences:** Guaranteed quantum-safe posture on both Hostinger Web Hosting and hardened VPS (`CRYPTO_REQUIRE_NATIVE=true`).
