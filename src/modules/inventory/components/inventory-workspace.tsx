"use client";

import React, { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Boxes,
  Download,
  Hammer,
  Upload,
  Warehouse,
} from "lucide-react";
import {
  createGodownAction,
  importCatalogCsvAction,
  logHamaliAction,
  recordGrnInwardAction,
  recordOutwardDispatchAction,
} from "@/modules/inventory/actions";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/card";
import { Input, Label, Select, Textarea } from "@/components/ui/fields";
import { EmptyState, InlineHint, SearchInput, TabBar, useFocusTrap } from "@/components/ui/ux";
import { formatINR } from "@/lib/decimal";
import { formatDateShort } from "@/lib/utils";

type InventoryProps = {
  initialTab?: "stock" | "grn" | "movements" | "hamali" | "godowns" | "import";
  expiryAlertDays: number;
  enableHamaliRentLogs?: boolean;
  serverNowMs: number;
  godowns: Array<{ id: string; code: string; name: string; city: string | null; capacityPallets: number }>;
  batches: Array<{
    id: string;
    itemId: string;
    itemName: string;
    sku: string;
    unit: string;
    godownName: string;
    batchNumber: string;
    expiryDate: Date | string | null;
    qtyAvailable: string;
    unitCost: string;
    mrp: string;
  }>;
  movements: Array<{
    id: string;
    movementType: string;
    refNumber: string;
    itemName: string;
    qtyDelta: string;
    balanceAfter: string;
    notes: string | null;
    createdAt: Date | string;
  }>;
  hamaliLogs: Array<{ id: string; workType: string; bagsOrPallets: string; rate: string; amount: string; logDate: Date | string; notes: string | null }>;
  items: Array<{ id: string; name: string; sku: string }>;
  parties?: Array<{ id: string; name: string }>;
};

