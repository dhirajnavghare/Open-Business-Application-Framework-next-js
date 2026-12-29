import fs from "node:fs";
import path from "node:path";

/**
 * OBAF Module Scaffolder CLI: `pnpm create:module <key>`
 * Creates a compliant feature module under `src/modules/<key>/` following the
 * strict 7-file OBAF contract (manifest, schema, config, queries, hooks, actions, components).
 */
const rawKey = process.argv[2]?.trim().toLowerCase();
if (!rawKey || !/^[a-z][a-z0-9_]{1,40}$/.test(rawKey)) {
  console.error("Usage: pnpm create:module <snake_case_key>");
  process.exit(1);
}

const pascal = rawKey
  .split("_")
  .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
  .join("");

const dir = path.resolve(process.cwd(), "src/modules", rawKey);
if (fs.existsSync(dir)) {
  console.error(`Module directory already exists: ${dir}`);
  process.exit(1);
}

fs.mkdirSync(path.join(dir, "components"), { recursive: true });

fs.writeFileSync(
  path.join(dir, "manifest.ts"),
  `export const ${rawKey.toUpperCase()}_MANIFEST_KEY = "${rawKey}" as const;\n`,
);

fs.writeFileSync(
  path.join(dir, "schema.ts"),
  `import { index, mysqlTable, varchar } from "drizzle-orm/mysql-core";
import { tenants } from "@/db/schema/core";
import { createdAtCol, idCol, tenantIdCol, updatedAtCol } from "@/db/schema/helpers";

export const mod${pascal}Records = mysqlTable(
  "mod_${rawKey}_records",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 160 }).notNull(),
    status: varchar("status", { length: 24 }).notNull().default("ACTIVE"),
    createdAt: createdAtCol(),
    updatedAt: updatedAtCol(),
  },
  (t) => [index("idx_mod_${rawKey}_tenant").on(t.tenantId)],
);
`,
);

fs.writeFileSync(
  path.join(dir, "config.ts"),
  `import { z } from "zod";

export const ${rawKey}ConfigSchema = z.object({
  enabledFeatureFlag: z.boolean().default(true),
}).strict();

export type ${pascal}Config = z.infer<typeof ${rawKey}ConfigSchema>;
`,
);

fs.writeFileSync(
  path.join(dir, "queries.ts"),
  `import { eq } from "drizzle-orm";
import { db } from "@/db";
import { mod${pascal}Records } from "./schema";

export async function list${pascal}Records(tenantId: string) {
  return db.select().from(mod${pascal}Records).where(eq(mod${pascal}Records.tenantId, tenantId));
}
`,
);

fs.writeFileSync(
  path.join(dir, "hooks.ts"),
  `export function init${pascal}Hooks() {
  // Register typed transactional hooks via registerHook(...)
}
`,
);

fs.writeFileSync(
  path.join(dir, "actions.ts"),
  `"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActionContext } from "@/core/security/guard";

const inputSchema = z.object({ name: z.string().min(2).max(160) }).strict();

export async function ping${pascal}Action(raw: unknown) {
  const ctx = await requireActionContext({ moduleKey: "${rawKey}", permission: "write", rateLimitBucket: "${rawKey}:ping" });
  const input = inputSchema.parse(raw);
  revalidatePath("/${rawKey}");
  return { ok: true, tenantId: ctx.tenantId, name: input.name };
}
`,
);

fs.writeFileSync(
  path.join(dir, "components", `${rawKey}-workspace.tsx`),
  `"use client";

export function ${pascal}Workspace() {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6">
      <h1 className="text-xl font-bold text-slate-900">${pascal} Module</h1>
      <p className="mt-1 text-sm text-slate-500">Scaffolded by OBAF create:module CLI.</p>
    </div>
  );
}
`,
);

console.log(`[create:module] Created src/modules/${rawKey}/`);
console.log(`Next steps:`);
console.log(`  1. Export ../../modules/${rawKey}/schema from src/db/schema/index.ts`);
console.log(`  2. Register "${rawKey}" in src/core/config/modules.ts`);
console.log(`  3. Register init${pascal}Hooks() in src/core/hooks/bootstrap.ts`);
console.log(`  4. Add src/app/${rawKey}/layout.tsx (requireModule) & page.tsx`);
