import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

const REQUIRED_FILES = [
  "LICENSE",
  "README.md",
  "ARCHITECTURE.md",
  "SECURITY.md",
  "CRYPTOGRAPHY.md",
  "CONTRIBUTING.md",
  "CODE_OF_CONDUCT.md",
  "SUPPORT.md",
  "CHANGELOG.md",
  "ROADMAP.md",
  "AUTHORS.md",
  "DEPLOY_HOSTINGER_WEB.md",
  "DEPLOY_VPS.md",
  "docs/API.md",
  "docs/DATABASE.md",
  "docs/TROUBLESHOOTING.md",
  "docs/FAQ.md",
  "public/llms.txt",
  ".gitattributes",
  ".github/CODEOWNERS",
  ".github/PULL_REQUEST_TEMPLATE.md",
  ".github/dependabot.yml",
  ".github/ISSUE_TEMPLATE/config.yml",
  ".github/ISSUE_TEMPLATE/bug_report.yml",
  ".github/ISSUE_TEMPLATE/feature_request.yml",
];

const COMPATIBLE_LICENSES = new Set([
  "MIT",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "ISC",
  "0BSD",
  "Unlicense",
  "MPL-2.0",
  "LGPL-3.0-only",
  "AGPL-3.0-only",
  "GPL-3.0-only",
  "CC0-1.0",
]);

const SKIP_DIRS = new Set(["node_modules", ".next", ".git", "coverage", "playwright-report"]);

const APACHE_SCAN_SKIP_FILES = new Set([
  "CHANGELOG.md",
  "docs/FAQ.md",
  "SECURITY_AUDIT.md",
  "scripts/verify-repo-docs.ts",
]);

const errors: string[] = [];

function rel(filePath: string): string {
  return path.relative(ROOT, filePath).split(path.sep).join("/");
}

function collectFiles(dir: string, predicate: (file: string) => boolean, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, predicate, out);
    } else if (predicate(full)) {
      out.push(full);
    }
  }
  return out;
}

// 1. Required governance & documentation files
for (const file of REQUIRED_FILES) {
  if (!fs.existsSync(path.join(ROOT, file))) {
    errors.push(`Missing required file: ${file}`);
  }
}

// 2. License consistency between package.json and LICENSE
const pkgRaw = fs.readFileSync(path.join(ROOT, "package.json"), "utf8");
const pkg = JSON.parse(pkgRaw) as {
  license?: string;
  dependencies?: Record<string, string>;
};

if (pkg.license !== "AGPL-3.0-only") {
  errors.push(`package.json license must be "AGPL-3.0-only", found "${pkg.license ?? "(missing)"}"`);
}

const licensePath = path.join(ROOT, "LICENSE");
if (fs.existsSync(licensePath)) {
  const licenseText = fs.readFileSync(licensePath, "utf8");
  if (!licenseText.includes("GNU AFFERO GENERAL PUBLIC LICENSE") || !licenseText.includes("Version 3")) {
    errors.push("LICENSE does not appear to contain the GNU Affero General Public License v3 text");
  }
}

// 3. Ensure no accidental stale Apache-2.0 claims for OBAF itself
const rootMdFiles = fs
  .readdirSync(ROOT, { withFileTypes: true })
  .filter((e) => e.isFile() && e.name.endsWith(".md"))
  .map((e) => path.join(ROOT, e.name));
const docsMdFiles = collectFiles(path.join(ROOT, "docs"), (f) => f.endsWith(".md"));
const sourceFiles = collectFiles(path.join(ROOT, "src"), (f) => /\.(ts|tsx|js|mjs|cjs)$/.test(f));

const apachePattern = /\bApache[- ]2\.0\b/i;
for (const file of [...rootMdFiles, ...docsMdFiles, path.join(ROOT, "public/llms.txt"), ...sourceFiles]) {
  const r = rel(file);
  if (APACHE_SCAN_SKIP_FILES.has(r) || !fs.existsSync(file)) continue;
  const content = fs.readFileSync(file, "utf8");
  if (apachePattern.test(content)) {
    errors.push(`Stale Apache-2.0 reference found in ${r}`);
  }
}

// 4. Validate relative Markdown links (outside fenced code blocks & inline code)
const markdownLinkRe = /\[[^\]]*\]\(([^)]+)\)/g;
for (const mdFile of [...rootMdFiles, ...docsMdFiles]) {
  const content = fs.readFileSync(mdFile, "utf8");
  const stripped = content
    .replace(/```[\s\S]*?```/g, "")
    .replace(/`[^`\n]+`/g, "");
  let match: RegExpExecArray | null;
  while ((match = markdownLinkRe.exec(stripped)) !== null) {
    const rawTarget = (match[1] ?? "").trim().split(/\s+/)[0] ?? "";
    if (
      !rawTarget ||
      rawTarget.startsWith("#") ||
      rawTarget.startsWith("http://") ||
      rawTarget.startsWith("https://") ||
      rawTarget.startsWith("mailto:") ||
      rawTarget.startsWith("tel:")
    ) {
      continue;
    }
    const cleanTarget = rawTarget.split("#")[0]?.split("?")[0] ?? "";
    if (!cleanTarget) continue;
    const resolved = path.resolve(path.dirname(mdFile), cleanTarget);
    if (!fs.existsSync(resolved)) {
      errors.push(`Broken relative link in ${rel(mdFile)}: "${rawTarget}" -> ${rel(resolved)}`);
    }
  }
}

// 5. Verify production dependency licenses are AGPL-3.0 compatible
const licenseCounts = new Map<string, number>();
const deps = Object.keys(pkg.dependencies ?? {}).sort();
for (const dep of deps) {
  const depPkgPath = path.join(ROOT, "node_modules", dep, "package.json");
  if (!fs.existsSync(depPkgPath)) {
    errors.push(`Production dependency not installed in node_modules: ${dep}`);
    continue;
  }
  const depPkg = JSON.parse(fs.readFileSync(depPkgPath, "utf8")) as { license?: string | { type?: string } };
  const lic = typeof depPkg.license === "string" ? depPkg.license : depPkg.license?.type ?? "UNKNOWN";
  licenseCounts.set(lic, (licenseCounts.get(lic) ?? 0) + 1);
  if (!COMPATIBLE_LICENSES.has(lic)) {
    errors.push(`Review required: dependency "${dep}" declares license "${lic}"`);
  }
}

const summary = [...licenseCounts.entries()]
  .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  .map(([lic, count]) => `${lic}: ${count}`)
  .join(", ");

if (errors.length > 0) {
  console.error("[check:docs] FAILED:");
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(
  `[check:docs] OK — ${REQUIRED_FILES.length} required files, ${rootMdFiles.length + docsMdFiles.length} Markdown docs checked, ${deps.length} prod deps (${summary}).`
);
