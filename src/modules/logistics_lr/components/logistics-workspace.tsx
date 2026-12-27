"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { FileText, Printer, ShieldCheck, Truck, WifiOff, RefreshCw, CheckCircle2, Fuel } from "lucide-react";
import {
  createLrAction,
  createManifestAction,
  logTripExpenseAction,
  reconcileManifestCashAction,
  verifyPodAction,
} from "@/modules/logistics_lr/actions";
import {
  enqueueOfflineExpense,
  listOfflineExpenses,
  removeOfflineExpense,
  type OfflineExpenseRecord,
} from "@/lib/offline-queue";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/fields";
import { formatINR } from "@/lib/decimal";
import { formatDateShort } from "@/lib/utils";

type LogisticsProps = {
  lrs: Array<{
    id: string;
    lrNumber: string;
    consignorName: string;
    consigneeName: string;
    originCity: string;
    destinationCity: string;
    paymentType: string;
    packagesCount: number;
    totalFreight: string;
    status: string;
    docSignatureId: string | null;
    lrDate: Date | string;
  }>;
  parties: Array<{ id: string; name: string; city: string | null }>;
  manifests: Array<{
    id: string;
    manifestNumber: string;
    originHub: string;
    destinationHub: string;
    totalPackages: number;
    totalToPayExpected: string;
    totalToPayCollected: string;
    status: string;
  }>;
  expenses: Array<{
    id: string;
    expenseType: string;
    amount: string;
    location: string | null;
    notes: string | null;
    expenseDate: Date | string;
  }>;
};

