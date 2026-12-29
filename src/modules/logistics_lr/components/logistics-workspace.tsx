"use client";

import React, { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { CheckCircle2, FileText, Fuel, Printer, RefreshCw, ShieldCheck, Trash2, Truck, Wifi, WifiOff, XCircle } from "lucide-react";
import {
  cancelLrAction,
  createLrAction,
  createManifestAction,
  createVehicleAction,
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
import { ConfirmDialog, EmptyState, InlineHint, SearchInput, TabBar } from "@/components/ui/ux";
import { addMoney, formatINR } from "@/lib/decimal";
import { formatDateShort } from "@/lib/utils";

type LogisticsProps = {
  initialTab?: "lrs" | "new" | "manifests" | "vehicles" | "expenses";
  tenantId: string;
  userId: string;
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
  vehicles: Array<{
    id: string;
    regNumber: string;
    vehicleType: string;
    capacityTon: string;
    driverName: string | null;
    driverPhone: string | null;
    active: boolean;
  }>;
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
  canCancel?: boolean;
  logisticsConfig?: {
    enablePtlManifests: boolean;
    enableToPayReconciliation: boolean;
    defaultDocketCharge: number;
    requirePodSignature: boolean;
  };
};

function subscribeOnlineStatus(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

function getOnlineSnapshot() {
  return navigator.onLine;
}

export function LogisticsWorkspace({
  initialTab = "lrs",
  tenantId,
  userId,
  lrs,
  parties,
  vehicles,
  manifests,
  expenses,
  canCancel = false,
  logisticsConfig = {
    enablePtlManifests: true,
    enableToPayReconciliation: true,
    defaultDocketCharge: 50,
    requirePodSignature: false,
  },
}: LogisticsProps) {
  const router = useRouter();
  const [tab, setTab] = useState<"lrs" | "new" | "manifests" | "vehicles" | "expenses">(initialTab);
  const [prevInitialTab, setPrevInitialTab] = useState(initialTab);
  if (initialTab !== prevInitialTab) {
    setPrevInitialTab(initialTab);
    setTab(initialTab);
  }
  const [busy, setBusy] = useState(false);
  const isOnline = useSyncExternalStore(subscribeOnlineStatus, getOnlineSnapshot, () => true);
  const [offlineQueue, setOfflineQueue] = useState<OfflineExpenseRecord[]>([]);
  const [reconcileTarget, setReconcileTarget] = useState<{ id: string; num: string; amount: string } | null>(null);
  const [cancelTarget, setCancelTarget] = useState<{ id: string; lrNumber: string } | null>(null);
  const [cancelReason, setCancelReason] = useState("");

  // Filters
  const [lrSearch, setLrSearch] = useState("");
  const [lrStatus, setLrStatus] = useState("ALL");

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
  const [hamaliAmt, setHamaliAmt] = useState("100");
  const [docketAmt, setDocketAmt] = useState(String(logisticsConfig.defaultDocketCharge));

  // Expense state
  const [expType, setExpType] = useState<"DIESEL" | "TOLL" | "DRIVER_BHATTA" | "REPAIR" | "LOADING" | "MISC">("DIESEL");
  const [expAmt, setExpAmt] = useState("1500");
  const [expLoc, setExpLoc] = useState("Wardha Highway");
  const [expNotes, setExpNotes] = useState("");

  // Manifest hubs / vehicle / selected LRs
  const [originHub, setOriginHub] = useState("Nagpur Hub");
  const [destHub, setDestHub] = useState("Pune Hub");
  const [manifestVehicleId, setManifestVehicleId] = useState("");
  const [selectedManifestLrIds, setSelectedManifestLrIds] = useState<string[] | null>(null);

  // Vehicle state
  const [vehReg, setVehReg] = useState("");
  const [vehType, setVehType] = useState("10-Wheeler");
  const [vehCap, setVehCap] = useState("16");
  const [vehDriver, setVehDriver] = useState("");
  const [vehPhone, setVehPhone] = useState("");

  // POD
  const [podLrId, setPodLrId] = useState<string | null>(null);
  const [podName, setPodName] = useState("");
  const [podPhone, setPodPhone] = useState("");
  const [podRemarks, setPodRemarks] = useState("Verified in good condition");
  const [podSigDataUrl, setPodSigDataUrl] = useState("");

  const refreshQueue = async () => {
    try {
      setOfflineQueue(await listOfflineExpenses({ tenantId, userId }));
    } catch {
      // ignore blocked IDB
    }
  };

  useEffect(() => {
    let active = true;
    listOfflineExpenses({ tenantId, userId })
      .then((items) => {
        if (active) setOfflineQueue(items);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [tenantId, userId]);

  const filteredLrs = useMemo(() => {
    const q = lrSearch.trim().toLowerCase();
    return lrs.filter((l) => {
      if (lrStatus !== "ALL" && l.status !== lrStatus) return false;
      if (!q) return true;
      return (
        l.lrNumber.toLowerCase().includes(q) ||
        l.consignorName.toLowerCase().includes(q) ||
        l.consigneeName.toLowerCase().includes(q) ||
        l.originCity.toLowerCase().includes(q) ||
        l.destinationCity.toLowerCase().includes(q)
      );
    });
  }, [lrs, lrSearch, lrStatus]);

  const bookedLrs = useMemo(() => lrs.filter((l) => l.status === "BOOKED"), [lrs]);
  const effectiveManifestLrIds = useMemo(
    () =>
      selectedManifestLrIds
        ? selectedManifestLrIds.filter((id) => bookedLrs.some((l) => l.id === id))
        : bookedLrs.map((l) => l.id),
    [bookedLrs, selectedManifestLrIds],
  );

  const estLrTotal = useMemo(() => {
    try {
      return addMoney(addMoney(freight || "0", hamaliAmt || "0"), docketAmt || "0");
    } catch {
      return "0.00";
    }
  }, [freight, hamaliAmt, docketAmt]);

  const handleCreateLr = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await createLrAction({
        consignorId,
        consigneeId,
        originCity: originCity.trim(),
        destinationCity: destinationCity.trim(),
        paymentType,
        descriptionOfGoods: goods.trim(),
        packagesCount: Number(pkgs),
        actualWeightKg: Number(wt),
        chargedWeightKg: Number(wt),
        freightAmount: Number(freight),
        hamaliAmount: Math.max(0, Number(hamaliAmt) || 0),
        docketCharge: Math.max(0, Number(docketAmt) || 0),
      });
      toast.success(`LR ${res.lrNumber} booked and ready to print.`);
      setTab("lrs");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not book this LR.");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmCancelLr = async () => {
    if (!cancelTarget) return;
    setBusy(true);
    try {
      await cancelLrAction({
        lrId: cancelTarget.id,
        reason: cancelReason.trim() || "Cancelled from logistics workspace",
      });
      toast.success(`Cancelled LR ${cancelTarget.lrNumber}.`);
      setCancelTarget(null);
      setCancelReason("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not cancel this LR.");
    } finally {
      setBusy(false);
    }
  };

  const handleManifestBooked = async () => {
    if (effectiveManifestLrIds.length === 0) {
      toast.info("Select at least one booked LR to dispatch.");
      return;
    }
    setBusy(true);
    try {
      const res = await createManifestAction({
        originHub: originHub.trim(),
        destinationHub: destHub.trim(),
        vehicleId: manifestVehicleId || null,
        lrIds: effectiveManifestLrIds,
      });
      toast.success(`Manifest ${res.manifestNumber} dispatched (${formatINR(res.totalToPayExpected)} To-Pay expected).`);
      setSelectedManifestLrIds(null);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create manifest.");
    } finally {
      setBusy(false);
    }
  };

  const handleLogExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const idemKey = crypto.randomUUID();
    const actionPayload = {
      expenseType: expType,
      amount: Number(expAmt),
      location: expLoc.trim(),
      notes: expNotes.trim(),
      idempotencyKey: idemKey,
    };
    const offlineRecord: OfflineExpenseRecord = {
      ...actionPayload,
      tenantId,
      userId,
      queuedAt: new Date().toISOString(),
    };
    if (!navigator.onLine) {
      try {
        await enqueueOfflineExpense(offlineRecord);
        await refreshQueue();
        toast.warning("No connection — saved on this device. Tap Sync when online.");
      } catch {
        toast.error("Could not save offline on this device (browser storage blocked or full).");
      }
      return;
    }
    setBusy(true);
    try {
      await logTripExpenseAction(actionPayload);
      toast.success("Trip expense saved.");
      setExpNotes("");
      router.refresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      const isNetworkError =
        !navigator.onLine ||
        err instanceof TypeError ||
        /^(failed to fetch|networkerror|load failed)/i.test(msg.trim());
      if (!isNetworkError) {
        toast.error(msg || "Could not save trip expense. Check your inputs.");
        return;
      }
      try {
        await enqueueOfflineExpense(offlineRecord);
        await refreshQueue();
        toast.warning("Could not reach server — saved safely on this device.");
      } catch {
        toast.error("Could not save expense online or on this device. Please try again.");
      }
    } finally {
      setBusy(false);
    }
  };

  const discardOfflineItem = async (idempotencyKey: string) => {
    try {
      await removeOfflineExpense(idempotencyKey);
      await refreshQueue();
      toast.info("Removed queued offline expense.");
    } catch {
      toast.error("Could not remove queued item.");
    }
  };

  const syncOfflineQueue = async () => {
    setBusy(true);
    let synced = 0;
    let skippedInvalid = 0;
    let stoppedForConnection = false;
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
      } catch (err) {
        const msg = err instanceof Error ? err.message : "";
        const isNetworkOrAuth =
          !navigator.onLine ||
          err instanceof TypeError ||
          /unauthorized|authentication|session|failed to fetch|networkerror|load failed/i.test(msg);
        if (isNetworkOrAuth) {
          stoppedForConnection = true;
          break;
        }
        // Skip permanent validation error instead of head-of-line blocking later valid entries
        skippedInvalid++;
      }
    }
    await refreshQueue();
    if (synced > 0) toast.success(`Uploaded ${synced} saved expense(s).`);
    if (skippedInvalid > 0) {
      toast.warning(`${skippedInvalid} queued item(s) failed validation — review or discard them.`);
    } else if (stoppedForConnection && offlineQueue.length > 0) {
      toast.error("Connection or session interrupted. Sign in again or retry when online.");
    }
    setBusy(false);
    router.refresh();
  };

  const handleVerifyPod = async (lrId: string) => {
    if (!podName.trim()) {
      toast.error("Please enter the name of the person who received the goods.");
      return;
    }
    if (logisticsConfig.requirePodSignature && !podSigDataUrl) {
      toast.error("Please attach a recipient signature image before confirming delivery.");
      return;
    }
    setBusy(true);
    try {
      await verifyPodAction({
        lrId,
        receivedByName: podName.trim(),
        receivedByPhone: podPhone.trim(),
        remarks: podRemarks.trim() || "Verified in good condition",
        ...(podSigDataUrl ? { signatureDataUrl: podSigDataUrl } : {}),
      });
      toast.success("Delivery confirmed! Freight invoice draft updated if Billing is enabled.");
      setPodLrId(null);
      setPodName("");
      setPodPhone("");
      setPodRemarks("Verified in good condition");
      setPodSigDataUrl("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not confirm delivery.");
    } finally {
      setBusy(false);
    }
  };

  const handlePodSignatureFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) {
      setPodSigDataUrl("");
      return;
    }
    if (!file.type.startsWith("image/") || file.size > 120_000) {
      toast.error("Upload a PNG or JPEG signature image under 120 KB.");
      e.target.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setPodSigDataUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleConfirmReconcile = async () => {
    if (!reconcileTarget) return;
    setBusy(true);
    try {
      await reconcileManifestCashAction(reconcileTarget.id, Number(reconcileTarget.amount));
      toast.success(`Cash reconciled for ${reconcileTarget.num}.`);
      setReconcileTarget(null);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not reconcile manifest cash.");
    } finally {
      setBusy(false);
    }
  };

  const handleAddVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await createVehicleAction({
        regNumber: vehReg.trim(),
        vehicleType: vehType.trim(),
        capacityTon: Number(vehCap),
        driverName: vehDriver.trim(),
        driverPhone: vehPhone.trim(),
      });
      toast.success(`Vehicle ${vehReg.toUpperCase()} added to your fleet.`);
      setVehReg("");
      setVehDriver("");
      setVehPhone("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add vehicle.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Transport, LR & Dispatch</h1>
            <Badge variant={isOnline ? "success" : "warning"}>
              {isOnline ? <Wifi className="h-3.5 w-3.5" aria-hidden="true" /> : <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />}
              {isOnline ? "Online" : "Offline — saving locally"}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Book 3-copy LRs, send loading manifests, track trip expenses even offline, and confirm deliveries.
          </p>
        </div>
        <TabBar
          ariaLabel="Logistics sections"
          active={tab}
          onChange={setTab}
          tabs={[
            { key: "lrs", label: "LRs / Bilty", badge: lrs.length },
            { key: "new", label: "New LR", icon: Truck },
            ...(logisticsConfig.enablePtlManifests ? [{ key: "manifests" as const, label: "Manifests", badge: manifests.length }] : []),
            { key: "vehicles", label: "Fleet", badge: vehicles.length },
            { key: "expenses", label: "Trip Expenses", icon: Fuel, badge: offlineQueue.length },
          ]}
        />
      </div>

      {tab === "lrs" && (
        <Card>
          <div className="flex flex-col gap-2.5 border-b border-slate-100 p-4 sm:flex-row sm:items-center">
            <SearchInput
              value={lrSearch}
              onChange={setLrSearch}
              placeholder="Search by LR number, city, sender, or receiver..."
              label="Search LRs"
            />
            <Select aria-label="Filter by LR status" value={lrStatus} onChange={(e) => setLrStatus(e.target.value)} className="sm:w-44">
              <option value="ALL">All statuses ({lrs.length})</option>
              <option value="BOOKED">Booked</option>
              <option value="IN_TRANSIT">In Transit</option>
              <option value="POD_VERIFIED">Delivered</option>
              <option value="BILLED">Billed</option>
              <option value="CANCELLED">Cancelled</option>
            </Select>
          </div>
          <CardContent className="p-0">
            {filteredLrs.length === 0 ? (
              <EmptyState
                icon={Truck}
                title={lrs.length === 0 ? "No LRs booked yet" : "No matching LRs"}
                description={lrs.length === 0 ? "Book your first consignment note (LR / Bilty) to download 3-copy PDFs." : "Try clearing your search or status filter."}
                actionLabel={lrs.length === 0 ? "Book New LR" : "Reset Filters"}
                onAction={() => {
                  if (lrs.length === 0) setTab("new");
                  else {
                    setLrSearch("");
                    setLrStatus("ALL");
                  }
                }}
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow><TableHead>LR No.</TableHead><TableHead>Route</TableHead><TableHead>Sender → Receiver</TableHead><TableHead>Type</TableHead><TableHead>Freight</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Actions</TableHead></TableRow>
                </TableHeader>
                <TableBody>
                  {filteredLrs.map((lr) => (
                    <TableRow key={lr.id}>
                      <TableCell className="font-mono text-xs font-semibold">{lr.lrNumber}</TableCell>
                      <TableCell className="text-sm">{lr.originCity} → {lr.destinationCity}</TableCell>
                      <TableCell className="text-xs text-slate-700">{lr.consignorName} → {lr.consigneeName}</TableCell>
                      <TableCell><Badge variant="secondary">{lr.paymentType === "TO_PAY" ? "To Pay" : lr.paymentType}</Badge></TableCell>
                      <TableCell className="font-semibold">{formatINR(lr.totalFreight)}</TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            lr.status === "POD_VERIFIED" || lr.status === "BILLED"
                              ? "success"
                              : lr.status === "CANCELLED"
                                ? "secondary"
                                : "info"
                          }
                        >
                          {lr.status === "POD_VERIFIED"
                            ? "Delivered"
                            : lr.status === "CANCELLED"
                              ? "Cancelled"
                              : lr.status === "BILLED"
                                ? "Billed"
                                : lr.status === "IN_TRANSIT"
                                  ? "In Transit"
                                  : "Booked"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {(lr.status === "BOOKED" || lr.status === "IN_TRANSIT") && (
                            <Button size="sm" variant="secondary" onClick={() => setPodLrId(lr.id)}>Confirm Delivery</Button>
                          )}
                          {canCancel && lr.status === "BOOKED" && (
                            <button
                              type="button"
                              onClick={() => setCancelTarget({ id: lr.id, lrNumber: lr.lrNumber })}
                              disabled={busy}
                              aria-label={`Cancel ${lr.lrNumber}`}
                              title="Cancel booked LR"
                              className="inline-flex min-h-9 min-w-9 sm:min-h-8 sm:min-w-8 items-center justify-center rounded-md border border-red-200 bg-white p-1 text-red-700 hover:bg-red-50 disabled:opacity-50"
                            >
                              <XCircle className="h-4 w-4" aria-hidden="true" />
                            </button>
                          )}
                          {lr.docSignatureId && lr.status !== "CANCELLED" && (
                            <Link href={`/verify/${lr.docSignatureId}`} className="inline-flex min-h-9 min-w-9 sm:min-h-8 sm:min-w-8 items-center justify-center rounded-md border border-slate-200 p-1 text-teal-700 hover:bg-teal-50" aria-label={`Verify ${lr.lrNumber}`} title="Verify QR">
                              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                            </Link>
                          )}
                          <a href={`/api/pdf/lr/${lr.id}`} target="_blank" rel="noreferrer" className="inline-flex min-h-9 sm:min-h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium hover:bg-slate-50">
                            <FileText className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" /> 3-Copy
                          </a>
                          <Link href={`/print/lr/${lr.id}`} className="inline-flex min-h-9 min-w-9 sm:min-h-8 sm:min-w-8 items-center justify-center rounded-md border border-slate-300 bg-white p-1 hover:bg-slate-50" aria-label={`Print ${lr.lrNumber}`} title="Print 3-copy LR">
                            <Printer className="h-4 w-4" aria-hidden="true" />
                          </Link>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
            {podLrId && (
              <div className="grid gap-3 border-t border-slate-200 bg-teal-50/80 p-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1">
                  <Label htmlFor="pod-receiver">Received By <span className="text-red-600">*</span></Label>
                  <Input id="pod-receiver" placeholder="Receiver full name" value={podName} onChange={(e) => setPodName(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="pod-phone">Receiver Phone (optional)</Label>
                  <Input id="pod-phone" type="tel" inputMode="tel" placeholder="+919822000000" value={podPhone} onChange={(e) => setPodPhone(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="pod-remarks">Delivery Remarks</Label>
                  <Input id="pod-remarks" value={podRemarks} onChange={(e) => setPodRemarks(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="pod-sig">
                    Signature Image {logisticsConfig.requirePodSignature ? <span className="text-red-600">*</span> : "(optional)"}
                  </Label>
                  <Input id="pod-sig" type="file" accept="image/png,image/jpeg,image/webp" onChange={handlePodSignatureFile} />
                  {podSigDataUrl && <span className="text-[11px] font-medium text-emerald-700">Signature attached</span>}
                </div>
                <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-4">
                  <Button size="sm" onClick={() => handleVerifyPod(podLrId)} disabled={busy}>
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Save Confirmation
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => { setPodLrId(null); setPodSigDataUrl(""); }}>Cancel</Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {tab === "new" && (
        <Card>
          <CardHeader>
            <CardTitle>Book Consignment Note (LR / Bilty)</CardTitle>
            <CardDescription>Customize freight, hamali, and docket charges before issuing the 3-copy LR.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {parties.length === 0 && (
              <InlineHint tone="warning">Add sender and receiver contacts in Billing → Customers first.</InlineHint>
            )}
            <form onSubmit={handleCreateLr} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5"><Label htmlFor="lr-consignor">Sender (Consignor)</Label><Select id="lr-consignor" value={consignorId} onChange={(e) => setConsignorId(e.target.value)} required>{parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></div>
              <div className="space-y-1.5"><Label htmlFor="lr-consignee">Receiver (Consignee)</Label><Select id="lr-consignee" value={consigneeId} onChange={(e) => setConsigneeId(e.target.value)} required>{parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></div>
              <div className="space-y-1.5"><Label htmlFor="lr-paytype">Who Pays Freight?</Label><Select id="lr-paytype" value={paymentType} onChange={(e) => setPaymentType(e.target.value as typeof paymentType)}><option value="TO_PAY">Receiver pays on delivery (To-Pay)</option><option value="PAID">Paid at booking</option><option value="TBB">Bill later (Account)</option></Select></div>
              <div className="space-y-1.5"><Label htmlFor="lr-origin">From City</Label><Input id="lr-origin" required value={originCity} onChange={(e) => setOriginCity(e.target.value)} /></div>
              <div className="space-y-1.5"><Label htmlFor="lr-dest">To City</Label><Input id="lr-dest" required value={destinationCity} onChange={(e) => setDestinationCity(e.target.value)} /></div>
              <div className="space-y-1.5"><Label htmlFor="lr-goods">Goods Description</Label><Input id="lr-goods" required value={goods} onChange={(e) => setGoods(e.target.value)} /></div>
              <div className="space-y-1.5"><Label htmlFor="lr-pkgs">Number of Boxes / Bags</Label><Input id="lr-pkgs" type="number" min="1" value={pkgs} onChange={(e) => setPkgs(e.target.value)} /></div>
              <div className="space-y-1.5"><Label htmlFor="lr-wt">Weight (kg)</Label><Input id="lr-wt" type="number" step="0.01" min="0.01" value={wt} onChange={(e) => setWt(e.target.value)} /></div>
              <div className="space-y-1.5"><Label htmlFor="lr-freight">Freight Charge (₹)</Label><Input id="lr-freight" type="number" step="0.01" min="0" value={freight} onChange={(e) => setFreight(e.target.value)} /></div>
              <div className="space-y-1.5"><Label htmlFor="lr-hamali">Hamali Charge (₹)</Label><Input id="lr-hamali" type="number" step="0.01" min="0" value={hamaliAmt} onChange={(e) => setHamaliAmt(e.target.value)} /></div>
              <div className="space-y-1.5"><Label htmlFor="lr-docket">Docket Charge (₹)</Label><Input id="lr-docket" type="number" step="0.01" min="0" value={docketAmt} onChange={(e) => setDocketAmt(e.target.value)} /></div>
              <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-4 sm:col-span-2 lg:col-span-3 flex items-center justify-between">
                <span className="text-sm text-teal-900">Estimated Total (Freight + Hamali + Docket)</span>
                <span className="text-2xl font-bold text-teal-950">{formatINR(estLrTotal)}</span>
              </div>
              <div className="sm:col-span-2 lg:col-span-3"><Button type="submit" size="lg" disabled={busy || !consignorId || !consigneeId}>{busy ? "Booking..." : "Book LR & Create QR"}</Button></div>
            </form>
          </CardContent>
        </Card>
      )}

      {tab === "manifests" && (
        <Card>
          <CardHeader className="space-y-3">
            <div>
              <CardTitle>Loading Manifests</CardTitle>
              <CardDescription>Choose a truck and which booked LRs to load onto this dispatch trip.</CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Input aria-label="Origin Hub" className="w-36" value={originHub} onChange={(e) => setOriginHub(e.target.value)} placeholder="Origin Hub" />
              <Input aria-label="Destination Hub" className="w-36" value={destHub} onChange={(e) => setDestHub(e.target.value)} placeholder="Dest Hub" />
              <Select aria-label="Assign vehicle" className="w-44" value={manifestVehicleId} onChange={(e) => setManifestVehicleId(e.target.value)}>
                <option value="">No vehicle assigned</option>
                {vehicles.filter((v) => v.active).map((v) => (
                  <option key={v.id} value={v.id}>{v.regNumber}</option>
                ))}
              </Select>
              <Button size="sm" onClick={handleManifestBooked} disabled={busy || effectiveManifestLrIds.length === 0}>
                Dispatch ({effectiveManifestLrIds.length}) LR{effectiveManifestLrIds.length === 1 ? "" : "s"}
              </Button>
            </div>
            {bookedLrs.length > 0 && (
              <div className="flex flex-wrap gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs">
                {bookedLrs.map((l) => {
                  const checked = effectiveManifestLrIds.includes(l.id);
                  return (
                    <label key={l.id} className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-slate-200 bg-white px-2.5 py-1">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const base = effectiveManifestLrIds;
                          setSelectedManifestLrIds(
                            e.target.checked ? [...base, l.id] : base.filter((id) => id !== l.id),
                          );
                        }}
                        className="accent-teal-700"
                      />
                      <span className="font-mono font-semibold">{l.lrNumber}</span>
                      <span className="text-slate-500">{l.destinationCity}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </CardHeader>
          <CardContent className="p-0">
            {manifests.length === 0 ? (
              <EmptyState icon={Truck} title="No loading manifests yet" description="Book LRs first, then click Dispatch Booked LRs above to send a truck." />
            ) : (
              <Table>
                <TableHeader><TableRow><TableHead>Manifest</TableHead><TableHead>Route</TableHead><TableHead>Packages</TableHead><TableHead>To-Pay Expected</TableHead><TableHead>Collected</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
                <TableBody>
                  {manifests.map((m) => (
                    <TableRow key={m.id}>
                      <TableCell className="font-mono text-xs">{m.manifestNumber}</TableCell>
                      <TableCell>{m.originHub} → {m.destinationHub}</TableCell>
                      <TableCell>{m.totalPackages}</TableCell>
                      <TableCell>{formatINR(m.totalToPayExpected)}</TableCell>
                      <TableCell className="text-emerald-700">{formatINR(m.totalToPayCollected)}</TableCell>
                      <TableCell><Badge variant={m.status === "RECONCILED" ? "success" : "warning"}>{m.status === "RECONCILED" ? "Settled" : m.status}</Badge></TableCell>
                      <TableCell className="text-right">
                        {logisticsConfig.enableToPayReconciliation && m.status !== "RECONCILED" && (
                          <Button size="sm" variant="outline" disabled={busy} onClick={() => setReconcileTarget({ id: m.id, num: m.manifestNumber, amount: m.totalToPayExpected })}>
                            Confirm Cash Received
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}

      {tab === "vehicles" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>Add Vehicle</CardTitle>
              <CardDescription>Register trucks and assigned drivers for dispatch manifests.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleAddVehicle} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="veh-reg">Registration No. <span className="text-red-600">*</span></Label>
                  <Input id="veh-reg" required placeholder="MH-31-AB-1234" value={vehReg} onChange={(e) => setVehReg(e.target.value.toUpperCase())} />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="veh-type">Vehicle Type</Label>
                    <Input id="veh-type" required value={vehType} onChange={(e) => setVehType(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="veh-cap">Capacity (ton)</Label>
                    <Input id="veh-cap" type="number" step="0.1" min="0.5" required value={vehCap} onChange={(e) => setVehCap(e.target.value)} />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="veh-driver">Driver Name</Label>
                  <Input id="veh-driver" placeholder="Optional" value={vehDriver} onChange={(e) => setVehDriver(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="veh-phone">Driver Phone</Label>
                  <Input id="veh-phone" type="tel" inputMode="tel" placeholder="+919822000000" value={vehPhone} onChange={(e) => setVehPhone(e.target.value)} />
                </div>
                <Button type="submit" className="w-full" disabled={busy}>Save Vehicle</Button>
              </form>
            </CardContent>
          </Card>
          <Card className="lg:col-span-2">
            <CardContent className="p-0">
              {vehicles.length === 0 ? (
                <EmptyState icon={Truck} title="No vehicles registered yet" description="Add your trucks and drivers on the left to manage your fleet." />
              ) : (
                <Table>
                  <TableHeader><TableRow><TableHead>Reg No.</TableHead><TableHead>Type</TableHead><TableHead>Capacity</TableHead><TableHead>Driver</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {vehicles.map((v) => (
                      <TableRow key={v.id}>
                        <TableCell className="font-mono text-xs font-semibold">{v.regNumber}</TableCell>
                        <TableCell>{v.vehicleType}</TableCell>
                        <TableCell className="font-mono">{Number(v.capacityTon).toFixed(1)} t</TableCell>
                        <TableCell>
                          <div className="text-sm">{v.driverName || "—"}</div>
                          {v.driverPhone && <div className="font-mono text-xs text-slate-500">{v.driverPhone}</div>}
                        </TableCell>
                        <TableCell><Badge variant={v.active ? "success" : "secondary"}>{v.active ? "Active" : "Inactive"}</Badge></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "expenses" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>Trip Expense / Driver Bhatta</CardTitle>
              <CardDescription>Works on weak highway internet—saves to this phone until you sync.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleLogExpense} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="exp-type">Expense Type</Label>
                  <Select id="exp-type" value={expType} onChange={(e) => setExpType(e.target.value as typeof expType)}>
                    <option value="DIESEL">Diesel</option>
                    <option value="TOLL">Toll Plaza</option>
                    <option value="DRIVER_BHATTA">Driver Bhatta</option>
                    <option value="REPAIR">Repair</option>
                    <option value="LOADING">Loading</option>
                    <option value="MISC">Other</option>
                  </Select>
                </div>
                <div className="space-y-1.5"><Label htmlFor="exp-amt">Amount (₹)</Label><Input id="exp-amt" type="number" step="0.01" min="0.01" value={expAmt} onChange={(e) => setExpAmt(e.target.value)} /></div>
                <div className="space-y-1.5"><Label htmlFor="exp-loc">Location / Highway</Label><Input id="exp-loc" value={expLoc} onChange={(e) => setExpLoc(e.target.value)} /></div>
                <div className="space-y-1.5"><Label htmlFor="exp-notes">Notes (optional)</Label><Input id="exp-notes" value={expNotes} onChange={(e) => setExpNotes(e.target.value)} /></div>
                <Button type="submit" size="lg" className="w-full" disabled={busy}>Save Expense</Button>
              </form>
              {offlineQueue.length > 0 && (
                <div className="mt-4 space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-sm">
                  <div className="font-semibold text-amber-950">{offlineQueue.length} saved on this device</div>
                  <p className="text-xs text-amber-900">Tap below when internet returns to upload safely without duplicates, or discard an invalid entry.</p>
                  <ul className="space-y-1 text-xs">
                    {offlineQueue.map((item) => (
                      <li key={item.idempotencyKey} className="flex items-center justify-between gap-2 rounded bg-white/80 px-2 py-1">
                        <span>{item.expenseType.replace("_", " ")} • {formatINR(item.amount)}</span>
                        <button
                          type="button"
                          onClick={() => void discardOfflineItem(item.idempotencyKey)}
                          aria-label={`Discard queued ${item.expenseType} expense`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                  <Button size="sm" variant="accent" className="w-full" onClick={syncOfflineQueue} disabled={busy}>
                    <RefreshCw className="h-4 w-4" aria-hidden="true" /> Upload Saved Expenses
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
          <Card className="lg:col-span-2">
            <CardContent className="p-0">
              {expenses.length === 0 ? (
                <EmptyState icon={Fuel} title="No trip expenses yet" description="Drivers can record diesel, toll, or bhatta expenses on the left—even without internet." />
              ) : (
                <Table>
                  <TableHeader><TableRow><TableHead>Type</TableHead><TableHead>Location</TableHead><TableHead>Amount</TableHead><TableHead>Date</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {expenses.map((ex) => (
                      <TableRow key={ex.id}>
                        <TableCell><Badge variant="secondary">{ex.expenseType.replace("_", " ")}</Badge></TableCell>
                        <TableCell>{ex.location ?? "—"}</TableCell>
                        <TableCell className="font-semibold">{formatINR(ex.amount)}</TableCell>
                        <TableCell className="text-xs text-slate-600">{formatDateShort(ex.expenseDate)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(reconcileTarget)}
        title={`Confirm To-Pay cash received for ${reconcileTarget?.num ?? ""}?`}
        description="Confirm the actual To-Pay cash amount received for this manifest before closing it."
        confirmLabel="Yes, Mark Settled"
        busy={busy}
        onCancel={() => setReconcileTarget(null)}
        onConfirm={handleConfirmReconcile}
      >
        <div className="space-y-1.5">
          <Label htmlFor="reconcile-amount">Cash Amount Collected (₹)</Label>
          <Input
            id="reconcile-amount"
            type="number"
            step="0.01"
            min="0"
            value={reconcileTarget?.amount ?? ""}
            onChange={(e) =>
              setReconcileTarget((prev) => (prev ? { ...prev, amount: e.target.value } : null))
            }
          />
        </div>
      </ConfirmDialog>
      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title={`Cancel LR ${cancelTarget?.lrNumber ?? ""}?`}
        description="This voids the booked LR and revokes its QR authenticity seal. This cannot be undone."
        confirmLabel="Cancel LR"
        destructive
        busy={busy}
        onCancel={() => {
          setCancelTarget(null);
          setCancelReason("");
        }}
        onConfirm={handleConfirmCancelLr}
      >
        <div className="space-y-1.5">
          <Label htmlFor="cancel-lr-reason">Cancellation Reason (optional)</Label>
          <Input
            id="cancel-lr-reason"
            maxLength={200}
            placeholder="e.g., Sender cancelled pickup"
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
          />
        </div>
      </ConfirmDialog>
    </div>
  );
}
