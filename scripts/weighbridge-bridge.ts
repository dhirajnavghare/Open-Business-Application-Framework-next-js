/**
 * Lightweight Agro Mill Weighbridge Bridge (#37).
 *
 * Authenticates using a tenant-scoped device integration key generated in `/mill`
 * (`OBAF_INTEGRATION_KEY`), NEVER the platform-wide `CRON_SECRET`.
 *
 * Usage:
 *   OBAF_URL=https://obaf.dev \
 *   OBAF_INTEGRATION_KEY=obaf_dev_<tenantId>_<secret> \
 *   WEIGHBRIDGE_DIR=./tickets \
 *   pnpm tsx scripts/weighbridge-bridge.ts
 */

import fs from "node:fs";
import path from "node:path";

const baseUrl = (process.env.OBAF_URL ?? "http://127.0.0.1:3000").replace(/\/+$/, "");
const apiKey = process.env.OBAF_INTEGRATION_KEY?.trim();
const watchDir = path.resolve(process.env.WEIGHBRIDGE_DIR ?? "./weighbridge-tickets");
const parsedPoll = Number(process.env.WEIGHBRIDGE_POLL_MS ?? 5000);
const pollMs = Number.isFinite(parsedPoll) ? Math.max(2000, Math.min(300_000, parsedPoll)) : 5000;
const MAX_TICKET_BYTES = 256 * 1024;
const MAX_BACKOFF_MS = 300_000;

function assertSafeTargetUrl(rawUrl: string): void {
  const parsed = new URL(rawUrl);
  const isLocal =
    parsed.hostname === "localhost" ||
    parsed.hostname === "127.0.0.1" ||
    parsed.hostname === "::1" ||
    parsed.hostname === "[::1]";
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLocal)) {
    throw new Error("OBAF_URL must use HTTPS for non-localhost endpoints.");
  }
}

assertSafeTargetUrl(baseUrl);

if (!apiKey) {
  console.error("ERROR: Set OBAF_INTEGRATION_KEY generated inside your OBAF /mill workspace.");
  process.exit(1);
}

const stateFile = path.join(watchDir, ".obaf-weighbridge-sent.json");
const retryState = new Map<string, { attempts: number; nextAt: number }>();

function loadSent(): Set<string> {
  try {
    const raw = fs.readFileSync(stateFile, "utf8");
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function saveSent(sent: Set<string>): void {
  const tmpFile = `${stateFile}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(Array.from(sent), null, 2), { mode: 0o600 });
  fs.renameSync(tmpFile, stateFile);
}

function isSafeRegularFile(realBase: string, fullPath: string, maxBytes: number): boolean {
  const lstat = fs.lstatSync(fullPath);
  if (!lstat.isFile() || lstat.isSymbolicLink()) return false;
  if (lstat.size === 0 || lstat.size > maxBytes) return false;
  const realTarget = fs.realpathSync(fullPath);
  return realTarget.startsWith(realBase + path.sep);
}

let scanning = false;

async function scanOnce(sent: Set<string>): Promise<void> {
  if (scanning) return;
  scanning = true;
  try {
    if (!fs.existsSync(watchDir)) {
      fs.mkdirSync(watchDir, { recursive: true, mode: 0o700 });
      console.log(`[weighbridge] Created drop folder: ${watchDir}`);
      return;
    }
    const realBase = fs.realpathSync(watchDir);
    const now = Date.now();

    for (const name of fs.readdirSync(watchDir)) {
      if (name.startsWith(".") || !name.endsWith(".json") || sent.has(name)) continue;
      const retry = retryState.get(name);
      if (retry && now < retry.nextAt) continue;

      const fullPath = path.join(watchDir, name);
      try {
        if (!isSafeRegularFile(realBase, fullPath, MAX_TICKET_BYTES)) {
          continue;
        }
        const payload = JSON.parse(fs.readFileSync(fullPath, "utf8")) as Record<string, unknown>;
        const resp = await fetch(`${baseUrl}/api/integrations/weighbridge`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(10_000),
        });
        if (!resp.ok) {
          const errSnippet = (await resp.text()).slice(0, 240);
          const attempts = (retry?.attempts ?? 0) + 1;
          retryState.set(name, {
            attempts,
            nextAt: Date.now() + Math.min(MAX_BACKOFF_MS, 2000 * 2 ** Math.min(attempts, 8)),
          });
          console.error(`[weighbridge] Failed for ${name}: HTTP ${resp.status} ${errSnippet}`);
          continue;
        }
        retryState.delete(name);
        sent.add(name);
        saveSent(sent);
        console.log(`[weighbridge] Synced ticket file ${name}`);
      } catch (err) {
        const attempts = (retry?.attempts ?? 0) + 1;
        retryState.set(name, {
          attempts,
          nextAt: Date.now() + Math.min(MAX_BACKOFF_MS, 2000 * 2 ** Math.min(attempts, 8)),
        });
        console.error(`[weighbridge] Error processing ${name}:`, err instanceof Error ? err.message : err);
      }
    }
  } finally {
    scanning = false;
  }
}

async function main() {
  console.log(`[weighbridge] Watching ${watchDir} -> ${baseUrl}/api/integrations/weighbridge`);
  const sent = loadSent();
  await scanOnce(sent);
  if (process.argv.includes("--once")) return;
  const tick = async () => {
    await scanOnce(sent);
    setTimeout(() => void tick(), pollMs);
  };
  setTimeout(() => void tick(), pollMs);
}

void main();
