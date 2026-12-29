"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Copy, KeyRound, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/ux";
import { rotateDeviceKeyAction } from "@/modules/verticals/actions";

export function DeviceKeyCard({
  moduleKey,
  endpointPath,
  samplePayload,
  tokenPrefix,
  canManage,
}: {
  moduleKey: "clinic_ipd" | "agro_mill";
  endpointPath: string;
  samplePayload: string;
  tokenPrefix: string | null;
  canManage: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const rotateKey = () => {
    startTransition(async () => {
      try {
        const res = await rotateDeviceKeyAction(moduleKey);
        setRevealedKey(res.apiKey);
        setConfirmOpen(false);
        toast.success("New device key created. Copy it now — it is shown only once.");
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not generate device key.");
      }
    });
  };

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copied.`);
    } catch {
      toast.error("Could not copy automatically. Select and copy manually.");
    }
  };

  return (
    <div className="space-y-2 rounded-xl border border-teal-200 bg-teal-50/70 p-3.5 text-sm text-teal-950">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-semibold">
          <KeyRound className="h-4 w-4 text-teal-700 shrink-0" aria-hidden="true" />
          <span>Device Bridge API ({endpointPath})</span>
          {tokenPrefix ? (
            <Badge variant="pqc" className="font-mono">{tokenPrefix}</Badge>
          ) : (
            <Badge variant="warning">No key yet</Badge>
          )}
        </div>
        {canManage && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isPending}
            onClick={() => (tokenPrefix ? setConfirmOpen(true) : rotateKey())}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            {tokenPrefix ? "Rotate Device Key" : "Generate Device Key"}
          </Button>
        )}
      </div>

      {revealedKey && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-950">
          <span className="font-semibold">Save now (shown once):</span>
          <code className="break-all font-mono">{revealedKey}</code>
          <Button type="button" size="sm" variant="outline" onClick={() => void copy(revealedKey, "Device key")}>
            <Copy className="h-3 w-3" aria-hidden="true" /> Copy
          </Button>
        </div>
      )}

      <p className="text-xs leading-relaxed text-teal-900">
        Authenticate local PC watchers using <code className="font-mono">Authorization: Bearer &lt;DEVICE_KEY&gt;</code> (scoped strictly to this workspace and module).
      </p>
      <pre className="overflow-x-auto rounded-lg border border-teal-200/80 bg-white/80 p-2.5 font-mono text-[11px] text-slate-800">
        {samplePayload}
      </pre>
      <ConfirmDialog
        open={confirmOpen}
        title="Rotate live device key?"
        description="Rotating immediately invalidates the current key. Any connected PC watcher or weighbridge script must be updated with the new key."
        confirmLabel="Rotate Key"
        destructive
        busy={isPending}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={rotateKey}
      />
    </div>
  );
}
