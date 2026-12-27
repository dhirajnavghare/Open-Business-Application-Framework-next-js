"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Rocket, ShieldCheck } from "lucide-react";
import { INDUSTRY_PRESETS } from "@/core/config/presets";
import { MODULE_KEYS, MODULE_MANIFESTS, type ModuleKey } from "@/core/config/modules";
import { provisionTenantAction } from "@/core/admin/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/fields";
import { slugify } from "@/lib/utils";

export function ProvisionTenantForm({ initialPresetKey }: { initialPresetKey?: string }) {
  const router = useRouter();
  const initialPreset =
    INDUSTRY_PRESETS.find((p) => p.key === initialPresetKey) ?? INDUSTRY_PRESETS[0]!;

  const [presetKey, setPresetKey] = useState(initialPreset.key);
  const [selectedModules, setSelectedModules] = useState<ModuleKey[]>(initialPreset.modules);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [legalName, setLegalName] = useState("");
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
      toast.error("Select at least one capability module.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await provisionTenantAction({
        name,
        slug: slug || slugify(name),
        legalName: legalName || name,
        presetKey,
        taxMode,
        gstin,
        city,
        state,
        stateCode,
        phone,
        upiVpa,
        ownerName,
        ownerEmail,
        ownerPassword,
        modules: selectedModules,
      });
      toast.success(`Tenant "${res.slug}" provisioned with Hybrid ML-KEM-768 DEK!`);
      router.push(`/platform-admin/tenants/${res.tenantId}`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to provision tenant");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>1. Select Industry Preset</CardTitle>
          <CardDescription>Auto-configures modules, terminology dictionary, policy flags, and print templates.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="preset">Industry Preset</Label>
            <Select
              id="preset"
              value={presetKey}
              onChange={(e) => applyPreset(e.target.value)}
            >
              {INDUSTRY_PRESETS.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.name} — {p.category} ({p.modules.join(", ")})
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {MODULE_KEYS.map((k) => {
              const m = MODULE_MANIFESTS[k];
              const checked = selectedModules.includes(k);
              return (
                <label
                  key={k}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-xs transition ${
                    checked
                      ? "border-teal-600 bg-teal-50/70"
                      : "border-slate-200 bg-white hover:bg-slate-50"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleMod(k)}
                    className="mt-0.5 accent-teal-700"
                  />
                  <span>
                    <span className="block font-semibold text-slate-900">{m.shortName}</span>
                    <span className="text-slate-500">{m.key}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>2. Organization & Tax Identity</CardTitle>
          <CardDescription>GSTIN is encrypted with AES-256-GCM + AAD under the tenant&rsquo;s dedicated ML-KEM-768 wrapped DEK.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="name">Workspace Name</Label>
            <Input
              id="name"
              required
              placeholder="Vidarbha Pharma C&F"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!slug) setSlug(slugify(e.target.value));
                if (!legalName) setLegalName(e.target.value);
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="slug">Tenant Slug</Label>
            <Input
              id="slug"
              required
              placeholder="vidarbha-pharma"
              value={slug}
              onChange={(e) => setSlug(slugify(e.target.value))}
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="legalName">Legal Entity Name</Label>
            <Input
              id="legalName"
              required
              value={legalName}
              onChange={(e) => setLegalName(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="taxMode">Tax Mode</Label>
            <Select
              id="taxMode"
              value={taxMode}
              onChange={(e) => setTaxMode(e.target.value as "GST" | "NON_GST" | "COMPOSITION")}
            >
              <option value="GST">GST (CGST/SGST/IGST)</option>
              <option value="NON_GST">Non-GST / Bill of Supply</option>
              <option value="COMPOSITION">Composition Scheme</option>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="gstin">GSTIN (Encrypted at rest)</Label>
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
            <Label htmlFor="upiVpa">UPI VPA (for QR reminders)</Label>
            <Input id="upiVpa" placeholder="business@upi" value={upiVpa} onChange={(e) => setUpiVpa(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="state">State</Label>
            <Input id="state" value={state} onChange={(e) => setState(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="stateCode">GST State Code</Label>
            <Input id="stateCode" value={stateCode} onChange={(e) => setStateCode(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="phone">Phone</Label>
            <Input id="phone" placeholder="+919822000000" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>3. Tenant Owner Account</CardTitle>
          <CardDescription>Hashed with Argon2id (OWASP ASVS 5.0 parameters).</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="ownerName">Owner Name</Label>
            <Input id="ownerName" required value={ownerName} onChange={(e) => setOwnerName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ownerEmail">Owner Email</Label>
            <Input id="ownerEmail" type="email" required value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ownerPassword">Temporary Password</Label>
            <Input
              id="ownerPassword"
              type="password"
              required
              minLength={8}
              value={ownerPassword}
              onChange={(e) => setOwnerPassword(e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
          <ShieldCheck className="h-4 w-4 text-teal-600" />
          Auto-provisions Hybrid X25519 + ML-KEM-768 DEK & genesis SHA3-256 audit log
        </span>
        <Button type="submit" disabled={submitting}>
          <Rocket className="h-4 w-4" />
          {submitting ? "Provisioning..." : "Provision Tenant"}
        </Button>
      </div>
    </form>
  );
}
