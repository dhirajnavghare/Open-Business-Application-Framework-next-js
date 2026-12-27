/**
 * Lightweight Diagnostics Lab Local Folder Watcher (#20).
 *
 * Authenticates using a tenant-scoped device integration key generated in `/ipd`
 * (`OBAF_INTEGRATION_KEY`), NEVER the platform-wide `CRON_SECRET`.
 *
 * Usage:
 *   OBAF_URL=https://obaf.dev \
 *   OBAF_INTEGRATION_KEY=obaf_dev_<tenantId>_<secret> \
 *   LAB_WATCH_DIR=./reports \
 *   pnpm tsx scripts/lab-watcher.ts
 */

import fs from "node:fs";
import path from "node:path";

const baseUrl = (process.env.OBAF_URL ?? "http://127.0.0.1:3000").replace(/\/+$/, "");
const apiKey = process.env.OBAF_INTEGRATION_KEY?.trim();
const watchDir = path.resolve(process.env.LAB_WATCH_DIR ?? "./lab-reports");
const defaultPanel = process.env.LAB_DEFAULT_PANEL ?? "Pathology Report";
const defaultPatient = process.env.LAB_DEFAULT_PATIENT ?? "Walk-In Patient";
const pollMs = Math.max(2000, Number(process.env.LAB_POLL_MS ?? 5000));

if (!apiKey) {
  console.error("ERROR: Set OBAF_INTEGRATION_KEY generated inside your OBAF /ipd workspace.");
  process.exit(1);
}

const allowedExt = new Set([".pdf", ".png", ".jpg", ".jpeg"]);
const stateFile = path.join(watchDir, ".obaf-lab-watcher-sent.json");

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
      console.log(`[lab-watcher] Created watch folder: ${watchDir}`);
      return;
    }

    const files = fs.readdirSync(watchDir);
    for (const name of files) {
      if (name.startsWith(".") || sent.has(name)) continue;
      const ext = path.extname(name).toLowerCase();
      if (!allowedExt.has(ext)) continue;

      const sampleCode = path
        .basename(name, ext)
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, "-")
        .slice(0, 64);

      if (sampleCode.length < 2) continue;

      try {
        const resp = await fetch(`${baseUrl}/api/integrations/lab-watcher`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            sampleCode,
            patientName: defaultPatient,
            testPanel: defaultPanel,
            referringDoctor: "Walk-In",
            billAmount: 0,
            referralPct: 0,
            reportFileName: name,
          }),
          signal: AbortSignal.timeout(10_000),
        });
        if (!resp.ok) {
          console.error(`[lab-watcher] Failed for ${name}: HTTP ${resp.status} ${await resp.text()}`);
          continue;
        }
        sent.add(name);
        saveSent(sent);
        console.log(`[lab-watcher] Synced ${name} -> sampleCode=${sampleCode}`);
      } catch (err) {
        console.error(`[lab-watcher] Network error for ${name}:`, err instanceof Error ? err.message : err);
      }
    }
  } finally {
    scanning = false;
  }
}

async function main() {
  console.log(`[lab-watcher] Watching ${watchDir} -> ${baseUrl}/api/integrations/lab-watcher`);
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