export function LogisticsWorkspace({ lrs, parties, manifests, expenses }: LogisticsProps) {
  const router = useRouter();
  const [tab, setTab] = useState<"lrs" | "new" | "manifests" | "expenses">("lrs");
  const [busy, setBusy] = useState(false);
  const [offlineQueue, setOfflineQueue] = useState<OfflineExpenseRecord[]>([]);

  // LR state
  const [consignorId, setConsignorId] = useState(parties[0]?.id ?? "");
  const [consigneeId, setConsigneeId] = useState(parties[1]?.id ?? parties[0]?.id ?? "");
  const [originCity, setOriginCity] = useState("Nagpur");
  const [destinationCity, setDestinationCity] = useState("Pune");
  const [paymentType, setPaymentType] = useState<"PAID" | "TO_PAY" | "TBB">("TO_PAY");
  const [goods, setGoods] = useState("Industrial Cartons");
  const [pkgs, setPkgs] = useState("10");
  const [wt, setWt] = useState("250");
  const [freight, setFreight] = useState("2400");

  // Expense state (supports IndexedDB offline mode!)
  const [expType, setExpType] = useState<"DIESEL" | "TOLL" | "DRIVER_BHATTA" | "REPAIR" | "LOADING" | "MISC">("DIESEL");
  const [expAmt, setExpAmt] = useState("1500");
  const [expLoc, setExpLoc] = useState("Wardha Highway");
  const [expNotes, setExpNotes] = useState("");
  const [forceOffline, setForceOffline] = useState(false);

  // POD modal inline
  const [podLrId, setPodLrId] = useState<string | null>(null);
  const [podName, setPodName] = useState("");

  const refreshQueue = async () => {
    try {
      setOfflineQueue(await listOfflineExpenses());
    } catch {
      // ignore SSR / blocked IDB
    }
  };

  useEffect(() => {
    let active = true;
    listOfflineExpenses()
      .then((items) => {
        if (active) setOfflineQueue(items);
      })
      .catch(() => {
        // ignore blocked IDB
      });
    return () => {
      active = false;
    };
  }, []);

  const handleCreateLr = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await createLrAction({
        consignorId,
        consigneeId,
        originCity,
        destinationCity,
        paymentType,
        descriptionOfGoods: goods,
        packagesCount: Number(pkgs),
        actualWeightKg: Number(wt),
        chargedWeightKg: Number(wt),
        freightAmount: Number(freight),
        hamaliAmount: 100,
        docketCharge: 50,
      });
      toast.success(`LR ${res.lrNumber} booked & PQC signed!`);
      setTab("lrs");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create LR");
    } finally {
      setBusy(false);
    }
  };

  const handleManifestBooked = async () => {
    const bookedIds = lrs.filter((l) => l.status === "BOOKED").map((l) => l.id);
    if (bookedIds.length === 0) {
      toast.info("No BOOKED LRs available to load.");
      return;
    }
    setBusy(true);
    try {
      const res = await createManifestAction({
        originHub: "Nagpur Hub",
        destinationHub: "Pune Hub",
        lrIds: bookedIds,
      });
      toast.success(`Manifest ${res.manifestNumber} dispatched (Expected To-Pay: ₹${res.totalToPayExpected})`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Manifest failed");
    } finally {
      setBusy(false);
    }
  };

  const handleLogExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const idemKey = crypto.randomUUID();
    const payload: OfflineExpenseRecord = {
      idempotencyKey: idemKey,
      expenseType: expType,
      amount: Number(expAmt),
      location: expLoc,
      notes: expNotes,
      queuedAt: new Date().toISOString(),
    };
    if (forceOffline || !navigator.onLine) {
      await enqueueOfflineExpense(payload);
      await refreshQueue();
      toast.warning("Saved offline to IndexedDB queue with UUID idempotency key.");
      return;
    }
    setBusy(true);
    try {
      await logTripExpenseAction(payload);
      toast.success("Trip expense logged.");
      setExpNotes("");
      router.refresh();
    } catch {
      await enqueueOfflineExpense(payload);
      await refreshQueue();
      toast.warning("Network issue — queued offline safely.");
    } finally {
      setBusy(false);
    }
  };

  const syncOfflineQueue = async () => {
    setBusy(true);
    let synced = 0;
    for (const item of offlineQueue) {
      try {
        await logTripExpenseAction({
          expenseType: item.expenseType,
          amount: item.amount,
          location: item.location,
          notes: item.notes,
          idempotencyKey: item.idempotencyKey,
        });
        await removeOfflineExpense(item.idempotencyKey);
        synced++;
      } catch {
        // stop at first error
        break;
      }
    }
    await refreshQueue();
    toast.success(`Synced ${synced} offline expense record(s) idempotently.`);
    setBusy(false);
    router.refresh();
  };

  const handleVerifyPod = async (lrId: string) => {
    if (!podName) {
      toast.error("Enter receiver name.");
      return;
    }
    setBusy(true);
    try {
      const res = await verifyPodAction({ lrId, receivedByName: podName, remarks: "Verified in good condition" });
      toast.success(
        `POD verified! Hooks run: ${res.hooksExecuted.length ? res.hooksExecuted.join(", ") : "none"}`,
      );
      setPodLrId(null);
      setPodName("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "POD verification failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Logistics, LR/Bilty & PTL</h1>
          <p className="text-sm text-slate-500">
            3-copy LR PDFs, PTL manifests, To-Pay reconciliation, offline IndexedDB trip expenses & POD auto-billing.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={tab === "lrs" ? "default" : "outline"} onClick={() => setTab("lrs")}>LRs / Bilty</Button>
          <Button size="sm" variant={tab === "new" ? "default" : "outline"} onClick={() => setTab("new")}><Truck className="h-3.5 w-3.5" /> New LR</Button>
          <Button size="sm" variant={tab === "manifests" ? "default" : "outline"} onClick={() => setTab("manifests")}>Manifests</Button>
          <Button size="sm" variant={tab === "expenses" ? "default" : "outline"} onClick={() => setTab("expenses")}>
            <Fuel className="h-3.5 w-3.5" /> Trip Expenses {offlineQueue.length > 0 ? `(${offlineQueue.length})` : ""}
          </Button>
        </div>
      </div>

      {tab === "lrs" && (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow><TableHead>LR No.</TableHead><TableHead>Route</TableHead><TableHead>Consignor → Consignee</TableHead><TableHead>Type</TableHead><TableHead>Freight</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Actions</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {lrs.map((lr) => (
                  <TableRow key={lr.id}>
                    <TableCell className="font-mono text-xs font-semibold">{lr.lrNumber}</TableCell>
                    <TableCell className="text-xs">{lr.originCity} → {lr.destinationCity}</TableCell>
                    <TableCell className="text-xs">{lr.consignorName} → {lr.consigneeName}</TableCell>
                    <TableCell><Badge variant="secondary">{lr.paymentType}</Badge></TableCell>
                    <TableCell className="font-semibold">{formatINR(lr.totalFreight)}</TableCell>
                    <TableCell><Badge variant={lr.status === "POD_VERIFIED" ? "success" : "info"}>{lr.status}</Badge></TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {lr.status !== "POD_VERIFIED" && (
                          <Button size="sm" variant="secondary" onClick={() => setPodLrId(lr.id)}>POD</Button>
                        )}
                        {lr.docSignatureId && (
                          <Link href={`/verify/${lr.docSignatureId}`} className="rounded border border-slate-200 p-1 text-teal-700" title="Verify PQC QR">
                            <ShieldCheck className="h-3.5 w-3.5" />
                          </Link>
                        )}
                        <a href={`/api/pdf/lr/${lr.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs">
                          <FileText className="h-3.5 w-3.5 text-teal-700" /> 3-Copy
                        </a>
                        <Link href={`/print/lr/${lr.id}`} className="rounded border border-slate-300 bg-white p-1"><Printer className="h-3.5 w-3.5" /></Link>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {podLrId && (
              <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 bg-teal-50/70 p-4">
                <span className="text-xs font-semibold text-teal-900">Verify POD (emits <code className="font-mono">pod.verified</code> → auto-drafts invoice if Billing ON):</span>
                <Input placeholder="Receiver name" className="h-8 w-48" value={podName} onChange={(e) => setPodName(e.target.value)} />
                <Button size="sm" onClick={() => handleVerifyPod(podLrId)} disabled={busy}><CheckCircle2 className="h-3.5 w-3.5" /> Verify POD</Button>
                <Button size="sm" variant="ghost" onClick={() => setPodLrId(null)}>Cancel</Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {tab === "new" && (
        <Card>
          <CardHeader><CardTitle>Book Consignment Note (LR / Bilty)</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={handleCreateLr} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1"><Label>Consignor</Label><Select value={consignorId} onChange={(e) => setConsignorId(e.target.value)} required>{parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></div>
              <div className="space-y-1"><Label>Consignee</Label><Select value={consigneeId} onChange={(e) => setConsigneeId(e.target.value)} required>{parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></div>
              <div className="space-y-1"><Label>Payment Type</Label><Select value={paymentType} onChange={(e) => setPaymentType(e.target.value as typeof paymentType)}><option value="TO_PAY">TO PAY</option><option value="PAID">PAID</option><option value="TBB">TBB (To Be Billed)</option></Select></div>
              <div className="space-y-1"><Label>Origin City</Label><Input value={originCity} onChange={(e) => setOriginCity(e.target.value)} /></div>
              <div className="space-y-1"><Label>Destination City</Label><Input value={destinationCity} onChange={(e) => setDestinationCity(e.target.value)} /></div>
              <div className="space-y-1"><Label>Description of Goods</Label><Input value={goods} onChange={(e) => setGoods(e.target.value)} /></div>
              <div className="space-y-1"><Label>Packages</Label><Input type="number" value={pkgs} onChange={(e) => setPkgs(e.target.value)} /></div>
              <div className="space-y-1"><Label>Weight (kg)</Label><Input type="number" step="0.01" value={wt} onChange={(e) => setWt(e.target.value)} /></div>
              <div className="space-y-1"><Label>Freight (₹)</Label><Input type="number" step="0.01" value={freight} onChange={(e) => setFreight(e.target.value)} /></div>
              <div className="sm:col-span-2 lg:col-span-3"><Button type="submit" disabled={busy}>Book LR & Generate PQC QR</Button></div>
            </form>
          </CardContent>
        </Card>
      )}

      {tab === "manifests" && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div><CardTitle>PTL Loading Manifests</CardTitle><CardDescription>Group booked LRs & reconcile destination To-Pay cash.</CardDescription></div>
            <Button size="sm" onClick={handleManifestBooked} disabled={busy}>Dispatch Booked LRs</Button>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader><TableRow><TableHead>Manifest</TableHead><TableHead>Route</TableHead><TableHead>Pkgs</TableHead><TableHead>To-Pay Expected</TableHead><TableHead>Collected</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
              <TableBody>
                {manifests.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="font-mono text-xs">{m.manifestNumber}</TableCell>
                    <TableCell>{m.originHub} → {m.destinationHub}</TableCell>
                    <TableCell>{m.totalPackages}</TableCell>
                    <TableCell>{formatINR(m.totalToPayExpected)}</TableCell>
                    <TableCell className="text-emerald-700">{formatINR(m.totalToPayCollected)}</TableCell>
                    <TableCell><Badge variant={m.status === "RECONCILED" ? "success" : "warning"}>{m.status}</Badge></TableCell>
                    <TableCell className="text-right">
                      {m.status !== "RECONCILED" && (
                        <Button size="sm" variant="outline" onClick={async () => { await reconcileManifestCashAction(m.id, Number(m.totalToPayExpected)); toast.success("Reconciled!"); router.refresh(); }}>
                          Mark Reconciled
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {tab === "expenses" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>Trip Expense / Driver Bhatta</CardTitle>
              <CardDescription>Supports offline PWA IndexedDB queue with UUID idempotency keys.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleLogExpense} className="space-y-3">
                <div className="space-y-1">
                  <Label>Expense Type</Label>
                  <Select value={expType} onChange={(e) => setExpType(e.target.value as typeof expType)}>
                    <option value="DIESEL">Diesel</option>
                    <option value="TOLL">Toll Plaza</option>
                    <option value="DRIVER_BHATTA">Driver Bhatta</option>
                    <option value="REPAIR">Repair</option>
                    <option value="LOADING">Loading</option>
                    <option value="MISC">Misc</option>
                  </Select>
                </div>
                <div className="space-y-1"><Label>Amount (₹)</Label><Input type="number" step="0.01" value={expAmt} onChange={(e) => setExpAmt(e.target.value)} /></div>
                <div className="space-y-1"><Label>Location</Label><Input value={expLoc} onChange={(e) => setExpLoc(e.target.value)} /></div>
                <div className="space-y-1"><Label>Notes</Label><Input value={expNotes} onChange={(e) => setExpNotes(e.target.value)} /></div>
                <label className="flex items-center gap-2 text-xs text-slate-600">
                  <input type="checkbox" checked={forceOffline} onChange={(e) => setForceOffline(e.target.checked)} className="accent-amber-600" />
                  <WifiOff className="h-3.5 w-3.5 text-amber-600" /> Simulate offline queue (IndexedDB)
                </label>
                <Button type="submit" className="w-full" disabled={busy}>Log Expense</Button>
              </form>
              {offlineQueue.length > 0 && (
                <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs">
                  <div className="font-semibold text-amber-900">{offlineQueue.length} queued offline</div>
                  <Button size="sm" variant="accent" className="mt-2 w-full" onClick={syncOfflineQueue} disabled={busy}>
                    <RefreshCw className="h-3.5 w-3.5" /> Sync Queue Now
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
          <Card className="lg:col-span-2">
            <CardContent className="p-0">
              <Table>
                <TableHeader><TableRow><TableHead>Type</TableHead><TableHead>Location</TableHead><TableHead>Amount</TableHead><TableHead>Date</TableHead></TableRow></TableHeader>
                <TableBody>
                  {expenses.map((ex) => (
                    <TableRow key={ex.id}>
                      <TableCell><Badge variant="secondary">{ex.expenseType}</Badge></TableCell>
                      <TableCell>{ex.location ?? "—"}</TableCell>
                      <TableCell className="font-semibold">{formatINR(ex.amount)}</TableCell>
                      <TableCell className="text-xs text-slate-500">{formatDateShort(ex.expenseDate)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
