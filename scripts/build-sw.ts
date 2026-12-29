import crypto from "node:crypto";
import { build } from "esbuild";
import path from "node:path";
import fs from "node:fs";

function buildPrecacheManifest(): Array<{ url: string; revision: string }> {
  const hash = crypto.createHash("sha256");
  const revInputs = [
    "package.json",
    "src/sw/service-worker.ts",
    "src/app/offline/page.tsx",
    "src/app/manifest.ts",
    "src/app/icon.tsx",
    "src/app/icon-512.tsx",
  ];
  for (const rel of revInputs) {
    const full = path.resolve(process.cwd(), rel);
    if (fs.existsSync(full)) {
      hash.update(rel);
      hash.update(fs.readFileSync(full));
    }
  }
  const versionHash = hash.digest("hex").slice(0, 12);

  return [
    { url: "/offline", revision: versionHash },
    { url: "/manifest.webmanifest", revision: versionHash },
    { url: "/icon", revision: versionHash },
    { url: "/icon-512", revision: versionHash },
  ];
}

async function main() {
  const entry = path.resolve(process.cwd(), "src/sw/service-worker.ts");
  const outdir = path.resolve(process.cwd(), "public");
  if (!fs.existsSync(entry)) {
    console.log("[build:sw] No service worker source found; skipping.");
    return;
  }
  const precacheManifest = buildPrecacheManifest();
  fs.mkdirSync(outdir, { recursive: true });
  const isDev = process.env.NODE_ENV === "development";
  await build({
    entryPoints: [entry],
    bundle: true,
    minify: !isDev,
    sourcemap: isDev,
    format: "iife",
    target: ["es2022"],
    outfile: path.join(outdir, "sw.js"),
    define: {
      "process.env.NODE_ENV": JSON.stringify(process.env.NODE_ENV ?? "production"),
      "self.__SW_MANIFEST": JSON.stringify(precacheManifest),
    },
  });
  if (!isDev) {
    fs.rmSync(path.join(outdir, "sw.js.map"), { force: true });
  }
  console.log(`[build:sw] Built public/sw.js with ${precacheManifest.length} precached entries`);
}

main().catch((err) => {
  console.error("[build:sw] Failed:", err);
  process.exit(1);
});
