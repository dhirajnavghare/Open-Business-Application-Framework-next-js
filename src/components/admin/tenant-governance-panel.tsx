"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  CheckCircle2,
  Download,
  Gauge,
  Globe,
  ListPlus,
  Send,
  Trash2,
  UserPlus,
  Webhook,
} from "lucide-react";
import {
  addTenantDomainAction,
  createCustomFieldAction,
  createTenantWebhookAction,
  deleteCustomFieldAction,
  deleteTenantDomainAction,
  deleteTenantWebhookAction,
  exportTenantBlueprintAction,
  testTenantWebhookAction,
  toggleTenantWebhookAction,
  updateTenantQuotasAction,
  verifyTenantDomainAction,
} from "@/core/admin/governance-actions";
import {
  createPortalAccessAction,
  revokePortalAccessAction,
  togglePortalAccessAction,
} from "@/core/admin/portal-access-actions";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/fields";
import { ConfirmDialog, EmptyState } from "@/components/ui/ux";
import { formatDateTime } from "@/lib/utils";

type Props = {
  tenantId: string;
  customFields: Array<{
    id: string;
    entityType: string;
    fieldKey: string;
    label: string;
    fieldType: string;
    required: boolean;
    optionsJson: string[] | null;
  }>;
  webhooks: Array<{
    id: string;
    name: string;
    url: string;
    eventsJson: string[];
    active: boolean;
    createdAt: Date | string;
  }>;
  deliveries: Array<{
    id: string;
    webhookId: string;
    eventType: string;
    status: string;
    statusCode: number | null;
    error: string | null;
    createdAt: Date | string;
  }>;
  domains: Array<{ id: string; domain: string; isPrimary: boolean; verifiedAt: Date | string | null }>;
  quotas: { maxUsers: number; maxBranches: number; maxMonthlyInvoices: number; maxStorageMb: number };
  parties?: Array<{ id: string; name: string }>;
  portalLinks?: Array<{
    id: string;
    displayName: string;
    email: string;
    partyName: string;
    canViewBilling: boolean;
    canViewInventory: boolean;
    canViewUnits: boolean;
    canViewLogistics: boolean;
    active: boolean;
  }>;
};

const WEBHOOK_EVENTS = [
  "invoice.finalized",
  "payment.recorded",
  "booking.confirmed",
  "pod.verified",
  "webhook.test",
];

