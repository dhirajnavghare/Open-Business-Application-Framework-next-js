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
import { ConfirmDialog, InlineHint } from "@/components/ui/ux";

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
  const [confirmRotateOpen, setConfirmRotateOpen] = useState(false);
  const [primaryColor, setPrimaryColor] = useState(profile.primaryColor);
  const [accentColor, setAccentColor] = useState(profile.accentColor);
  const [taxMode, setTaxMode] = useState(profile.taxMode);
  const [defaultLandingPath, setDefaultLandingPath] = useState(profile.defaultLandingPath);
  const [terminology, setTerminology] = useState<Record<string, string>>({
    ...profile.terminology,
    party: profile.terminology.party ?? "Party",
    parties: profile.terminology.parties ?? "Parties",
    item: profile.terminology.item ?? "Item",
    invoice: profile.terminology.invoice ?? "Invoice",
    unit: profile.terminology.unit ?? "Unit",
  });

  const enabledPaths = [
    { path: "/dashboard", label: "Overview Dashboard (/dashboard)" },
    ...modules
      .filter((m) => m.enabled)
      .map((m) => ({
        path: MODULE_MANIFESTS[m.moduleKey].routePrefix,
        label: `${MODULE_MANIFESTS[m.moduleKey].shortName} (${MODULE_MANIFESTS[m.moduleKey].routePrefix})`,
      })),
  ];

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
        `${MODULE_MANIFESTS[moduleKey].shortName} ${nextEnabled ? "ENABLED" : "DISABLED"} immediately.`,
      );
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not change feature status.");
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveConfig = async (moduleKey: ModuleKey, config: Record<string, unknown>) => {
    setBusyKey(`cfg:${moduleKey}`);
    try {
      await updateModuleConfigAction({ tenantId, moduleKey, config });
      toast.success(`${MODULE_MANIFESTS[moduleKey].shortName} settings saved.`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Please check the setting values and try again.");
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
      toast.success("Branding, tax mode, and custom wording saved.");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save branding settings.");
    } finally {
      setBusyKey(null);
    }
  };

  const handleOpenWorkspace = async () => {
    setBusyKey("open");
    try {
      await switchActiveTenantAction(tenantId);
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not open this workspace.");
    } finally {
      setBusyKey(null);
    }
  };

  const handleRotateKey = async () => {
    setBusyKey("rotate");
    try {
      const res = await rotateTenantDekAction(tenantId);
      toast.success(`Encryption key updated to v${res.newVersion}. Old records stay readable.`);
      setConfirmRotateOpen(false);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Key rotation failed.");
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        <Button onClick={handleOpenWorkspace} disabled={busyKey === "open"}>
          <ArrowUpRight className="h-4 w-4" aria-hidden="true" /> Open Tenant Workspace
        </Button>
        <Button
          variant="outline"
          onClick={() => setConfirmRotateOpen(true)}
          disabled={busyKey === "rotate"}
        >
          <KeyRound className="h-4 w-4 text-teal-700" aria-hidden="true" /> Rotate Encryption Key
        </Button>
      </div>

      <InlineHint>
        Turn features ON or OFF at any time. Turning a feature OFF hides it from staff immediately
        but <strong>keeps all saved records safe</strong>.
      </InlineHint>

      <div className="grid gap-4 lg:grid-cols-2">
        {MODULE_KEYS.map((key) => {
          const manifest = MODULE_MANIFESTS[key];
          const state = modules.find((m) => m.moduleKey === key) ?? {
            moduleKey: key,
            enabled: false,
            configJson: manifest.defaultConfig,
          };
          return (
            <Card key={key} className={state.enabled ? "border-teal-300" : "bg-slate-50/60"}>
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle>{manifest.name}</CardTitle>
                      <Badge variant={state.enabled ? "success" : "secondary"}>
                        {state.enabled ? "Active" : "Turned off"}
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
                    <Power className="h-3.5 w-3.5" aria-hidden="true" />
                    {busyKey === key ? "Saving..." : state.enabled ? "Turn Off" : "Turn On"}
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 border-t border-slate-200/70 pt-3">
                {manifest.policyFields.map((f) => {
                  const val = state.configJson[f.key] ?? manifest.defaultConfig[f.key];
                  const fieldId = `cfg-${key}-${f.key}`;
                  return (
                    <div key={f.key} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3 text-sm">
                      <div className="min-w-0">
                        <label htmlFor={fieldId} className="font-medium text-slate-800 cursor-pointer">
                          {f.label}
                        </label>
                        <div className="text-xs text-slate-600">{f.description}</div>
                      </div>
                      {f.type === "boolean" && (
                        <input
                          id={fieldId}
                          type="checkbox"
                          checked={Boolean(val)}
                          onChange={(e) => updateLocalConfig(key, f.key, e.target.checked)}
                          className="h-5 w-5 shrink-0 accent-teal-700 cursor-pointer"
                        />
                      )}
                      {f.type === "number" && (
                        <Input
                          id={fieldId}
                          type="number"
                          className="h-9 w-full sm:w-28 shrink-0 text-right"
                          value={String(val ?? 0)}
                          onChange={(e) => {
                            const raw = e.target.value;
                            updateLocalConfig(key, f.key, raw === "" ? 0 : Number(raw));
                          }}
                        />
                      )}
                      {f.type === "string" && (
                        <Input
                          id={fieldId}
                          type="text"
                          className="h-9 w-full sm:w-44 shrink-0"
                          value={String(val ?? "")}
                          onChange={(e) => updateLocalConfig(key, f.key, e.target.value)}
                        />
                      )}
                      {f.type === "select" && (
                        <Select
                          id={fieldId}
                          className="h-9 w-full sm:w-48 shrink-0"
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
                <div className="flex items-center justify-between pt-2">
                  <span className="text-xs text-slate-500">Page: {manifest.routePrefix}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busyKey === `cfg:${key}`}
                    onClick={() => handleSaveConfig(key, state.configJson)}
                  >
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    {busyKey === `cfg:${key}` ? "Saving..." : "Save Settings"}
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
            <ShieldCheck className="h-5 w-5 text-teal-700" aria-hidden="true" />
            Colors, Tax Mode & Custom Wording
          </CardTitle>
          <CardDescription>
            Customize labels to match this business (for example, rename &ldquo;Party&rdquo; to
            &ldquo;Buyer&rdquo;, &ldquo;Student&rdquo;, or &ldquo;Brand Principal&rdquo;).
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveBranding} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="brand-primary">Main Color</Label>
              <div className="flex items-center gap-2">
                <Input
                  id="brand-primary"
                  type="color"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="h-10 w-16 p-1 cursor-pointer"
                />
                <span className="font-mono text-xs text-slate-600">{primaryColor}</span>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="brand-accent">Highlight Color</Label>
              <div className="flex items-center gap-2">
                <Input
                  id="brand-accent"
                  type="color"
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                  className="h-10 w-16 p-1 cursor-pointer"
                />
                <span className="font-mono text-xs text-slate-600">{accentColor}</span>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="brand-tax-mode">Tax Mode</Label>
              <Select
                id="brand-tax-mode"
                value={taxMode}
                onChange={(e) => setTaxMode(e.target.value as "GST" | "NON_GST" | "COMPOSITION")}
              >
                <option value="GST">GST Billing</option>
                <option value="NON_GST">Non-GST / Bill of Supply</option>
                <option value="COMPOSITION">Composition GST</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="brand-landing">First Page After Sign-In</Label>
              <Select
                id="brand-landing"
                value={defaultLandingPath}
                onChange={(e) => setDefaultLandingPath(e.target.value)}
              >
                {enabledPaths.map((p) => (
                  <option key={p.path} value={p.path}>
                    {p.label}
                  </option>
                ))}
                {!enabledPaths.some((p) => p.path === defaultLandingPath) && (
                  <option value={defaultLandingPath}>{defaultLandingPath}</option>
                )}
              </Select>
            </div>
            {Object.entries(terminology).map(([k, v]) => (
              <div key={k} className="space-y-1.5">
                <Label htmlFor={`term-${k}`} className="capitalize">
                  Word for &ldquo;{k}&rdquo;
                </Label>
                <Input
                  id={`term-${k}`}
                  value={v}
                  onChange={(e) => setTerminology((prev) => ({ ...prev, [k]: e.target.value }))}
                />
              </div>
            ))}
            <div className="flex items-end sm:col-span-2 lg:col-span-4">
              <Button type="submit" disabled={busyKey === "branding"}>
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                {busyKey === "branding" ? "Saving..." : "Save Branding & Wording"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={confirmRotateOpen}
        title="Rotate this workspace's encryption key?"
        description="A brand-new encryption key will be created for future records. All older encrypted records stay readable automatically with zero downtime."
        confirmLabel="Yes, Rotate Key"
        busy={busyKey === "rotate"}
        onCancel={() => setConfirmRotateOpen(false)}
        onConfirm={handleRotateKey}
      />
    </div>
  );
}
