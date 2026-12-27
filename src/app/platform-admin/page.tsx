import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { Plus, ShieldCheck, Settings2, Layers } from "lucide-react";
import { db } from "@/db";
import { tenantModules, tenants } from "@/db/schema";
import { INDUSTRY_PRESETS } from "@/core/config/presets";
import { MODULE_MANIFESTS, type ModuleKey } from "@/core/config/modules";
import { getCryptoInventory } from "@/core/crypto";
import { requirePlatformAdmin } from "@/core/security/guard";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/card";

export default async function PlatformAdminPage() {
  await requirePlatformAdmin();
  const tenantRows = await db.select().from(tenants).orderBy(desc(tenants.createdAt));
  const activeModulesRows = await db
    .select({ tenantId: tenantModules.tenantId, moduleKey: tenantModules.moduleKey })
    .from(tenantModules)
    .where(eq(tenantModules.enabled, true));

  const modsByTenant = new Map<string, string[]>();
  for (const m of activeModulesRows) {
    const arr = modsByTenant.get(m.tenantId) ?? [];
    arr.push(m.moduleKey);
    modsByTenant.set(m.tenantId, arr);
  }

  const crypto = getCryptoInventory();

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">All Business Workspaces</h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage features, colors, wording, or open any business workspace from one place.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/platform-admin/security"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
          >
            <ShieldCheck className="h-4 w-4 text-teal-700" aria-hidden="true" /> Security & Keys
          </Link>
          <Link
            href="/platform-admin/tenants/new"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> New Business
          </Link>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Tenants</CardDescription>
            <CardTitle className="text-2xl">{tenantRows.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>1-Click Presets</CardDescription>
            <CardTitle className="text-2xl">{INDUSTRY_PRESETS.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Active Crypto Provider</CardDescription>
            <CardTitle className="text-sm font-mono text-teal-700">{crypto.provider}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Node / OpenSSL</CardDescription>
            <CardTitle className="text-sm font-mono">
              {crypto.nodeVersion} / {crypto.opensslVersion}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Active Workspaces</CardTitle>
          <CardDescription>Click Manage to turn features on or off, edit wording, or open the workspace.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Business</TableHead>
                <TableHead>Template</TableHead>
                <TableHead>Features Turned On</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tenantRows.map((t) => {
                const mods = modsByTenant.get(t.id) ?? [];
                const presetLabel =
                  INDUSTRY_PRESETS.find((p) => p.key === t.presetKey)?.name ?? t.presetKey ?? "Custom";
                return (
                  <TableRow key={t.id}>
                    <TableCell>
                      <div className="font-semibold text-slate-900">{t.name}</div>
                      <div className="font-mono text-xs text-slate-500">{t.slug}</div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary">{presetLabel}</Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {mods.map((m) => (
                          <Badge key={m} variant="pqc">
                            {m in MODULE_MANIFESTS ? MODULE_MANIFESTS[m as ModuleKey].shortName : m}
                          </Badge>
                        ))}
                        {mods.length === 0 && <span className="text-xs text-slate-500">None</span>}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={t.status === "ACTIVE" ? "success" : "warning"}>
                        {t.status === "ACTIVE" ? "Active" : t.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Link
                        href={`/platform-admin/tenants/${t.id}`}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
                      >
                        <Settings2 className="h-3.5 w-3.5" aria-hidden="true" /> Manage
                      </Link>
                    </TableCell>
                  </TableRow>
                );
              })}
              {tenantRows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="py-10 text-center text-sm text-slate-600">
                    No business workspaces yet. Click <strong>New Business</strong> above to create your first one.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-teal-700" />
            {INDUSTRY_PRESETS.length} Ready-to-Deploy Industry Presets
          </CardTitle>
          <CardDescription>Apply any preset in 1 click inside the Provisioning Wizard.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {INDUSTRY_PRESETS.map((p) => (
              <Link
                key={p.key}
                href={`/platform-admin/tenants/new?preset=${encodeURIComponent(p.key)}`}
                className="rounded-lg border border-slate-200 p-3.5 transition hover:border-teal-500 hover:bg-teal-50/30"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900">{p.name}</span>
                  <span
                    className="h-3 w-3 rounded-full shrink-0"
                    style={{ backgroundColor: p.primaryColor }}
                  />
                </div>
                <p className="mt-1 text-xs text-slate-500 line-clamp-2">{p.description}</p>
                <div className="mt-2.5 flex flex-wrap gap-1">
                  {p.modules.map((m) => (
                    <span
                      key={m}
                      className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                    >
                      {m in MODULE_MANIFESTS ? MODULE_MANIFESTS[m as ModuleKey].shortName : m}
                    </span>
                  ))}
                </div>
              </Link>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
