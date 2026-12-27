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
const pollMs = Math.max(2000, Number(process.env.WEIGHBRIDGE_POLL_MS ?? 5000));

if (!apiKey) {
  console.error("ERROR: Set OBAF_INTEGRATION_KEY generated inside your OBAF /mill workspace.");
  process.exit(1);
}

const stateFile = path.join(watchDir, ".obaf-weighbridge-sent.json");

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
  fs.writeFileSync(stateFile, JSON.stringify(Array.from(sent).slice(-5000), null, 2));
}

let scanning = false;

async function scanOnce(sent: Set<string>): Promise<void> {
  if (scanning) return;
  scanning = true;
  try {
    if (!fs.existsSync(watchDir)) {
      fs.mkdirSync(watchDir, { recursive: true });
      console.log(`[weighbridge] Created drop folder: ${watchDir}`);
      return;
    }

    for (const name of fs.readdirSync(watchDir)) {
      if (name.startsWith(".") || !name.endsWith(".json") || sent.has(name)) continue;
      const fullPath = path.join(watchDir, name);
      try {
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
          console.error(`[weighbridge] Failed for ${name}: HTTP ${resp.status} ${await resp.text()}`);
          continue;
        }
        sent.add(name);
        saveSent(sent);
        console.log(`[weighbridge] Synced ticket file ${name}`);
      } catch (err) {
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
