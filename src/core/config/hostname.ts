/**
 * Strict DNS hostname validator for custom tenant domains (`tenant_domains`).
 * Rejects protocols, ports, paths, whitespace, wildcards, IP literals, and invalid labels.
 */
export function normalizeAndValidateDomain(raw: string): { ok: true; domain: string } | { ok: false; reason: string } {
  const cleaned = raw.trim().toLowerCase().replace(/\.$/, "");
  if (!cleaned || cleaned.length > 253) {
    return { ok: false, reason: "Domain must be between 1 and 253 characters." };
  }
  if (cleaned.includes("://") || cleaned.includes("/") || cleaned.includes(":") || cleaned.includes("*") || /\s/.test(cleaned)) {
    return { ok: false, reason: "Enter only the domain name (e.g., billing.example.com), with no https://, port, or path." };
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(cleaned)) {
    return { ok: false, reason: "IP addresses cannot be registered as custom domains." };
  }
  const labels = cleaned.split(".");
  if (labels.length < 2) {
    return { ok: false, reason: "Domain must include at least one dot (e.g., app.yourbusiness.com)." };
  }
  const labelRe = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
  for (const label of labels) {
    if (!labelRe.test(label)) {
      return { ok: false, reason: `Invalid domain label "${label}". Use letters, numbers, and hyphens only.` };
    }
  }
  if (
    cleaned === "localhost" ||
    cleaned.endsWith(".localhost") ||
    cleaned.endsWith(".local") ||
    cleaned.endsWith(".internal") ||
    cleaned.endsWith(".invalid") ||
    cleaned.endsWith(".test")
  ) {
    return { ok: false, reason: "Reserved or internal domain suffixes cannot be registered." };
  }
  for (const envUrl of [process.env.APP_URL, process.env.BETTER_AUTH_URL]) {
    if (!envUrl) continue;
    try {
      const reservedHost = new URL(envUrl).hostname.toLowerCase().replace(/\.$/, "");
      if (reservedHost && cleaned === reservedHost) {
        return { ok: false, reason: "The platform's own hostname cannot be registered as a tenant custom domain." };
      }
    } catch {
      // Ignore malformed env URL during isolated unit tests
    }
  }
  return { ok: true, domain: cleaned };
}
