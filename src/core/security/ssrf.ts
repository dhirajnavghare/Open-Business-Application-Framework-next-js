import dns from "node:dns/promises";
import net from "node:net";

/**
 * SSRF protection for outbound webhooks and external fetches.
 * Blocks private RFC1918, loopback, link-local, multicast, cloud metadata, and IPv6 ULA ranges.
 */
function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a = 0, b = 0] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 169 && b === 254) return true; // Link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0) return true;
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isPrivateIpv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === "::1" || lower === "::") return true;
  if (lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd")) return true;
  if (lower.startsWith("::ffff:")) {
    const v4 = lower.slice(7);
    if (net.isIPv4(v4)) return isPrivateIpv4(v4);
  }
  return false;
}

export function isBlockedIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) return isPrivateIpv4(ip);
  if (version === 6) return isPrivateIpv6(ip);
  return true;
}

export async function validateOutboundWebhookUrl(
  rawUrl: string,
  options?: { allowHttpInDev?: boolean },
): Promise<{ ok: true; url: URL } | { ok: false; reason: string }> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return { ok: false, reason: "Invalid URL format." };
  }

  const allowHttp = options?.allowHttpInDev && process.env.NODE_ENV !== "production";
  if (url.protocol !== "https:" && !(allowHttp && url.protocol === "http:")) {
    return { ok: false, reason: "Only HTTPS webhook URLs are permitted." };
  }

  const host = url.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".internal") ||
    host.endsWith(".local") ||
    host === "metadata.google.internal"
  ) {
    return { ok: false, reason: `Blocked internal hostname: ${host}` };
  }

  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      return { ok: false, reason: `Blocked private/reserved IP address: ${host}` };
    }
    return { ok: true, url };
  }

  try {
    const addresses = await dns.lookup(host, { all: true });
    if (addresses.length === 0) {
      return { ok: false, reason: `Hostname did not resolve: ${host}` };
    }
    for (const addr of addresses) {
      if (isBlockedIp(addr.address)) {
        return { ok: false, reason: `Hostname resolves to blocked private IP: ${addr.address}` };
      }
    }
    return { ok: true, url };
  } catch {
    return { ok: false, reason: `Failed to resolve hostname: ${host}` };
  }
}
