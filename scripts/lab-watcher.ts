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
const parsedPoll = Number(process.env.LAB_POLL_MS ?? 5000);
const pollMs = Number.isFinite(parsedPoll) ? Math.max(2000, Math.min(300_000, parsedPoll)) : 5000;
const MAX_REPORT_BYTES = 8 * 1024 * 1024;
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
  console.error("ERROR: Set OBAF_INTEGRATION_KEY generated inside your OBAF /ipd workspace.");
  process.exit(1);
}

const allowedExt = new Set([".pdf", ".png", ".jpg", ".jpeg"]);
const stateFile = path.join(watchDir, ".obaf-lab-watcher-sent.json");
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
      console.log(`[lab-watcher] Created watch folder: ${watchDir}`);
      return;
    }
    const realBase = fs.realpathSync(watchDir);
    const files = fs.readdirSync(watchDir);
    const now = Date.now();

    for (const name of files) {
      if (name.startsWith(".") || sent.has(name)) continue;
      const ext = path.extname(name).toLowerCase();
      if (!allowedExt.has(ext)) continue;

      const retry = retryState.get(name);
      if (retry && now < retry.nextAt) continue;

      const fullPath = path.join(watchDir, name);
      try {
        if (!isSafeRegularFile(realBase, fullPath, MAX_REPORT_BYTES)) {
          continue;
        }
      } catch {
        continue;
      }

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
          const errSnippet = (await resp.text()).slice(0, 240);
          const attempts = (retry?.attempts ?? 0) + 1;
          retryState.set(name, {
            attempts,
            nextAt: Date.now() + Math.min(MAX_BACKOFF_MS, 2000 * 2 ** Math.min(attempts, 8)),
          });
          console.error(`[lab-watcher] Failed for ${name}: HTTP ${resp.status} ${errSnippet}`);
          continue;
        }
        retryState.delete(name);
        sent.add(name);
        saveSent(sent);
        console.log(`[lab-watcher] Synced ${name} -> sampleCode=${sampleCode}`);
      } catch (err) {
        const attempts = (retry?.attempts ?? 0) + 1;
        retryState.set(name, {
          attempts,
          nextAt: Date.now() + Math.min(MAX_BACKOFF_MS, 2000 * 2 ** Math.min(attempts, 8)),
        });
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
