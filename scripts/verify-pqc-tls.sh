#!/usr/bin/env bash
set -euo pipefail

# Verify TLS 1.3 Post-Quantum Hybrid Key Exchange (X25519MLKEM768 / RFC 10024)
# Usage: ./scripts/verify-pqc-tls.sh app.example.com [port]

HOST="${1:-}"
PORT="${2:-443}"

if [[ -z "$HOST" ]]; then
  echo "Usage: $0 <hostname> [port]"
  exit 1
fi

echo "==> Checking TLS 1.3 hybrid X25519MLKEM768 negotiation against ${HOST}:${PORT}..."
OUTPUT="$(echo | openssl s_client -connect "${HOST}:${PORT}" -servername "${HOST}" -tls1_3 -groups X25519MLKEM768 2>&1 || true)"

echo "$OUTPUT" | grep -E "Protocol|Cipher|Server Temp Key|Negotiated TLS1\.3 group|Peer signature|Verification" || true

# Strictly match negotiated key-exchange line (avoids false positive when OpenSSL echoes -groups error!)
if echo "$OUTPUT" | grep -qiE "^[[:space:]]*(Server Temp Key|Negotiated TLS1\.3 group):.*X25519MLKEM768" && \
   echo "$OUTPUT" | grep -qiE "^[[:space:]]*Verification:[[:space:]]*OK"; then
  echo "PASS: X25519MLKEM768 post-quantum hybrid key exchange negotiated and certificate verified!"
  exit 0
else
  echo "FAIL: Verified X25519MLKEM768 TLS 1.3 handshake was NOT confirmed."
  exit 2
fi
