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

echo "$OUTPUT" | grep -E "Protocol|Cipher|Server Temp Key|Peer signature|Verification" || true

if echo "$OUTPUT" | grep -qi "X25519MLKEM768"; then
  echo "PASS: X25519MLKEM768 post-quantum hybrid key exchange negotiated!"
  exit 0
else
  echo "WARN: X25519MLKEM768 was NOT negotiated. Ensure OpenSSL 3.5+ on client and Cloudflare Proxy / Caddy Go 1.26+ / Nginx OpenSSL 3.5+ on server."
  exit 2
fi
