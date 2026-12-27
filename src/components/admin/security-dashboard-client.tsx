"use client";

import React, { useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, KeyRound, ShieldAlert, ShieldCheck, BookmarkPlus } from "lucide-react";
import {
  createTenantCheckpointAction,
  rotateTenantDekAction,
  verifyTenantAuditChainAction,
} from "@/core/admin/actions";
import type { AuditChainVerificationResult } from "@/core/audit/chain";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/card";

export function SecurityDashboardClient({
  tenants,
}: {
  tenants: Array<{ id: string; name: string; slug: string; keyCount: number; activeVersion: number; auditCount: number }>;
}) {
  const [results, setResults] = useState<Record<string, AuditChainVerificationResult>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const handleVerify = async (tenantId: string) => {
    setBusy(`v:${tenantId}`);
    try {
      const res = await verifyTenantAuditChainAction(tenantId);
      setResults((prev) => ({ ...prev, [tenantId]: res }));
      if (res.valid) {
        toast.success(`Audit chain verified: ${res.entriesChecked} logs & ${res.checkpointsChecked} checkpoints intact!`);
      } else {
        toast.error(`TAMPER DETECTED: ${res.reason}`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Verification failed");
    } finally {
      setBusy(null);
    }
  };

  const handleCheckpoint = async (tenantId: string) => {
    setBusy(`cp:${tenantId}`);
    try {
      const res = await createTenantCheckpointAction(tenantId);
      if (res.created) {
        toast.success(`Signed checkpoint #${res.checkpointNo} (ML-DSA-65 + SLH-DSA)`);
      } else {
        toast.info("No new audit entries since the last checkpoint.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Checkpoint failed");
    } finally {
      setBusy(null);
    }
  };

  const handleRotate = async (tenantId: string) => {
    setBusy(`r:${tenantId}`);
    try {
      const res = await rotateTenantDekAction(tenantId);
      toast.success(`Rotated tenant DEK to v${res.newVersion} (${res.newKid})`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Rotation failed");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Tenant Cryptographic Keys & Tamper-Evident Audit Chains</CardTitle>
        <CardDescription>
          Verify SHA3-256 chains & hybrid ML-DSA-65 / SLH-DSA checkpoints, or execute zero-downtime DEK rotation.
        </CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tenant</TableHead>
              <TableHead>DEK Version</TableHead>
              <TableHead>Audit Logs</TableHead>
              <TableHead>Integrity Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tenants.map((t) => {
              const r = results[t.id];
              return (
                <TableRow key={t.id}>
                  <TableCell>
                    <div className="font-semibold text-slate-900">{t.name}</div>
                    <div className="font-mono text-[11px] text-slate-500">{t.slug}</div>
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    v{t.activeVersion} ({t.keyCount} total)
                  </TableCell>
                  <TableCell className="font-mono text-xs">{t.auditCount}</TableCell>
                  <TableCell>
                    {!r && <Badge variant="secondary">Not verified yet</Badge>}
                    {r?.valid && (
                      <Badge variant="success">
                        <CheckCircle2 className="h-3 w-3" /> VALID ({r.entriesChecked} logs / {r.checkpointsChecked} cp)
                      </Badge>
                    )}
                    {r && !r.valid && (
                      <Badge variant="danger">
                        <ShieldAlert className="h-3 w-3" /> BROKEN at seq #{r.brokenAtSeq}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      <Button size="sm" variant="outline" disabled={busy === `v:${t.id}`} onClick={() => handleVerify(t.id)}>
                        <ShieldCheck className="h-3.5 w-3.5 text-teal-700" /> Verify Integrity
                      </Button>
                      <Button size="sm" variant="secondary" disabled={busy === `cp:${t.id}`} onClick={() => handleCheckpoint(t.id)}>
                        <BookmarkPlus className="h-3.5 w-3.5" /> Checkpoint
                      </Button>
                      <Button size="sm" variant="secondary" disabled={busy === `r:${t.id}`} onClick={() => handleRotate(t.id)}>
                        <KeyRound className="h-3.5 w-3.5" /> Rotate DEK
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
