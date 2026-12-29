import dns from "node:dns/promises";
import net from "node:net";

/**
 * Hardened SSRF protection for outbound webhooks and external fetches.
 * Parses IPv4 & IPv6 into numeric segments to block IPv4-mapped (dotted AND hex),
 * IPv4-compatible, link-local, RFC1918, CGNAT, multicast, NAT64, 6to4, Teredo,
 * cloud metadata, and trailing-dot internal hostnames.
 */
function ipv4ToUint32(ip: string): number | null {
  const parts = ip.split(".").map((s) => Number(s));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  return (((parts[0]! << 24) >>> 0) + (parts[1]! << 16) + (parts[2]! << 8) + parts[3]!) >>> 0;
}

function isPrivateIpv4(ip: string): boolean {
  const num = ipv4ToUint32(ip);
  if (num === null) return true;
  const a = (num >>> 24) & 0xff;
  const b = (num >>> 16) & 0xff;
  if (a === 0 || a === 10 || a === 127) return true; // 0.0.0.0/8, 10/8, 127/8
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64/10
  if (a === 169 && b === 254) return true; // Link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16/12
  if (a === 192 && b === 168) return true; // 192.168/16
  if (a === 192 && b === 0) return true; // IETF protocol / TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking 198.18/15
  if (a === 198 && b === 51) return true; // TEST-NET-2
  if (a === 203 && b === 0) return true; // TEST-NET-3
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function expandIpv6(ip: string): number[] | null {
  let clean = ip.toLowerCase().trim();
  const zoneIdx = clean.indexOf("%");
  if (zoneIdx !== -1) clean = clean.slice(0, zoneIdx);

  // Convert trailing dotted-quad IPv4 to two 16-bit hex groups
  const lastColon = clean.lastIndexOf(":");
  if (lastColon !== -1 && clean.slice(lastColon + 1).includes(".")) {
    const v4 = ipv4ToUint32(clean.slice(lastColon + 1));
    if (v4 === null) return null;
    const hi = ((v4 >>> 16) & 0xffff).toString(16);
    const lo = (v4 & 0xffff).toString(16);
    clean = `${clean.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = clean.split("::");
  if (halves.length > 2) return null;

  const left = halves[0] ? halves[0].split(":").filter(Boolean) : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":").filter(Boolean) : [];
  const missing = 8 - left.length - right.length;
  if (halves.length === 1 && missing !== 0) return null;
  if (halves.length === 2 && missing < 0) return null;

  const groups = [...left, ...Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...right];
  if (groups.length !== 8) return null;
  const words = groups.map((g) => parseInt(g, 16));
  if (words.some((w) => Number.isNaN(w) || w < 0 || w > 0xffff)) return null;
  return words;
}

function wordsToIpv4(hi: number, lo: number): string {
  return `${(hi >>> 8) & 0xff}.${hi & 0xff}.${(lo >>> 8) & 0xff}.${lo & 0xff}`;
}

function isPrivateIpv6(ip: string): boolean {
  const words = expandIpv6(ip);
  if (!words) return true;
  const [w0 = 0, w1 = 0, w2 = 0, w3 = 0, w4 = 0, w5 = 0, w6 = 0, w7 = 0] = words;

  const allZeroPrefix = w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0 && w4 === 0;
  // Unspecified :: or loopback ::1
  if (allZeroPrefix && w5 === 0 && w6 === 0 && (w7 === 0 || w7 === 1)) return true;
  // IPv4-compatible ::a.b.c.d
  if (allZeroPrefix && w5 === 0) return isPrivateIpv4(wordsToIpv4(w6, w7));
  // IPv4-mapped ::ffff:a.b.c.d (including hex form ::ffff:7f00:1!)
  if (allZeroPrefix && w5 === 0xffff) return isPrivateIpv4(wordsToIpv4(w6, w7));
  // IPv4-translated ::ffff:0:a.b.c.d (RFC 2765)
  if (w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0 && w4 === 0xffff && w5 === 0) {
    return isPrivateIpv4(wordsToIpv4(w6, w7));
  }
  // Discard prefix 100::/64
  if (w0 === 0x0100 && w1 === 0 && w2 === 0 && w3 === 0) return true;
  // NAT64 well-known 64:ff9b::/96 -> inspect embedded IPv4
  if (w0 === 0x0064 && w1 === 0xff9b && w2 === 0 && w3 === 0 && w4 === 0 && w5 === 0) {
    return isPrivateIpv4(wordsToIpv4(w6, w7));
  }
  // Local-use NAT64 64:ff9b:1::/48 (RFC 8215)
  if (w0 === 0x0064 && w1 === 0xff9b && w2 === 0x0001) return true;
  // Teredo 2001:0000::/32
  if (w0 === 0x2001 && w1 === 0x0000) return true;
  // Documentation 2001:db8::/32
  if (w0 === 0x2001 && w1 === 0x0db8) return true;
  // 6to4 2002::/16 -> inspect embedded IPv4
  if (w0 === 0x2002) return isPrivateIpv4(wordsToIpv4(w1, w2));
  // ULA fc00::/7
  if ((w0 & 0xfe00) === 0xfc00) return true;
  // Link-local fe80::/10
  if ((w0 & 0xffc0) === 0xfe80) return true;
  // Deprecated site-local fec0::/10 (RFC 3879)
  if ((w0 & 0xffc0) === 0xfec0) return true;
  // Multicast ff00::/8
  if ((w0 & 0xff00) === 0xff00) return true;

  return false;
}

export function isBlockedIp(rawIp: string): boolean {
  const ip = rawIp.trim().replace(/^\[|\]$/g, "");
  const version = net.isIP(ip);
  if (version === 4) return isPrivateIpv4(ip);
  if (version === 6) return isPrivateIpv6(ip);
  return true;
}

export async function validateOutboundWebhookUrl(
  rawUrl: string,
  options?: { allowHttpInDev?: boolean },
): Promise<
  | { ok: true; url: URL; pinnedAddress: string; pinnedFamily: 4 | 6 }
  | { ok: false; reason: string }
> {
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
  if (url.username || url.password) {
    return { ok: false, reason: "Embedded credentials in webhook URLs are not permitted." };
  }
  if (url.port && url.port !== "443" && !(allowHttp && url.protocol === "http:" && url.port === "80")) {
    return { ok: false, reason: `Non-standard webhook port "${url.port}" is blocked.` };
  }

  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".internal") ||
    host.endsWith(".local") ||
    host === "metadata.google.internal"
  ) {
    return { ok: false, reason: `Blocked internal hostname: ${host}` };
  }

  const ipVer = net.isIP(host);
  if (ipVer === 4 || ipVer === 6) {
    if (isBlockedIp(host)) {
      return { ok: false, reason: `Blocked private/reserved IP address: ${host}` };
    }
    return { ok: true, url, pinnedAddress: host, pinnedFamily: ipVer };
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
    const first = addresses[0]!;
    return {
      ok: true,
      url,
      pinnedAddress: first.address,
      pinnedFamily: first.family === 6 ? 6 : 4,
    };
  } catch {
    return { ok: false, reason: `Failed to resolve hostname: ${host}` };
  }
}