export function TenantGovernancePanel({
  tenantId,
  customFields,
  webhooks,
  deliveries,
  domains,
  quotas,
  parties = [],
  portalLinks = [],
}: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{
    kind: "field" | "webhook" | "domain" | "portal";
    id: string;
    label: string;
  } | null>(null);

  // Portal onboarding form
  const [plPartyId, setPlPartyId] = useState(parties[0]?.id ?? "");
  const [plName, setPlName] = useState("");
  const [plEmail, setPlEmail] = useState("");
  const [plPassword, setPlPassword] = useState("");
  const [plBilling, setPlBilling] = useState(true);
  const [plInventory, setPlInventory] = useState(true);
  const [plUnits, setPlUnits] = useState(false);
  const [plLogistics, setPlLogistics] = useState(true);

  // Custom field form
  const [cfEntity, setCfEntity] = useState<"party" | "catalog_item" | "invoice" | "lr" | "unit">("party");
  const [cfKey, setCfKey] = useState("");
  const [cfLabel, setCfLabel] = useState("");
  const [cfType, setCfType] = useState<"text" | "number" | "date" | "select" | "boolean">("text");
  const [cfRequired, setCfRequired] = useState(false);
  const [cfOptions, setCfOptions] = useState("");

  // Webhook form
  const [whName, setWhName] = useState("");
  const [whUrl, setWhUrl] = useState("");
  const [whSecret, setWhSecret] = useState("");
  const [whEvents, setWhEvents] = useState<string[]>(["invoice.finalized", "payment.recorded"]);

  // Domain form
  const [domainInput, setDomainInput] = useState("");

  // Quotas form
  const [maxUsers, setMaxUsers] = useState(String(quotas.maxUsers));
  const [maxBranches, setMaxBranches] = useState(String(quotas.maxBranches));
  const [maxMonthlyInvoices, setMaxMonthlyInvoices] = useState(String(quotas.maxMonthlyInvoices));
  const [maxStorageMb, setMaxStorageMb] = useState(String(quotas.maxStorageMb));

  const handleExportBlueprint = async () => {
    setBusy("export");
    try {
      const res = await exportTenantBlueprintAction(tenantId);
      const blob = new Blob([JSON.stringify(res.envelope, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = res.filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success(`Downloaded signed blueprint (${res.filename}).`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Export failed.");
    } finally {
      setBusy(null);
    }
  };

  const handleAddField = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("cf");
    try {
      await createCustomFieldAction({
        tenantId,
        entityType: cfEntity,
        fieldKey: cfKey.trim().toLowerCase(),
        label: cfLabel.trim(),
        fieldType: cfType,
        required: cfRequired,
        optionsCsv: cfOptions,
      });
      toast.success("Custom field added.");
      setCfKey("");
      setCfLabel("");
      setCfOptions("");
      setCfRequired(false);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add custom field.");
    } finally {
      setBusy(null);
    }
  };

  const handleAddWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (whEvents.length === 0) {
      toast.error("Select at least one event.");
      return;
    }
    setBusy("wh");
    try {
      await createTenantWebhookAction({
        tenantId,
        name: whName.trim(),
        url: whUrl.trim(),
        secret: whSecret,
        events: whEvents,
      });
      toast.success("Webhook saved with encrypted signing secret.");
      setWhName("");
      setWhUrl("");
      setWhSecret("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add webhook.");
    } finally {
      setBusy(null);
    }
  };

  const handleTestWebhooks = async () => {
    setBusy("wh-test");
    try {
      const res = await testTenantWebhookAction(tenantId);
      toast.success(`Test sent: ${res.delivered} delivered, ${res.blocked} blocked, ${res.failed} failed.`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Webhook test failed.");
    } finally {
      setBusy(null);
    }
  };

  const handleAddDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("domain");
    try {
      const res = await addTenantDomainAction({ tenantId, domain: domainInput });
      toast.success(`Registered ${res.domain}. Point DNS to this server to activate.`);
      setDomainInput("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not register domain.");
    } finally {
      setBusy(null);
    }
  };

  const handleSaveQuotas = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("quotas");
    try {
      await updateTenantQuotasAction({
        tenantId,
        maxUsers: Number(maxUsers),
        maxBranches: Number(maxBranches),
        maxMonthlyInvoices: Number(maxMonthlyInvoices),
        maxStorageMb: Number(maxStorageMb),
      });
      toast.success("Workspace limits saved.");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update limits.");
    } finally {
      setBusy(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    setBusy("del");
    try {
      if (confirmDelete.kind === "field") {
        await deleteCustomFieldAction({ tenantId, id: confirmDelete.id });
      } else if (confirmDelete.kind === "webhook") {
        await deleteTenantWebhookAction({ tenantId, id: confirmDelete.id });
      } else if (confirmDelete.kind === "portal") {
        await revokePortalAccessAction({ tenantId, id: confirmDelete.id });
      } else {
        await deleteTenantDomainAction({ tenantId, id: confirmDelete.id });
      }
      toast.success(`Removed "${confirmDelete.label}".`);
      setConfirmDelete(null);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setBusy(null);
    }
  };

  const handleCreatePortalLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!plPartyId) {
      toast.error("Select a party to scope this portal login.");
      return;
    }
    setBusy("portal");
    try {
      const res = await createPortalAccessAction({
        tenantId,
        partyId: plPartyId,
        displayName: plName.trim(),
        email: plEmail.trim(),
        password: plPassword,
        canViewBilling: plBilling,
        canViewInventory: plInventory,
        canViewUnits: plUnits,
        canViewLogistics: plLogistics,
      });
      toast.success(`Portal account created for ${res.email}.`);
      setPlName("");
      setPlEmail("");
      setPlPassword("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create portal login.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <Card className="border-teal-200 bg-teal-50/40">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Signed Blueprint Export</CardTitle>
            <CardDescription>
              Download this workspace&rsquo;s settings, wording, custom fields, and limits as a signed JSON backup.
            </CardDescription>
          </div>
          <Button type="button" variant="outline" disabled={busy === "export"} onClick={handleExportBlueprint}>
            <Download className="h-4 w-4 text-teal-700" aria-hidden="true" />
            {busy === "export" ? "Signing..." : "Export Signed Blueprint"}
          </Button>
        </CardHeader>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Gauge className="h-5 w-5 text-teal-700" aria-hidden="true" /> Workspace Limits (Quotas)
            </CardTitle>
            <CardDescription>Monthly invoice and storage limits are enforced automatically.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveQuotas} className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="q-users">Max Users</Label>
                <Input id="q-users" type="number" min="1" max="10000" required value={maxUsers} onChange={(e) => setMaxUsers(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="q-branches">Max Branches</Label>
                <Input id="q-branches" type="number" min="1" max="1000" required value={maxBranches} onChange={(e) => setMaxBranches(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="q-invoices">Bills / Month</Label>
                <Input id="q-invoices" type="number" min="10" max="10000000" required value={maxMonthlyInvoices} onChange={(e) => setMaxMonthlyInvoices(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="q-storage">File Storage (MB)</Label>
                <Input id="q-storage" type="number" min="10" max="1000000" required value={maxStorageMb} onChange={(e) => setMaxStorageMb(e.target.value)} />
              </div>
              <div className="col-span-2">
                <Button type="submit" disabled={busy === "quotas"}>Save Limits</Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Globe className="h-5 w-5 text-teal-700" aria-hidden="true" /> Custom Domains
            </CardTitle>
            <CardDescription>Map a business domain (for example, <code className="font-mono">billing.company.com</code>).</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <form onSubmit={handleAddDomain} className="flex gap-2">
              <Input
                aria-label="Custom domain hostname"
                placeholder="billing.yourcompany.com"
                value={domainInput}
                onChange={(e) => setDomainInput(e.target.value)}
                required
              />
              <Button type="submit" disabled={busy === "domain"}>Add</Button>
            </form>
            {domains.length === 0 ? (
              <p className="text-sm text-slate-600">No custom domains connected yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {domains.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                    <span className="min-w-0 truncate font-mono text-xs">{d.domain}</span>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge variant={d.verifiedAt ? "success" : "warning"}>{d.verifiedAt ? "Verified" : "Pending DNS"}</Badge>
                      {!d.verifiedAt && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy === `verify-${d.id}`}
                          onClick={async () => {
                            setBusy(`verify-${d.id}`);
                            try {
                              await verifyTenantDomainAction({ tenantId, id: d.id });
                              toast.success(`${d.domain} marked verified.`);
                              router.refresh();
                            } catch (err) {
                              toast.error(err instanceof Error ? err.message : "Could not verify domain.");
                            } finally {
                              setBusy(null);
                            }
                          }}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Verify
                        </Button>
                      )}
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Remove ${d.domain}`}
                        onClick={() => setConfirmDelete({ kind: "domain", id: d.id, label: d.domain })}
                      >
                        <Trash2 className="h-4 w-4 text-red-600" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ListPlus className="h-5 w-5 text-teal-700" aria-hidden="true" /> Custom Fields
          </CardTitle>
          <CardDescription>Add extra fields validated strictly at save time without modifying database tables.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handleAddField} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="space-y-1">
              <Label htmlFor="cf-entity">Record Type</Label>
              <Select id="cf-entity" value={cfEntity} onChange={(e) => setCfEntity(e.target.value as typeof cfEntity)}>
                <option value="party">Customer / Party</option>
                <option value="catalog_item">Catalog Item</option>
                <option value="invoice">Invoice</option>
                <option value="lr">LR / Bilty</option>
                <option value="unit">Unit / Seat / Plot</option>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="cf-key">Field Key</Label>
              <Input id="cf-key" required pattern="[a-z][a-z0-9_]{1,47}" title="Lowercase letters, digits, and underscores (2-48 chars)" placeholder="broker_code" value={cfKey} onChange={(e) => setCfKey(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="cf-label">Display Label</Label>
              <Input id="cf-label" required placeholder="Broker Code" value={cfLabel} onChange={(e) => setCfLabel(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="cf-type">Type</Label>
              <Select id="cf-type" value={cfType} onChange={(e) => setCfType(e.target.value as typeof cfType)}>
                <option value="text">Text</option>
                <option value="number">Number</option>
                <option value="date">Date</option>
                <option value="select">Dropdown</option>
                <option value="boolean">Yes / No</option>
              </Select>
            </div>
            <div className="flex items-end gap-2">
              <label className="flex items-center gap-1.5 text-xs text-slate-700 pb-2.5 cursor-pointer">
                <input type="checkbox" checked={cfRequired} onChange={(e) => setCfRequired(e.target.checked)} className="h-4 w-4 accent-teal-700" />
                Required
              </label>
              <Button type="submit" disabled={busy === "cf"} className="flex-1">Add</Button>
            </div>
            {cfType === "select" && (
              <div className="space-y-1 sm:col-span-2 lg:col-span-5">
                <Label htmlFor="cf-opts">Dropdown Options (comma-separated)</Label>
                <Input id="cf-opts" placeholder="Retail, Wholesale, Distributor" value={cfOptions} onChange={(e) => setCfOptions(e.target.value)} />
              </div>
            )}
          </form>

          {customFields.length === 0 ? (
            <EmptyState icon={ListPlus} title="No custom fields yet" description="Add extra fields above if this business tracks custom tags, codes, or dates." className="py-6" />
          ) : (
            <Table>
              <TableHeader><TableRow><TableHead>Record</TableHead><TableHead>Key</TableHead><TableHead>Label</TableHead><TableHead>Type</TableHead><TableHead>Required</TableHead><TableHead className="text-right">Remove</TableHead></TableRow></TableHeader>
              <TableBody>
                {customFields.map((f) => (
                  <TableRow key={f.id}>
                    <TableCell><Badge variant="secondary">{f.entityType}</Badge></TableCell>
                    <TableCell className="font-mono text-xs">{f.fieldKey}</TableCell>
                    <TableCell>{f.label}</TableCell>
                    <TableCell className="text-xs">{f.fieldType}</TableCell>
                    <TableCell>{f.required ? "Yes" : "No"}</TableCell>
                    <TableCell className="text-right">
                      <Button size="icon" variant="ghost" aria-label={`Delete field ${f.fieldKey}`} onClick={() => setConfirmDelete({ kind: "field", id: f.id, label: f.label })}>
                        <Trash2 className="h-4 w-4 text-red-600" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Webhook className="h-5 w-5 text-teal-700" aria-hidden="true" /> Outbound Webhooks
            </CardTitle>
            <CardDescription>
              Sends signed <code className="font-mono">X-OBAF-Sig-PQC</code> events to external apps with SSRF blocking & DNS pinning.
            </CardDescription>
          </div>
          {webhooks.length > 0 && (
            <Button size="sm" variant="outline" disabled={busy === "wh-test"} onClick={handleTestWebhooks}>
              <Send className="h-3.5 w-3.5" aria-hidden="true" /> Send Test Ping
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handleAddWebhook} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="wh-name">Name</Label>
              <Input id="wh-name" required minLength={2} maxLength={120} placeholder="ERP Sync" value={whName} onChange={(e) => setWhName(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="wh-url">HTTPS Endpoint URL</Label>
              <Input id="wh-url" type="url" required placeholder="https://example.com/webhooks/obaf" value={whUrl} onChange={(e) => setWhUrl(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="wh-secret">Signing Secret (min 12 chars)</Label>
              <Input id="wh-secret" type="password" required minLength={12} placeholder="Stored encrypted" value={whSecret} onChange={(e) => setWhSecret(e.target.value)} />
            </div>
            <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-3">
              <fieldset className="flex flex-wrap items-center gap-3">
                <legend className="mb-1 w-full text-xs font-medium text-slate-700">Events to send</legend>
                {WEBHOOK_EVENTS.map((ev) => (
                  <label key={ev} className="flex items-center gap-1.5 text-xs font-mono text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={whEvents.includes(ev)}
                      onChange={() =>
                        setWhEvents((prev) =>
                          prev.includes(ev) ? prev.filter((x) => x !== ev) : [...prev, ev],
                        )
                      }
                      className="h-4 w-4 accent-teal-700"
                    />
                    {ev}
                  </label>
                ))}
              </fieldset>
              <Button type="submit" size="sm" disabled={busy === "wh"} className="ml-auto">Add Webhook</Button>
            </div>
          </form>

          {webhooks.length === 0 ? (
            <EmptyState icon={Webhook} title="No webhooks registered" description="Connect external accounting or ERP tools above to receive signed event alerts." className="py-6" />
          ) : (
            <Table>
              <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Endpoint</TableHead><TableHead>Events</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
              <TableBody>
                {webhooks.map((w) => (
                  <TableRow key={w.id}>
                    <TableCell className="font-medium">{w.name}</TableCell>
                    <TableCell className="max-w-xs truncate font-mono text-xs">{w.url}</TableCell>
                    <TableCell className="text-xs font-mono">{w.eventsJson.join(", ")}</TableCell>
                    <TableCell><Badge variant={w.active ? "success" : "secondary"}>{w.active ? "Active" : "Paused"}</Badge></TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy === `wh-${w.id}`}
                          onClick={async () => {
                            setBusy(`wh-${w.id}`);
                            try {
                              await toggleTenantWebhookAction({ tenantId, id: w.id, active: !w.active });
                              toast.success(w.active ? `Paused ${w.name}.` : `Resumed ${w.name}.`);
                              router.refresh();
                            } catch (err) {
                              toast.error(err instanceof Error ? err.message : "Could not update webhook.");
                            } finally {
                              setBusy(null);
                            }
                          }}
                        >
                          {w.active ? "Pause" : "Resume"}
                        </Button>
                        <Button size="icon" variant="ghost" aria-label={`Delete webhook ${w.name}`} onClick={() => setConfirmDelete({ kind: "webhook", id: w.id, label: w.name })}>
                          <Trash2 className="h-4 w-4 text-red-600" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}

          {deliveries.length > 0 && (
            <div className="pt-2">
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600">Recent Delivery History</h4>
              <Table>
                <TableHeader><TableRow><TableHead>Event</TableHead><TableHead>Status</TableHead><TableHead>HTTP</TableHead><TableHead>Detail</TableHead><TableHead>Time</TableHead></TableRow></TableHeader>
                <TableBody>
                  {deliveries.map((d) => (
                    <TableRow key={d.id}>
                      <TableCell className="font-mono text-xs">{d.eventType}</TableCell>
                      <TableCell><Badge variant={d.status === "DELIVERED" ? "success" : "danger"}>{d.status}</Badge></TableCell>
                      <TableCell className="font-mono text-xs">{d.statusCode ?? "—"}</TableCell>
                      <TableCell className="text-xs text-slate-600">{d.error ?? "OK"}</TableCell>
                      <TableCell className="text-xs text-slate-500">{formatDateTime(d.createdAt)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <UserPlus className="h-5 w-5 text-teal-700" aria-hidden="true" /> Client Portal Access
          </CardTitle>
          <CardDescription>
            Create party-scoped logins (<code className="font-mono">portal_client</code>) so buyers or Brand Principals see only their own bills, stock, bookings, or shipments.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handleCreatePortalLink} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <Label htmlFor="pl-party">Linked Party</Label>
              <Select id="pl-party" required value={plPartyId} onChange={(e) => setPlPartyId(e.target.value)}>
                <option value="">Select party</option>
                {parties.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="pl-name">Contact Name</Label>
              <Input id="pl-name" required minLength={2} maxLength={140} placeholder="Buyer contact" value={plName} onChange={(e) => setPlName(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pl-email">Login Email</Label>
              <Input id="pl-email" type="email" required maxLength={190} placeholder="buyer@partner.com" value={plEmail} onChange={(e) => setPlEmail(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pl-pass">Temp Password (min 12 chars)</Label>
              <Input id="pl-pass" type="password" required minLength={12} maxLength={128} placeholder="At least 12 characters" value={plPassword} onChange={(e) => setPlPassword(e.target.value)} />
            </div>
            <div className="flex flex-wrap items-center gap-4 sm:col-span-2 lg:col-span-4 text-xs text-slate-700">
              <label className="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={plBilling} onChange={(e) => setPlBilling(e.target.checked)} className="h-4 w-4 accent-teal-700" /> Bills &amp; PDFs</label>
              <label className="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={plInventory} onChange={(e) => setPlInventory(e.target.checked)} className="h-4 w-4 accent-teal-700" /> Brand Stock</label>
              <label className="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={plUnits} onChange={(e) => setPlUnits(e.target.checked)} className="h-4 w-4 accent-teal-700" /> Units / Plots</label>
              <label className="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={plLogistics} onChange={(e) => setPlLogistics(e.target.checked)} className="h-4 w-4 accent-teal-700" /> Shipments / LR</label>
              <Button type="submit" size="sm" disabled={busy === "portal" || parties.length === 0} className="ml-auto">
                {busy === "portal" ? "Creating..." : "Create Portal Login"}
              </Button>
            </div>
          </form>

          {portalLinks.length === 0 ? (
            <EmptyState icon={UserPlus} title="No portal logins yet" description="Add a party-scoped portal account above (requires at least one customer/party in this workspace)." className="py-6" />
          ) : (
            <Table>
              <TableHeader><TableRow><TableHead>Contact</TableHead><TableHead>Email</TableHead><TableHead>Party Scope</TableHead><TableHead>Permissions</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
              <TableBody>
                {portalLinks.map((pl) => (
                  <TableRow key={pl.id}>
                    <TableCell className="font-medium">{pl.displayName}</TableCell>
                    <TableCell className="font-mono text-xs">{pl.email}</TableCell>
                    <TableCell className="text-xs">{pl.partyName}</TableCell>
                    <TableCell className="text-xs text-slate-600">
                      {[
                        pl.canViewBilling && "Bills",
                        pl.canViewInventory && "Stock",
                        pl.canViewUnits && "Units",
                        pl.canViewLogistics && "LRs",
                      ]
                        .filter(Boolean)
                        .join(", ") || "None"}
                    </TableCell>
                    <TableCell><Badge variant={pl.active ? "success" : "secondary"}>{pl.active ? "Active" : "Paused"}</Badge></TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy === `pl-${pl.id}`}
                          onClick={async () => {
                            setBusy(`pl-${pl.id}`);
                            try {
                              await togglePortalAccessAction({ tenantId, id: pl.id, active: !pl.active });
                              toast.success(pl.active ? `Paused ${pl.displayName}.` : `Resumed ${pl.displayName}.`);
                              router.refresh();
                            } catch (err) {
                              toast.error(err instanceof Error ? err.message : "Could not update portal login.");
                            } finally {
                              setBusy(null);
                            }
                          }}
                        >
                          {pl.active ? "Pause" : "Resume"}
                        </Button>
                        <Button size="icon" variant="ghost" aria-label={`Revoke portal access for ${pl.displayName}`} onClick={() => setConfirmDelete({ kind: "portal", id: pl.id, label: pl.displayName })}>
                          <Trash2 className="h-4 w-4 text-red-600" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title={`Remove "${confirmDelete?.label ?? ""}"?`}
        description="This action takes effect immediately and is recorded in the audit log."
        confirmLabel="Yes, Remove"
        destructive
        busy={busy === "del"}
        onCancel={() => setConfirmDelete(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