export function InventoryWorkspace({
  initialTab = "stock",
  expiryAlertDays,
  enableHamaliRentLogs = true,
  serverNowMs,
  godowns,
  batches,
  movements,
  hamaliLogs,
  items,
  parties = [],
}: InventoryProps) {
  const router = useRouter();
  const [tab, setTab] = useState<"stock" | "grn" | "movements" | "hamali" | "godowns" | "import">(initialTab);
  const [prevInitialTab, setPrevInitialTab] = useState(initialTab);
  if (initialTab !== prevInitialTab) {
    setPrevInitialTab(initialTab);
    setTab(initialTab);
  }
  const [busy, setBusy] = useState(false);

  const [stockSearch, setStockSearch] = useState("");
  const [expiryOnly, setExpiryOnly] = useState(false);

  const [gCode, setGCode] = useState("");
  const [gName, setGName] = useState("");
  const [gCity, setGCity] = useState("Nagpur");

  const [itemId, setItemId] = useState(items[0]?.id ?? "");
  const [godownId, setGodownId] = useState(godowns[0]?.id ?? "");
  const [grnPartyId, setGrnPartyId] = useState("");
  const [batchNo, setBatchNo] = useState("");
  const [expiry, setExpiry] = useState("");
  const [qty, setQty] = useState("100");
  const [cost, setCost] = useState("120");
  const [dispatchTarget, setDispatchTarget] = useState<{ id: string; label: string; max: string } | null>(null);
  const [dispatchQty, setDispatchQty] = useState("1");
  const [dispatchNotes, setDispatchNotes] = useState("");

  const [hType, setHType] = useState<"LOADING" | "UNLOADING" | "STACKING" | "PALLET_RENT">("UNLOADING");
  const [hQty, setHQty] = useState("50");
  const [hRate, setHRate] = useState("12");

  const [csvText, setCsvText] = useState("");
  const csvFileInputRef = useRef<HTMLInputElement>(null);
  const dispatchDialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(Boolean(dispatchTarget), dispatchDialogRef, () => setDispatchTarget(null), undefined, !busy);

  const now = serverNowMs;
  const expiringCount = batches.filter((b) => {
    if (!b.expiryDate) return false;
    const diffDays = (new Date(b.expiryDate).getTime() - now) / 86_400_000;
    return diffDays <= expiryAlertDays;
  }).length;

  const filteredBatches = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    return batches.filter((b) => {
      if (expiryOnly) {
        if (!b.expiryDate) return false;
        const diffDays = (new Date(b.expiryDate).getTime() - now) / 86_400_000;
        if (diffDays > expiryAlertDays) return false;
      }
      if (!q) return true;
      return (
        b.itemName.toLowerCase().includes(q) ||
        b.sku.toLowerCase().includes(q) ||
        b.batchNumber.toLowerCase().includes(q) ||
        b.godownName.toLowerCase().includes(q)
      );
    });
  }, [batches, stockSearch, expiryOnly, now, expiryAlertDays]);

  const hamaliEstimate = (Number(hQty) || 0) * (Number(hRate) || 0);

  const handleDownloadSampleCsv = () => {
    const sample = "sku,name,unit,hsn,salePrice,taxRate\nSAMPLE-001,Sample Box Item,BOX,3004,240,12\n";
    const blob = new Blob([sample], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "obaf-sample-catalog.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleGrn = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await recordGrnInwardAction({
        itemId,
        godownId,
        partyId: grnPartyId || null,
        batchNumber: batchNo.trim(),
        expiryDate: expiry,
        qty: Number(qty),
        unitCost: Number(cost),
      });
      toast.success(`Stock received (${res.grnNo}). New balance: ${res.balanceAfter}`);
      setBatchNo("");
      setGrnPartyId("");
      setTab("stock");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not record inward stock.");
    } finally {
      setBusy(false);
    }
  };

  const handleDispatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dispatchTarget) return;
    setBusy(true);
    try {
      const res = await recordOutwardDispatchAction({
        batchId: dispatchTarget.id,
        qty: Number(dispatchQty),
        notes: dispatchNotes.trim() || `Manual dispatch (${dispatchQty})`,
      });
      toast.success(`Dispatched ${dispatchQty} unit(s). Remaining: ${res.balanceAfter}`);
      setDispatchTarget(null);
      setDispatchQty("1");
      setDispatchNotes("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not dispatch stock.");
    } finally {
      setBusy(false);
    }
  };

  const handleAddGodown = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await createGodownAction({ code: gCode.trim(), name: gName.trim(), city: gCity.trim() });
      toast.success("Godown added and selected.");
      setGodownId(res.id);
      setGCode("");
      setGName("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add godown.");
    } finally {
      setBusy(false);
    }
  };

  const handleHamali = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await logHamaliAction({ godownId, workType: hType, bagsOrPallets: Number(hQty), rate: Number(hRate) });
      toast.success(`Saved ${hType.toLowerCase()} entry for ${formatINR(res.amount)}.`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save labour entry.");
    } finally {
      setBusy(false);
    }
  };

  const handleCsvImport = async () => {
    setBusy(true);
    try {
      const res = await importCatalogCsvAction(csvText);
      if (res.skipped > 0) {
        toast.warning(`Added ${res.imported} item(s). Skipped ${res.skipped} invalid row(s)${res.errors[0] ? `: ${res.errors[0]}` : "."}`);
      } else {
        toast.success(`Added ${res.imported} item(s) to your catalog.`);
      }
      setCsvText("");
      if (csvFileInputRef.current) csvFileInputRef.current.value = "";
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not read CSV rows. Check the column names.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Inventory & Godown Operations</h1>
          <p className="mt-1 text-sm text-slate-600">
            Oldest-expiry stock goes out first automatically when you finalize bills.
          </p>
        </div>
        <TabBar
          ariaLabel="Inventory sections"
          active={tab}
          onChange={setTab}
          tabs={[
            { key: "stock", label: "Batches", badge: batches.length },
            { key: "grn", label: "GRN Inward", icon: ArrowDownToLine },
            { key: "movements", label: "History", badge: movements.length },
            ...(enableHamaliRentLogs ? [{ key: "hamali" as const, label: "Hamali", icon: Hammer }] : []),
            { key: "godowns", label: "Godowns", icon: Warehouse, badge: godowns.length },
            { key: "import", label: "CSV Import", icon: Upload },
          ]}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card><CardHeader className="pb-4"><CardDescription>Active Godowns</CardDescription><CardTitle className="text-2xl">{godowns.length}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-4"><CardDescription>Stock Batches</CardDescription><CardTitle className="text-2xl">{batches.length}</CardTitle></CardHeader></Card>
        <Card className={expiringCount > 0 ? "border-amber-300 bg-amber-50/50" : ""}>
          <button
            type="button"
            onClick={() => {
              setTab("stock");
              setExpiryOnly((prev) => !prev);
            }}
            className="w-full text-left cursor-pointer"
          >
            <CardHeader className="pb-4">
              <div className="text-sm text-slate-600">Expiring within {expiryAlertDays} days</div>
              <div className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-amber-800">
                {expiringCount > 0 && <AlertTriangle className="h-5 w-5" aria-hidden="true" />} {expiringCount}
                <span className="ml-auto text-xs font-medium text-amber-900 underline-offset-2 hover:underline">
                  {expiryOnly ? "Show all" : "Filter"}
                </span>
              </div>
            </CardHeader>
          </button>
        </Card>
      </div>

      {tab === "stock" && (
        <Card>
          <div className="flex flex-col gap-2.5 border-b border-slate-100 p-4 sm:flex-row sm:items-center">
            <SearchInput
              value={stockSearch}
              onChange={setStockSearch}
              placeholder="Search by item name, code, batch, or godown..."
              label="Search stock batches"
            />
            <label className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={expiryOnly}
                onChange={(e) => setExpiryOnly(e.target.checked)}
                className="h-4 w-4 accent-amber-600"
              />
              Expiring soon only
            </label>
          </div>
          <CardContent className="p-0">
            {filteredBatches.length === 0 ? (
              <EmptyState
                icon={Boxes}
                title={batches.length === 0 ? "No stock added yet" : "No matching batches"}
                description={
                  batches.length === 0
                    ? "Record a GRN inward entry to start tracking batches and expiry dates."
                    : "Clear your search or uncheck the expiry filter."
                }
                actionLabel={batches.length === 0 ? "Record GRN Inward" : "Reset Filters"}
                onAction={() => {
                  if (batches.length === 0) setTab("grn");
                  else {
                    setStockSearch("");
                    setExpiryOnly(false);
                  }
                }}
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Item</TableHead>
                    <TableHead>Godown</TableHead>
                    <TableHead>Batch</TableHead>
                    <TableHead>Expiry</TableHead>
                    <TableHead>Available</TableHead>
                    <TableHead>Unit Cost</TableHead>
                    <TableHead className="text-right">Quick Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredBatches.map((b) => {
                    const daysLeft = b.expiryDate ? Math.ceil((new Date(b.expiryDate).getTime() - now) / 86_400_000) : null;
                    const nearExpiry = daysLeft !== null && daysLeft <= expiryAlertDays;
                    return (
                      <TableRow key={b.id}>
                        <TableCell>
                          <div className="font-medium">{b.itemName}</div>
                          <div className="font-mono text-xs text-slate-500">{b.sku}</div>
                        </TableCell>
                        <TableCell>{b.godownName}</TableCell>
                        <TableCell className="font-mono text-xs">{b.batchNumber}</TableCell>
                        <TableCell>
                          {b.expiryDate ? (
                            <Badge variant={nearExpiry ? "warning" : "secondary"}>
                              {formatDateShort(b.expiryDate)} {nearExpiry ? `(${daysLeft! < 0 ? "Expired" : `${daysLeft}d left`})` : ""}
                            </Badge>
                          ) : "No expiry"}
                        </TableCell>
                        <TableCell className="font-semibold font-mono">{b.qtyAvailable} {b.unit}</TableCell>
                        <TableCell>{formatINR(b.unitCost)}</TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy || Number(b.qtyAvailable) <= 0}
                            onClick={() => {
                              setDispatchTarget({
                                id: b.id,
                                label: `${b.itemName} (${b.batchNumber})`,
                                max: b.qtyAvailable,
                              });
                              setDispatchQty("1");
                              setDispatchNotes("");
                            }}
                          >
                            <ArrowUpFromLine className="h-3.5 w-3.5" aria-hidden="true" /> Dispatch
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}

      {tab === "grn" && (
        <Card>
          <CardHeader>
            <CardTitle>Record GRN Inward</CardTitle>
            <CardDescription>Use this whenever new goods arrive at a godown.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {(items.length === 0 || godowns.length === 0) && (
              <InlineHint tone="warning">
                {godowns.length === 0 && "First add a godown in the Godowns tab. "}
                {items.length === 0 && "First add at least one item in Billing → Catalog or CSV Import."}
              </InlineHint>
            )}
            <form onSubmit={handleGrn} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="grn-item">Item <span className="text-red-600">*</span></Label>
                <Select id="grn-item" value={itemId} onChange={(e) => setItemId(e.target.value)} required>
                  <option value="">Select item</option>
                  {items.map((it) => <option key={it.id} value={it.id}>{it.sku} — {it.name}</option>)}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="grn-godown">Godown <span className="text-red-600">*</span></Label>
                <Select id="grn-godown" value={godownId} onChange={(e) => setGodownId(e.target.value)} required>
                  <option value="">Select godown</option>
                  {godowns.map((g) => <option key={g.id} value={g.id}>{g.code} — {g.name}</option>)}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="grn-party">Brand Principal / Owner (optional)</Label>
                <Select id="grn-party" value={grnPartyId} onChange={(e) => setGrnPartyId(e.target.value)}>
                  <option value="">Own stock (not party-scoped)</option>
                  {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </Select>
              </div>
              <div className="space-y-1.5"><Label htmlFor="grn-batch">Batch Number <span className="text-red-600">*</span></Label><Input id="grn-batch" required value={batchNo} onChange={(e) => setBatchNo(e.target.value)} placeholder="BATCH-2026-A" /></div>
              <div className="space-y-1.5"><Label htmlFor="grn-expiry">Expiry Date (optional)</Label><Input id="grn-expiry" type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} /></div>
              <div className="space-y-1.5"><Label htmlFor="grn-qty">Quantity Received <span className="text-red-600">*</span></Label><Input id="grn-qty" type="number" step="0.0001" min="0.0001" required value={qty} onChange={(e) => setQty(e.target.value)} /></div>
              <div className="space-y-1.5"><Label htmlFor="grn-cost">Cost per Unit (₹)</Label><Input id="grn-cost" type="number" step="0.01" min="0" value={cost} onChange={(e) => setCost(e.target.value)} /></div>
              <div className="sm:col-span-2 lg:col-span-3">
                <Button type="submit" size="lg" disabled={busy || !itemId || !godownId}>
                  {busy ? "Saving..." : "Record GRN"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {tab === "movements" && (
        <Card>
          <CardContent className="p-0">
            {movements.length === 0 ? (
              <EmptyState
                icon={ArrowDownToLine}
                title="No stock movement yet"
                description="Every inward GRN, manual dispatch, and invoice deduction is logged here automatically."
              />
            ) : (
              <Table>
                <TableHeader><TableRow><TableHead>Action</TableHead><TableHead>Ref</TableHead><TableHead>Item</TableHead><TableHead>Change</TableHead><TableHead>New Balance</TableHead><TableHead>Date</TableHead></TableRow></TableHeader>
                <TableBody>
                  {movements.map((m) => (
                    <TableRow key={m.id}>
                      <TableCell><Badge variant={m.movementType === "GRN_IN" ? "success" : "info"}>{m.movementType}</Badge></TableCell>
                      <TableCell className="font-mono text-xs">{m.refNumber}</TableCell>
                      <TableCell className="font-medium">{m.itemName}</TableCell>
                      <TableCell className="font-mono font-semibold">{m.qtyDelta}</TableCell>
                      <TableCell className="font-mono">{m.balanceAfter}</TableCell>
                      <TableCell className="text-xs text-slate-600">{formatDateShort(m.createdAt)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}

      {tab === "hamali" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>Log Hamali / Pallet Rent</CardTitle>
              <CardDescription>Track loading, unloading, stacking, or storage charges.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {godowns.length === 0 && (
                <InlineHint tone="warning">
                  Add a godown in the Godowns tab first before logging hamali or pallet rent.
                </InlineHint>
              )}
              <form onSubmit={handleHamali} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="hamali-godown">Godown</Label>
                  <Select id="hamali-godown" value={godownId} onChange={(e) => setGodownId(e.target.value)} required>
                    {godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="hamali-type">Work Type</Label>
                  <Select id="hamali-type" value={hType} onChange={(e) => setHType(e.target.value as typeof hType)}>
                    <option value="UNLOADING">Unloading</option>
                    <option value="LOADING">Loading</option>
                    <option value="STACKING">Stacking</option>
                    <option value="PALLET_RENT">Pallet Space Rent</option>
                  </Select>
                </div>
                <div className="space-y-1.5"><Label htmlFor="hamali-qty">Bags / Pallets</Label><Input id="hamali-qty" type="number" step="0.01" min="0.01" value={hQty} onChange={(e) => setHQty(e.target.value)} /></div>
                <div className="space-y-1.5"><Label htmlFor="hamali-rate">Rate (₹)</Label><Input id="hamali-rate" type="number" step="0.01" min="0" value={hRate} onChange={(e) => setHRate(e.target.value)} /></div>
                <div className="rounded-lg bg-slate-100 px-3 py-2 text-sm flex justify-between">
                  <span className="text-slate-600">Estimated Total</span>
                  <span className="font-bold text-slate-900">{formatINR(hamaliEstimate)}</span>
                </div>
                <Button type="submit" className="w-full" disabled={busy || !godownId}>Save Entry</Button>
              </form>
            </CardContent>
          </Card>
          <Card className="lg:col-span-2">
            <CardContent className="p-0">
              {hamaliLogs.length === 0 ? (
                <EmptyState
                  icon={Hammer}
                  title="No labour entries yet"
                  description="Record loading, unloading, or pallet rent on the left."
                />
              ) : (
                <Table>
                  <TableHeader><TableRow><TableHead>Work</TableHead><TableHead>Qty</TableHead><TableHead>Rate</TableHead><TableHead>Amount</TableHead><TableHead>Date</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {hamaliLogs.map((h) => (
                      <TableRow key={h.id}>
                        <TableCell><Badge variant="secondary">{h.workType}</Badge></TableCell>
                        <TableCell className="font-mono">{h.bagsOrPallets}</TableCell>
                        <TableCell>{formatINR(h.rate)}</TableCell>
                        <TableCell className="font-semibold">{formatINR(h.amount)}</TableCell>
                        <TableCell className="text-xs text-slate-600">{formatDateShort(h.logDate)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "godowns" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>Add Godown</CardTitle>
              <CardDescription>Create each warehouse, depot, or shop storage room.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleAddGodown} className="space-y-3">
                <div className="space-y-1.5"><Label htmlFor="g-code">Short Code <span className="text-red-600">*</span></Label><Input id="g-code" required value={gCode} onChange={(e) => setGCode(e.target.value)} placeholder="GDN-NGP-2" /></div>
                <div className="space-y-1.5"><Label htmlFor="g-name">Godown Name <span className="text-red-600">*</span></Label><Input id="g-name" required value={gName} onChange={(e) => setGName(e.target.value)} placeholder="MIDC Hingna Depot" /></div>
                <div className="space-y-1.5"><Label htmlFor="g-city">City</Label><Input id="g-city" value={gCity} onChange={(e) => setGCity(e.target.value)} /></div>
                <Button type="submit" className="w-full" disabled={busy}>Create Godown</Button>
              </form>
            </CardContent>
          </Card>
          <Card className="lg:col-span-2">
            <CardContent className="p-0">
              {godowns.length === 0 ? (
                <EmptyState
                  icon={Warehouse}
                  title="No godowns yet"
                  description="Add your first storage location on the left before recording stock."
                />
              ) : (
                <Table>
                  <TableHeader><TableRow><TableHead>Code</TableHead><TableHead>Name</TableHead><TableHead>City</TableHead><TableHead>Capacity</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {godowns.map((g) => (
                      <TableRow key={g.id}>
                        <TableCell className="font-mono text-xs">{g.code}</TableCell>
                        <TableCell className="font-medium">{g.name}</TableCell>
                        <TableCell>{g.city ?? "—"}</TableCell>
                        <TableCell>{g.capacityPallets} pallets</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "import" && (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Bulk Upload Items (CSV)</CardTitle>
              <CardDescription>Upload up to 200 items at once from Excel/Google Sheets saved as CSV.</CardDescription>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={handleDownloadSampleCsv}>
              <Download className="h-4 w-4" aria-hidden="true" /> Sample CSV
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="csv-file">Choose CSV file (max 512 KB)</Label>
              <Input
                ref={csvFileInputRef}
                id="csv-file"
                type="file"
                accept=".csv,text/csv"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  if (file.size > 512_000) {
                    toast.error("Please choose a CSV file smaller than 512 KB.");
                    return;
                  }
                  setCsvText(await file.text());
                  toast.info(`Loaded "${file.name}". Click Import Catalog to save.`);
                }}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="csv-text">Or paste CSV rows</Label>
              <Textarea
                id="csv-text"
                rows={6}
                className="font-mono text-xs"
                placeholder={"sku,name,unit,hsn,salePrice,taxRate\nPHARMA-001,Amoxicillin 500mg,BOX,3004,240,12"}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
              />
            </div>
            <Button onClick={handleCsvImport} disabled={busy || !csvText.trim()}>
              <Upload className="h-4 w-4" aria-hidden="true" /> {busy ? "Importing..." : "Import Catalog"}
            </Button>
          </CardContent>
        </Card>
      )}

      {dispatchTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="dispatch-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div ref={dispatchDialogRef} className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl">
            <h2 id="dispatch-dialog-title" className="text-base font-semibold text-slate-900">
              Dispatch Stock — {dispatchTarget.label}
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Available in batch: <span className="font-mono font-semibold">{dispatchTarget.max}</span>
            </p>
            <form onSubmit={handleDispatchSubmit} className="mt-4 space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="dispatch-qty">Quantity to Dispatch</Label>
                <Input
                  id="dispatch-qty"
                  type="number"
                  step="0.0001"
                  min="0.0001"
                  required
                  value={dispatchQty}
                  onChange={(e) => setDispatchQty(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dispatch-notes">Notes / Challan Ref (optional)</Label>
                <Input
                  id="dispatch-notes"
                  maxLength={200}
                  placeholder="e.g., Sample dispatch or outward DC #42"
                  value={dispatchNotes}
                  onChange={(e) => setDispatchNotes(e.target.value)}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setDispatchTarget(null)} disabled={busy}>
                  Cancel
                </Button>
                <Button type="submit" disabled={busy}>
                  {busy ? "Dispatching..." : "Confirm Dispatch"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
