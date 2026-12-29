import { count, desc } from "drizzle-orm";
import { ShieldCheck, Lock, Cpu } from "lucide-react";
import { db } from "@/db";
import { coreAuditLogs, tenantCryptoKeys, tenants } from "@/db/schema";
import { getCryptoInventory, getPublicPlatformKeySummary } from "@/core/crypto";
import { requirePlatformAdmin } from "@/core/security/guard";
import { SecurityDashboardClient } from "@/components/admin/security-dashboard-client";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default async function PlatformSecurityPage() {
  await requirePlatformAdmin();
  const inventory = getCryptoInventory();
  const keySummary = getPublicPlatformKeySummary();

  const tenantRows = await db.select().from(tenants).orderBy(desc(tenants.createdAt)).limit(200);
  const keyRows = await db
    .select({
      tenantId: tenantCryptoKeys.tenantId,
      keyVersion: tenantCryptoKeys.keyVersion,
      status: tenantCryptoKeys.status,
    })
    .from(tenantCryptoKeys);

  const auditCounts = await db
    .select({ tenantId: coreAuditLogs.tenantId, total: count() })
    .from(coreAuditLogs)
    .groupBy(coreAuditLogs.tenantId);

  const auditMap = new Map(auditCounts.map((r) => [r.tenantId, Number(r.total)]));

  const rows = tenantRows.map((t) => {
    const tk = keyRows.filter((k) => k.tenantId === t.id);
    const active = tk.find((k) => k.status === "ACTIVE");
    return {
      id: t.id,
      name: t.name,
      slug: t.slug,
      keyCount: tk.length,
      activeVersion: active?.keyVersion ?? 1,
      auditCount: auditMap.get(t.id) ?? 0,
    };
  });

  // Also ensure platform metadata exists display-safe
  const platformKeyCount = keyRows.filter((k) => k.tenantId === null).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Security & Post-Quantum Cryptography
          </h1>
          <p className="text-sm text-slate-500">
            Dual-provider NIST FIPS 203 / 204 / 205 engine with transparent shared-host & VPS parity.
          </p>
        </div>
        <Badge variant="pqc" className="text-xs py-1 px-3">
          <Cpu className="h-3.5 w-3.5" />
          Active Provider: {inventory.provider}
        </Badge>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="border-teal-200 bg-teal-50/40">
          <CardHeader className="pb-2">
            <CardDescription>Crypto Provider Mode</CardDescription>
            <CardTitle className="font-mono text-base text-teal-900">{inventory.provider}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-teal-800">
            Native OpenSSL PQC: <strong>{inventory.nativeAvailable ? "Available" : "Fallback (@noble/post-quantum)"}</strong>
            <br />
            Fail-closed native flag: <strong>{inventory.requireNative ? "ON" : "OFF"}</strong>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Runtime & OpenSSL</CardDescription>
            <CardTitle className="font-mono text-base">
              Node {inventory.nodeVersion}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-600">
            OpenSSL <strong>{inventory.opensslVersion}</strong> • Platform Keys Registered: <strong>{platformKeyCount}</strong>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Master Key Fingerprints (SHA3-256)</CardDescription>
            <CardTitle className="flex items-center gap-1.5 text-sm">
              <Lock className="h-4 w-4 text-teal-700" /> Active Root Keys
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 font-mono text-[11px] text-slate-600">
            <div>ML-KEM-768: {keySummary.kemMlKem768Fingerprint}</div>
            <div>ML-DSA-65: {keySummary.signMlDsa65Fingerprint}</div>
            <div>SLH-DSA-128s: {keySummary.slhFingerprint}</div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-teal-700" />
            NIST Post-Quantum Algorithm Inventory
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 text-xs">
          {Object.entries(inventory.algorithms).map(([k, v]) => (
            <div key={k} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="uppercase font-semibold text-slate-500 text-[10px]">{k}</div>
              <div className="mt-1 font-mono text-slate-900">{v}</div>
            </div>
          ))}
        </CardContent>
      </Card>

      <SecurityDashboardClient tenants={rows} />
    </div>
  );
}
