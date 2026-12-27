"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, ArrowDownToLine, ArrowUpFromLine, Upload, Warehouse, Hammer } from "lucide-react";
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
import { formatINR } from "@/lib/decimal";
import { formatDateShort } from "@/lib/utils";

type InventoryProps = {
  expiryAlertDays: number;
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
};

export function InventoryWorkspace({
  expiryAlertDays,
  godowns,
  batches,
  movements,
  hamaliLogs,
  items,
}: InventoryProps) {
  const router = useRouter();
  const [tab, setTab] = useState<"stock" | "grn" | "movements" | "hamali" | "godowns" | "import">("stock");
  const [busy, setBusy] = useState(false);

  const [gCode, setGCode] = useState("");
  const [gName, setGName] = useState("");
  const [gCity, setGCity] = useState("Nagpur");

  const [itemId, setItemId] = useState(items[0]?.id ?? "");
  const [godownId, setGodownId] = useState(godowns[0]?.id ?? "");
  const [batchNo, setBatchNo] = useState("");
  const [expiry, setExpiry] = useState("");
  const [qty, setQty] = useState("100");
  const [cost, setCost] = useState("120");

  const [hType, setHType] = useState<"LOADING" | "UNLOADING" | "STACKING" | "PALLET_RENT">("UNLOADING");
  const [hQty, setHQty] = useState("50");
  const [hRate, setHRate] = useState("12");

  const [csvText, setCsvText] = useState("sku,name,unit,hsn,salePrice,taxRate\nSKU-CSV-1,Sample CSV Item,BOX,3004,199,12");

  const [now] = useState(() => Date.now());
  const expiringCount = batches.filter((b) => {
    if (!b.expiryDate) return false;
    const diffDays = (new Date(b.expiryDate).getTime() - now) / 86_400_000;
    return diffDays <= expiryAlertDays;
  }).length;

  const handleGrn = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await recordGrnInwardAction({
        itemId,
        godownId,
        batchNumber: batchNo,
        expiryDate: expiry,
        qty: Number(qty),
        unitCost: Number(cost),
      });
      toast.success(`GRN ${res.grnNo} recorded (Balance: ${res.balanceAfter})`);
      setBatchNo("");
      setTab("stock");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "GRN failed");
    } finally {
      setBusy(false);
    }
  };

  const handleQuickDispatch = async (batchId: string) => {
    setBusy(true);
    try {
      const res = await recordOutwardDispatchAction({ batchId, qty: 1, notes: "Quick dispatch -1" });
      toast.success(`Dispatched 1 unit (Remaining: ${res.balanceAfter})`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Dispatch failed");
    } finally {
      setBusy(false);
    }
  };

  const handleAddGodown = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await createGodownAction({ code: gCode, name: gName, city: gCity });
      toast.success("Godown added.");
      setGCode("");
      setGName("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(false);
    }
  };

  const handleHamali = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await logHamaliAction({ godownId, workType: hType, bagsOrPallets: Number(hQty), rate: Number(hRate) });
      toast.success(`Logged ${hType} ₹${res.amount}`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(false);
    }
  };

  const handleCsvImport = async () => {
    setBusy(true);
    try {
      const res = await importCatalogCsvAction(csvText);
      toast.success(`Imported ${res.imported} catalog SKUs safely.`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "CSV import failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Inventory & Godown Operations</h1>
          <p className="text-sm text-slate-500">
            FEFO batch/expiry tracking, row-locked atomic deduction from finalized invoices, hamali logs & CSV import.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={tab === "stock" ? "default" : "outline"} onClick={() => setTab("stock")}>Batches</Button>
          <Button size="sm" variant={tab === "grn" ? "default" : "outline"} onClick={() => setTab("grn")}><ArrowDownToLine className="h-3.5 w-3.5" /> GRN Inward</Button>
          <Button size="sm" variant={tab === "movements" ? "default" : "outline"} onClick={() => setTab("movements")}>Ledger</Button>
          <Button size="sm" variant={tab === "hamali" ? "default" : "outline"} onClick={() => setTab("hamali")}><Hammer className="h-3.5 w-3.5" /> Hamali</Button>
          <Button size="sm" variant={tab === "godowns" ? "default" : "outline"} onClick={() => setTab("godowns")}><Warehouse className="h-3.5 w-3.5" /> Godowns</Button>
          <Button size="sm" variant={tab === "import" ? "default" : "outline"} onClick={() => setTab("import")}><Upload className="h-3.5 w-3.5" /> CSV Import</Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card><CardHeader className="pb-2"><CardDescription>Active Godowns</CardDescription><CardTitle className="text-2xl">{godowns.length}</CardTitle></CardHeader></Card>
        <Card><CardHeader className="pb-2"><CardDescription>Stock Batches</CardDescription><CardTitle className="text-2xl">{batches.length}</CardTitle></CardHeader></Card>
        <Card className={expiringCount > 0 ? "border-amber-300 bg-amber-50/40" : ""}>
          <CardHeader className="pb-2">
            <CardDescription>Expiring ≤ {expiryAlertDays}d</CardDescription>
            <CardTitle className="flex items-center gap-2 text-2xl text-amber-800">
              {expiringCount > 0 && <AlertTriangle className="h-5 w-5" />} {expiringCount}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {tab === "stock" && (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>SKU / Item</TableHead>
                  <TableHead>Godown</TableHead>
                  <TableHead>Batch</TableHead>
                  <TableHead>Expiry</TableHead>
                  <TableHead>Available Qty</TableHead>
                  <TableHead>Unit Cost</TableHead>
                  <TableHead className="text-right">Quick Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {batches.map((b) => {
                  const daysLeft = b.expiryDate ? Math.ceil((new Date(b.expiryDate).getTime() - now) / 86_400_000) : null;
                  const nearExpiry = daysLeft !== null && daysLeft <= expiryAlertDays;
                  return (
                    <TableRow key={b.id}>
                      <TableCell>
                        <div className="font-medium">{b.itemName}</div>
                        <div className="font-mono text-[11px] text-slate-500">{b.sku}</div>
                      </TableCell>
                      <TableCell>{b.godownName}</TableCell>
                      <TableCell className="font-mono text-xs">{b.batchNumber}</TableCell>
                      <TableCell>
                        {b.expiryDate ? (
                          <Badge variant={nearExpiry ? "warning" : "secondary"}>
                            {formatDateShort(b.expiryDate)} {nearExpiry ? `(${daysLeft}d)` : ""}
                          </Badge>
                        ) : "—"}
                      </TableCell>
                      <TableCell className="font-semibold font-mono">{b.qtyAvailable} {b.unit}</TableCell>
                      <TableCell>{formatINR(b.unitCost)}</TableCell>
                      <TableCell className="text-right">
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => handleQuickDispatch(b.id)}>
                          <ArrowUpFromLine className="h-3.5 w-3.5" /> Dispatch 1
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
                {batches.length === 0 && (
                  <TableRow><TableCell colSpan={7} className="py-8 text-center text-sm text-slate-500">No batches yet. Record a GRN inward entry.</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {tab === "grn" && (
        <Card>
          <CardHeader><CardTitle>Record GRN Inward</CardTitle><CardDescription>Adds or increments batch stock inside an InnoDB row-locked transaction.</CardDescription></CardHeader>
          <CardContent>
            <form onSubmit={handleGrn} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1">
                <Label>Catalog Item</Label>
                <Select value={itemId} onChange={(e) => setItemId(e.target.value)} required>
                  <option value="">Select item</option>
                  {items.map((it) => <option key={it.id} value={it.id}>{it.sku} — {it.name}</option>)}
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Godown</Label>
                <Select value={godownId} onChange={(e) => setGodownId(e.target.value)} required>
                  <option value="">Select godown</option>
                  {godowns.map((g) => <option key={g.id} value={g.id}>{g.code} — {g.name}</option>)}
                </Select>
              </div>
              <div className="space-y-1"><Label>Batch Number</Label><Input required value={batchNo} onChange={(e) => setBatchNo(e.target.value)} placeholder="BATCH-2026-A" /></div>
              <div className="space-y-1"><Label>Expiry Date</Label><Input type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} /></div>
              <div className="space-y-1"><Label>Quantity</Label><Input type="number" step="0.0001" required value={qty} onChange={(e) => setQty(e.target.value)} /></div>
              <div className="space-y-1"><Label>Unit Cost (₹)</Label><Input type="number" step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} /></div>
              <div className="sm:col-span-2 lg:col-span-3"><Button type="submit" disabled={busy}>Record GRN</Button></div>
            </form>
          </CardContent>
        </Card>
      )}

      {tab === "movements" && (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader><TableRow><TableHead>Type</TableHead><TableHead>Ref</TableHead><TableHead>Item</TableHead><TableHead>Delta</TableHead><TableHead>Balance</TableHead><TableHead>Date</TableHead></TableRow></TableHeader>
              <TableBody>
                {movements.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell><Badge variant={m.movementType === "GRN_IN" ? "success" : "info"}>{m.movementType}</Badge></TableCell>
                    <TableCell className="font-mono text-xs">{m.refNumber}</TableCell>
                    <TableCell>{m.itemName}</TableCell>
                    <TableCell className="font-mono font-semibold">{m.qtyDelta}</TableCell>
                    <TableCell className="font-mono">{m.balanceAfter}</TableCell>
                    <TableCell className="text-xs text-slate-500">{formatDateShort(m.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {tab === "hamali" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader><CardTitle>Log Hamali / Pallet Rent</CardTitle></CardHeader>
            <CardContent>
              <form onSubmit={handleHamali} className="space-y-3">
                <div className="space-y-1">
                  <Label>Godown</Label>
                  <Select value={godownId} onChange={(e) => setGodownId(e.target.value)} required>
                    {godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>Work Type</Label>
                  <Select value={hType} onChange={(e) => setHType(e.target.value as typeof hType)}>
                    <option value="UNLOADING">Unloading</option>
                    <option value="LOADING">Loading</option>
                    <option value="STACKING">Stacking</option>
                    <option value="PALLET_RENT">Pallet Space Rent</option>
                  </Select>
                </div>
                <div className="space-y-1"><Label>Bags / Pallets</Label><Input type="number" step="0.01" value={hQty} onChange={(e) => setHQty(e.target.value)} /></div>
                <div className="space-y-1"><Label>Rate (₹)</Label><Input type="number" step="0.01" value={hRate} onChange={(e) => setHRate(e.target.value)} /></div>
                <Button type="submit" className="w-full" disabled={busy}>Log Entry</Button>
              </form>
            </CardContent>
          </Card>
          <Card className="lg:col-span-2">
            <CardContent className="p-0">
              <Table>
                <TableHeader><TableRow><TableHead>Work</TableHead><TableHead>Qty</TableHead><TableHead>Rate</TableHead><TableHead>Amount</TableHead><TableHead>Date</TableHead></TableRow></TableHeader>
                <TableBody>
                  {hamaliLogs.map((h) => (
                    <TableRow key={h.id}>
                      <TableCell><Badge variant="secondary">{h.workType}</Badge></TableCell>
                      <TableCell className="font-mono">{h.bagsOrPallets}</TableCell>
                      <TableCell>{formatINR(h.rate)}</TableCell>
                      <TableCell className="font-semibold">{formatINR(h.amount)}</TableCell>
                      <TableCell className="text-xs text-slate-500">{formatDateShort(h.logDate)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "godowns" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader><CardTitle>Add Godown</CardTitle></CardHeader>
            <CardContent>
              <form onSubmit={handleAddGodown} className="space-y-3">
                <div className="space-y-1"><Label>Code</Label><Input required value={gCode} onChange={(e) => setGCode(e.target.value)} placeholder="GDN-NGP-2" /></div>
                <div className="space-y-1"><Label>Name</Label><Input required value={gName} onChange={(e) => setGName(e.target.value)} placeholder="MIDC Hingna Depot" /></div>
                <div className="space-y-1"><Label>City</Label><Input value={gCity} onChange={(e) => setGCity(e.target.value)} /></div>
                <Button type="submit" className="w-full" disabled={busy}>Create Godown</Button>
              </form>
            </CardContent>
          </Card>
          <Card className="lg:col-span-2">
            <CardContent className="p-0">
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
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "import" && (
        <Card>
          <CardHeader><CardTitle>SheetJS CSV / Excel SKU Mapper</CardTitle><CardDescription>Paste CSV rows (sku, name, unit, hsn, salePrice, taxRate). Capped at 200 rows per import.</CardDescription></CardHeader>
          <CardContent className="space-y-3">
            <Textarea rows={6} className="font-mono text-xs" value={csvText} onChange={(e) => setCsvText(e.target.value)} />
            <Button onClick={handleCsvImport} disabled={busy}><Upload className="h-4 w-4" /> Import Catalog</Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
