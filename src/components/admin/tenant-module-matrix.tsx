"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowUpRight, CheckCircle2, KeyRound, Power, Save, ShieldCheck } from "lucide-react";
import { MODULE_KEYS, MODULE_MANIFESTS, type ModuleKey } from "@/core/config/modules";
import {
  rotateTenantDekAction,
  switchActiveTenantAction,
  toggleTenantModuleAction,
  updateModuleConfigAction,
  updateTenantBrandingAction,
} from "@/core/admin/actions";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/fields";

export function TenantModuleMatrix({
  tenantId,
  initialModules,
  profile,
}: {
  tenantId: string;
  initialModules: Array<{
    moduleKey: ModuleKey;
    enabled: boolean;
    configJson: Record<string, unknown>;
  }>;
  profile: {
    primaryColor: string;
    accentColor: string;
    taxMode: "GST" | "NON_GST" | "COMPOSITION";
    defaultLandingPath: string;
    terminology: Record<string, string>;
  };
}) {
  const router = useRouter();
  const [modules, setModules] = useState(initialModules);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [primaryColor, setPrimaryColor] = useState(profile.primaryColor);
  const [accentColor, setAccentColor] = useState(profile.accentColor);
  const [taxMode, setTaxMode] = useState(profile.taxMode);
  const [defaultLandingPath, setDefaultLandingPath] = useState(profile.defaultLandingPath);
  const [terminology, setTerminology] = useState<Record<string, string>>({
    party: profile.terminology.party ?? "Party",
    parties: profile.terminology.parties ?? "Parties",
    item: profile.terminology.item ?? "Item",
    invoice: profile.terminology.invoice ?? "Invoice",
    unit: profile.terminology.unit ?? "Unit",
  });

  const handleToggle = async (moduleKey: ModuleKey, nextEnabled: boolean) => {
    setBusyKey(moduleKey);
    try {
      const res = await toggleTenantModuleAction({
        tenantId,
        moduleKey,
        enabled: nextEnabled,
      });
      setModules((prev) =>
        prev.map((m) =>
          res.changed.includes(m.moduleKey) ? { ...m, enabled: nextEnabled } : m,
        ),
      );
      toast.success(
        `${MODULE_MANIFESTS[moduleKey].shortName} ${nextEnabled ? "ENABLED" : "DISABLED"} immediately (cache tag invalidated).`,
      );
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Toggle failed");
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveConfig = async (moduleKey: ModuleKey, config: Record<string, unknown>) => {
    setBusyKey(`cfg:${moduleKey}`);
    try {
      await updateModuleConfigAction({ tenantId, moduleKey, config });
      toast.success(`${MODULE_MANIFESTS[moduleKey].shortName} policy flags saved.`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Invalid policy configuration");
    } finally {
      setBusyKey(null);
    }
  };

  const updateLocalConfig = (moduleKey: ModuleKey, key: string, value: unknown) => {
    setModules((prev) =>
      prev.map((m) =>
        m.moduleKey === moduleKey ? { ...m, configJson: { ...m.configJson, [key]: value } } : m,
      ),
    );
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyKey("branding");
    try {
      await updateTenantBrandingAction({
        tenantId,
        primaryColor,
        accentColor,
        taxMode,
        defaultLandingPath,
        terminology,
      });
      toast.success("Branding, tax mode & terminology saved.");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    } finally {
      setBusyKey(null);
    }
  };

  const handleOpenWorkspace = async () => {
    await switchActiveTenantAction(tenantId);
    router.push("/dashboard");
    router.refresh();
  };

  const handleRotateKey = async () => {
    setBusyKey("rotate");
    try {
      const res = await rotateTenantDekAction(tenantId);
      toast.success(`DEK rotated to v${res.newVersion} (${res.newKid})`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Rotation failed");
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        <Button onClick={handleOpenWorkspace} size="sm">
          <ArrowUpRight className="h-4 w-4" /> Open Tenant Workspace
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={handleRotateKey}
          disabled={busyKey === "rotate"}
        >
          <KeyRound className="h-4 w-4 text-teal-700" /> Rotate Tenant DEK
        </Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {MODULE_KEYS.map((key) => {
          const manifest = MODULE_MANIFESTS[key];
          const state = modules.find((m) => m.moduleKey === key) ?? {
            moduleKey: key,
            enabled: false,
            configJson: manifest.defaultConfig,
          };
          return (
            <Card key={key} className={state.enabled ? "border-teal-300" : "opacity-85"}>
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <CardTitle>{manifest.name}</CardTitle>
                      <Badge variant={state.enabled ? "success" : "secondary"}>
                        {state.enabled ? "ON" : "OFF"}
                      </Badge>
                    </div>
                    <CardDescription className="mt-1">{manifest.description}</CardDescription>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant={state.enabled ? "outline" : "default"}
                    disabled={busyKey === key}
                    data-testid={`toggle-${key}`}
                    onClick={() => handleToggle(key, !state.enabled)}
                  >
                    <Power className="h-3.5 w-3.5" />
                    {state.enabled ? "Disable" : "Enable"}
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 border-t border-slate-100 pt-3">
                {manifest.policyFields.map((f) => {
                  const val = state.configJson[f.key] ?? manifest.defaultConfig[f.key];
                  return (
                    <div key={f.key} className="flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <div className="font-medium text-slate-800">{f.label}</div>
                        <div className="text-[11px] text-slate-500">{f.description}</div>
                      </div>
                      {f.type === "boolean" && (
                        <input
                          type="checkbox"
                          checked={Boolean(val)}
                          onChange={(e) => updateLocalConfig(key, f.key, e.target.checked)}
                          className="h-4 w-4 accent-teal-700"
                        />
                      )}
                      {f.type === "number" && (
                        <Input
                          type="number"
                          className="h-8 w-24 text-right"
                          value={String(val ?? 0)}
                          onChange={(e) => updateLocalConfig(key, f.key, Number(e.target.value))}
                        />
                      )}
                      {f.type === "select" && (
                        <Select
                          className="h-8 w-40"
                          value={String(val ?? "")}
                          onChange={(e) => updateLocalConfig(key, f.key, e.target.value)}
                        >
                          {(f.options ?? []).map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </Select>
                      )}
                    </div>
                  );
                })}
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[10px] text-slate-400 font-mono">
                    {manifest.routePrefix}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busyKey === `cfg:${key}`}
                    onClick={() => handleSaveConfig(key, state.configJson)}
                  >
                    <Save className="h-3.5 w-3.5" /> Save Policy
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-teal-700" />
            Branding, Tax Mode & Vertical Terminology
          </CardTitle>
          <CardDescription>
            Injected live into UI components via <code className="font-mono">useTerminology()</code> and per-tenant CSS variables.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveBranding} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <Label>Primary Brand Color</Label>
              <Input type="color" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} className="h-9 p-1" />
            </div>
            <div className="space-y-1">
              <Label>Accent Color</Label>
              <Input type="color" value={accentColor} onChange={(e) => setAccentColor(e.target.value)} className="h-9 p-1" />
            </div>
            <div className="space-y-1">
              <Label>Tax Mode</Label>
              <Select value={taxMode} onChange={(e) => setTaxMode(e.target.value as "GST" | "NON_GST" | "COMPOSITION")}>
                <option value="GST">GST</option>
                <option value="NON_GST">NON_GST</option>
                <option value="COMPOSITION">COMPOSITION</option>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Default Landing Path</Label>
              <Input value={defaultLandingPath} onChange={(e) => setDefaultLandingPath(e.target.value)} />
            </div>
            {Object.entries(terminology).map(([k, v]) => (
              <div key={k} className="space-y-1">
                <Label className="capitalize">Term: {k}</Label>
                <Input
                  value={v}
                  onChange={(e) => setTerminology((prev) => ({ ...prev, [k]: e.target.value }))}
                />
              </div>
            ))}
            <div className="flex items-end sm:col-span-2 lg:col-span-4">
              <Button type="submit" disabled={busyKey === "branding"}>
                <CheckCircle2 className="h-4 w-4" /> Save Branding & Terminology
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
