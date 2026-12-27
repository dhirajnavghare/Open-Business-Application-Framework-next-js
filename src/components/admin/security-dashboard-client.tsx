"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { BookmarkPlus, CheckCircle2, KeyRound, ShieldAlert, ShieldCheck } from "lucide-react";
import {
  createTenantCheckpointAction,
  rotateTenantDekAction,
  verifyTenantAuditChainAction,
} from "@/core/admin/actions";
import type { AuditChainVerificationResult } from "@/core/audit/chain";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/card";
import { ConfirmDialog, EmptyState } from "@/components/ui/ux";

export function SecurityDashboardClient({
  tenants,
}: {
  tenants: Array<{ id: string; name: string; slug: string; keyCount: number; activeVersion: number; auditCount: number }>;
}) {
  const router = useRouter();
  const [results, setResults] = useState<Record<string, AuditChainVerificationResult>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [rotateTarget, setRotateTarget] = useState<{ id: string; name: string } | null>(null);

  const handleVerify = async (tenantId: string) => {
    setBusy(`v:${tenantId}`);
    try {
      const res = await verifyTenantAuditChainAction(tenantId);
      setResults((prev) => ({ ...prev, [tenantId]: res }));
      if (res.valid) {
        toast.success(`All ${res.entriesChecked} audit logs and ${res.checkpointsChecked} signed checkpoints are intact.`);
      } else {
        toast.error(`Integrity issue detected: ${res.reason}`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Verification could not run.");
    } finally {
      setBusy(null);
    }
  };

  const handleCheckpoint = async (tenantId: string) => {
    setBusy(`cp:${tenantId}`);
    try {
      const res = await createTenantCheckpointAction(tenantId);
      if (res.created) {
        toast.success(`Saved signed checkpoint #${res.checkpointNo}.`);
        router.refresh();
      } else {
        toast.info("No new activity to seal since the last checkpoint.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save checkpoint.");
    } finally {
      setBusy(null);
    }
  };

  const handleConfirmRotate = async () => {
    if (!rotateTarget) return;
    setBusy(`r:${rotateTarget.id}`);
    try {
      const res = await rotateTenantDekAction(rotateTarget.id);
      toast.success(`Rotated encryption key for ${rotateTarget.name} to v${res.newVersion}.`);
      setRotateTarget(null);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Key rotation failed.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Workspace Encryption Keys & Integrity Checks</CardTitle>
        <CardDescription>
          Check that no history log has been altered (<strong>Verify Integrity</strong>), seal recent logs (<strong>Checkpoint</strong>), or issue a fresh encryption key (<strong>Rotate Key</strong>).
        </CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        {tenants.length === 0 ? (
          <EmptyState
            icon={ShieldCheck}
            title="No business workspaces yet"
            description="Once you set up a business workspace, its encryption keys and integrity status will appear here."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Workspace</TableHead>
                <TableHead>Key Version</TableHead>
                <TableHead>Activity Logs</TableHead>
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
                      <div className="font-mono text-xs text-slate-500">{t.slug}</div>
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      v{t.activeVersion} ({t.keyCount} saved)
                    </TableCell>
                    <TableCell className="font-mono text-xs">{t.auditCount}</TableCell>
                    <TableCell>
                      {!r && <Badge variant="secondary">Not checked yet</Badge>}
                      {r?.valid && (
                        <Badge variant="success">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Intact ({r.entriesChecked} logs)
                        </Badge>
                      )}
                      {r && !r.valid && (
                        <Badge variant="danger">
                          <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" /> Alert at log #{r.brokenAtSeq}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        <Button size="sm" variant="outline" disabled={busy === `v:${t.id}`} onClick={() => handleVerify(t.id)}>
                          <ShieldCheck className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                          {busy === `v:${t.id}` ? "Checking..." : "Verify Integrity"}
                        </Button>
                        <Button size="sm" variant="secondary" disabled={busy === `cp:${t.id}`} onClick={() => handleCheckpoint(t.id)}>
                          <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" /> Checkpoint
                        </Button>
                        <Button size="sm" variant="secondary" disabled={busy === `r:${t.id}`} onClick={() => setRotateTarget({ id: t.id, name: t.name })}>
                          <KeyRound className="h-3.5 w-3.5" aria-hidden="true" /> Rotate Key
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>

      <ConfirmDialog
        open={Boolean(rotateTarget)}
        title={`Rotate encryption key for ${rotateTarget?.name ?? "workspace"}?`}
        description="A new key version will protect all future sensitive data. Older records stay decryptable automatically with zero downtime."
        confirmLabel="Yes, Rotate Key"
        busy={rotateTarget ? busy === `r:${rotateTarget.id}` : false}
        onCancel={() => setRotateTarget(null)}
        onConfirm={handleConfirmRotate}
      />
    </Card>
  );
}
