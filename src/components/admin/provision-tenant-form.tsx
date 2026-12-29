"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Eye, EyeOff, Rocket, ShieldCheck } from "lucide-react";
import { INDUSTRY_PRESETS } from "@/core/config/presets";
import { MODULE_KEYS, MODULE_MANIFESTS, type ModuleKey } from "@/core/config/modules";
import { provisionTenantAction } from "@/core/admin/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/fields";
import { InlineHint } from "@/components/ui/ux";
import { slugify } from "@/lib/utils";

export function ProvisionTenantForm({ initialPresetKey }: { initialPresetKey?: string }) {
  const router = useRouter();
  const initialPreset =
    INDUSTRY_PRESETS.find((p) => p.key === initialPresetKey) ?? INDUSTRY_PRESETS[0]!;

  const [presetKey, setPresetKey] = useState(initialPreset.key);
  const [selectedModules, setSelectedModules] = useState<ModuleKey[]>(initialPreset.modules);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [legalName, setLegalName] = useState("");
  const [legalTouched, setLegalTouched] = useState(false);
  const [taxMode, setTaxMode] = useState<"GST" | "NON_GST" | "COMPOSITION">(initialPreset.taxMode);
  const [gstin, setGstin] = useState("");
  const [city, setCity] = useState("Nagpur");
  const [state, setState] = useState("Maharashtra");
  const [stateCode, setStateCode] = useState("27");
  const [phone, setPhone] = useState("");
  const [upiVpa, setUpiVpa] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [ownerPassword, setOwnerPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const applyPreset = (key: string) => {
    setPresetKey(key);
    const p = INDUSTRY_PRESETS.find((x) => x.key === key);
    if (p) {
      setSelectedModules([...p.modules]);
      setTaxMode(p.taxMode);
    }
  };

  const toggleMod = (k: ModuleKey) => {
    setSelectedModules((prev) =>
      prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k],
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedModules.length === 0) {
      toast.error("Please select at least one feature for this workspace.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await provisionTenantAction({
        name: name.trim(),
        slug: slug || slugify(name),
        legalName: (legalName || name).trim(),
        presetKey,
        taxMode,
        gstin: gstin.trim(),
        city: city.trim(),
        state: state.trim(),
        stateCode: stateCode.trim(),
        phone: phone.trim(),
        upiVpa: upiVpa.trim(),
        ownerName: ownerName.trim(),
        ownerEmail: ownerEmail.trim(),
        ownerPassword,
        modules: selectedModules,
      });
      toast.success(`Business workspace "${res.slug}" is ready!`);
      router.push(`/platform-admin/tenants/${res.tenantId}`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create this business workspace.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="grid grid-cols-3 gap-2 text-xs font-medium text-slate-700" aria-label="Setup steps">
        <div className="rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-teal-900">1. Business Type</div>
        <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">2. Business Details</div>
        <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">3. Owner Login</div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>1. Pick a Business Template</CardTitle>
          <CardDescription>
            We will automatically turn on the right features, wording, and bill formats. You can change any of them later.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="preset">Industry Template</Label>
            <Select id="preset" value={presetKey} onChange={(e) => applyPreset(e.target.value)}>
              {INDUSTRY_PRESETS.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.name} — {p.category} ({p.modules.length} features)
                </option>
              ))}
            </Select>
          </div>
          <div>
            <p className="mb-2 text-xs font-medium text-slate-600">
              Features turned on ({selectedModules.length} selected — uncheck any you do not need):
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {MODULE_KEYS.map((k) => {
                const m = MODULE_MANIFESTS[k];
                const checked = selectedModules.includes(k);
                return (
                  <label
                    key={k}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3.5 text-sm transition ${
                      checked
                        ? "border-teal-600 bg-teal-50/70 shadow-2xs"
                        : "border-slate-200 bg-white hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleMod(k)}
                      className="mt-1 h-4 w-4 accent-teal-700"
                    />
                    <span>
                      <span className="block font-semibold text-slate-900">{m.shortName}</span>
                      <span className="text-xs text-slate-600">{m.category}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>2. Business & Tax Details</CardTitle>
          <CardDescription>
            Required fields are marked with <span className="text-red-600">*</span>. Tax IDs are stored encrypted automatically.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="name">
              Workspace Name <span className="text-red-600">*</span>
            </Label>
            <Input
              id="name"
              required
              placeholder="e.g., Vidarbha Pharma C&F"
              value={name}
              onChange={(e) => {
                const next = e.target.value;
                setName(next);
                if (!slugTouched) setSlug(slugify(next));
                if (!legalTouched) setLegalName(next);
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="slug">
              Tenant Slug <span className="text-red-600">*</span>
            </Label>
            <Input
              id="slug"
              required
              placeholder="vidarbha-pharma"
              value={slug}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(slugify(e.target.value));
              }}
            />
            <p className="text-xs text-slate-500">Short URL-friendly ID (auto-filled from Workspace Name).</p>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="legalName">
              Legal Entity Name <span className="text-red-600">*</span>
            </Label>
            <Input
              id="legalName"
              required
              placeholder="Shown on printed invoices and receipts"
              value={legalName}
              onChange={(e) => {
                setLegalTouched(true);
                setLegalName(e.target.value);
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="taxMode">Tax Mode</Label>
            <Select
              id="taxMode"
              value={taxMode}
              onChange={(e) => setTaxMode(e.target.value as "GST" | "NON_GST" | "COMPOSITION")}
            >
              <option value="GST">GST (CGST / SGST / IGST)</option>
              <option value="NON_GST">Non-GST / Bill of Supply</option>
              <option value="COMPOSITION">Composition Scheme</option>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="gstin">GSTIN (optional)</Label>
            <Input
              id="gstin"
              placeholder="27AAECV1234F1Z5"
              value={gstin}
              onChange={(e) => setGstin(e.target.value.toUpperCase())}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="city">City</Label>
            <Input id="city" value={city} onChange={(e) => setCity(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="upiVpa">UPI ID for payment QRs (optional)</Label>
            <Input
              id="upiVpa"
              placeholder="business@upi"
              value={upiVpa}
              onChange={(e) => setUpiVpa(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="state">State</Label>
            <Input id="state" value={state} onChange={(e) => setState(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="stateCode">GST State Code</Label>
            <Input id="stateCode" value={stateCode} onChange={(e) => setStateCode(e.target.value)} placeholder="27" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="phone">Business Phone</Label>
            <Input id="phone" type="tel" inputMode="tel" placeholder="+919822000000" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>3. Business Owner Login</CardTitle>
          <CardDescription>
            This person will be able to sign in right away. Share the temporary password safely and ask them to change it later.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="ownerName">
              Owner Name <span className="text-red-600">*</span>
            </Label>
            <Input id="ownerName" required placeholder="Full name" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ownerEmail">
              Owner Email <span className="text-red-600">*</span>
            </Label>
            <Input
              id="ownerEmail"
              type="email"
              inputMode="email"
              required
              placeholder="owner@business.com"
              value={ownerEmail}
              onChange={(e) => setOwnerEmail(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ownerPassword">
              Temporary Password <span className="text-red-600">*</span>
            </Label>
            <div className="relative">
              <Input
                id="ownerPassword"
                type={showPassword ? "text" : "password"}
                required
                minLength={12}
                maxLength={128}
                placeholder="At least 12 characters"
                value={ownerPassword}
                onChange={(e) => setOwnerPassword(e.target.value)}
                className="pr-11"
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </CardContent>
      </Card>

      <InlineHint>
        Clicking <strong>Provision Tenant</strong> creates an isolated workspace, sets up encryption
        keys automatically, and takes you to the feature toggle screen.
      </InlineHint>

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
          <ShieldCheck className="h-4 w-4 text-teal-700" aria-hidden="true" />
          Protected with per-tenant encryption keys & audit history
        </span>
        <Button type="submit" size="lg" disabled={submitting}>
          <Rocket className="h-4 w-4" aria-hidden="true" />
          {submitting ? "Setting up workspace..." : "Provision Tenant"}
        </Button>
      </div>
    </form>
  );
}
