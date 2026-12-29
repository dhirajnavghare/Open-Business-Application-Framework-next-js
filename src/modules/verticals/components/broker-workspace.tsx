"use client";

import React, { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Download, Handshake, Plus, Route, Truck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/fields";
import { ConfirmDialog, EmptyState, SearchInput, TabBar } from "@/components/ui/ux";
import { downloadCsv } from "@/lib/csv";
import { addMoney, compareMoney, formatINR } from "@/lib/decimal";
import {
  createBrokerLoadAction,
  createFleetTripAction,
  reconcileFleetTripAction,
  settleBrokerLoadAction,
} from "../actions";
import { computeBrokerLoad, computeFleetTripProfit } from "../math";

export type BrokerLoadRow = {
  id: string;
  slipNumber: string;
  truckNumber: string;
  ownerName: string | null;
  originCity: string;
  destinationCity: string;
  grossFreight: string;
  advancePaid: string;
  dieselDeduction: string;
  dalaliPct: string;
  dalaliAmount: string;
  balancePayable: string;
  status: string;
  createdAt: string;
};

export type FleetTripRow = {
  id: string;
  tripNumber: string;
  vehicleNumber: string;
  routeLabel: string;
  vendorName: string | null;
  revenueAmount: string;
  vendorHireCost: string;
  fuelCost: string;
  tollCost: string;
  otherCost: string;
  netProfit: string;
  reconciled: boolean;
  createdAt: string;
};

export type SimplePartyOption = { id: string; name: string };

export function BrokerWorkspace({
  loads,
  trips,
  parties,
  defaultDalaliPct,
  canFinalize = true,
}: {
  loads: BrokerLoadRow[];
  trips: FleetTripRow[];
  parties: SimplePartyOption[];
  defaultDalaliPct: number;
  canFinalize?: boolean;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"loads" | "trips">("loads");
  const [search, setSearch] = useState("");
  const [isPending, startTransition] = useTransition();
  const [confirmTarget, setConfirmTarget] = useState<{ kind: "settle" | "reconcile"; id: string; label: string } | null>(null);

  // Market-truck broker load form
  const [truckNumber, setTruckNumber] = useState("");
  const [ownerPartyId, setOwnerPartyId] = useState("");
  const [originCity, setOriginCity] = useState("");
  const [destinationCity, setDestinationCity] = useState("");
  const [grossFreight, setGrossFreight] = useState("25000");
  const [advancePaid, setAdvancePaid] = useState("10000");
  const [dieselDeduction, setDieselDeduction] = useState("0");
  const [dalaliPct, setDalaliPct] = useState(String(defaultDalaliPct));

  // Fleet trip P&L form
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [routeLabel, setRouteLabel] = useState("");
  const [vendorPartyId, setVendorPartyId] = useState("");
  const [revenueAmount, setRevenueAmount] = useState("45000");
  const [vendorHireCost, setVendorHireCost] = useState("28000");
  const [fuelCost, setFuelCost] = useState("8500");
  const [tollCost, setTollCost] = useState("1800");
  const [otherCost, setOtherCost] = useState("0");

  const loadPreview = useMemo(() => {
    try {
      return computeBrokerLoad({
        grossFreight: Math.max(0, Number(grossFreight) || 0),
        advancePaid: Math.max(0, Number(advancePaid) || 0),
        dieselDeduction: Math.max(0, Number(dieselDeduction) || 0),
        dalaliPct: Math.max(0, Math.min(50, Number(dalaliPct) || 0)),
      });
    } catch {
      return { gross: "0.00", dalaliAmount: "0.00", balancePayable: "0.00" };
    }
  }, [grossFreight, advancePaid, dieselDeduction, dalaliPct]);

  const tripPreview = useMemo(() => {
    try {
      return computeFleetTripProfit({
        revenueAmount: Math.max(0, Number(revenueAmount) || 0),
        vendorHireCost: Math.max(0, Number(vendorHireCost) || 0),
        fuelCost: Math.max(0, Number(fuelCost) || 0),
        tollCost: Math.max(0, Number(tollCost) || 0),
        otherCost: Math.max(0, Number(otherCost) || 0),
      });
    } catch {
      return { totalCost: "0.00", netProfit: "0.00" };
    }
  }, [revenueAmount, vendorHireCost, fuelCost, tollCost, otherCost]);

  const q = search.trim().toLowerCase();
  const filteredLoads = loads.filter((l) => !q || `${l.slipNumber} ${l.truckNumber} ${l.originCity} ${l.destinationCity} ${l.ownerName ?? ""}`.toLowerCase().includes(q));
  const filteredTrips = trips.filter((t) => !q || `${t.tripNumber} ${t.vehicleNumber} ${t.routeLabel} ${t.vendorName ?? ""}`.toLowerCase().includes(q));

  const openLoadsCount = loads.filter((l) => l.status === "OPEN").length;
  const openBalanceTotal = loads
    .filter((l) => l.status === "OPEN")
    .reduce((sum, l) => addMoney(sum, l.balancePayable), "0.00");
  const totalFleetProfit = trips.reduce((sum, t) => addMoney(sum, t.netProfit), "0.00");

  const submitLoad = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      try {
        const res = await createBrokerLoadAction({
          truckNumber,
          ownerPartyId: ownerPartyId || null,
          originCity,
          destinationCity,
          grossFreight: Number(grossFreight),
          advancePaid: Number(advancePaid) || 0,
          dieselDeduction: Number(dieselDeduction) || 0,
          dalaliPct: Number(dalaliPct) || 0,
        });
        toast.success(`Slip ${res.slipNumber} created. Balance payable ${formatINR(res.balancePayable)}.`);
        setTruckNumber("");
        setOriginCity("");
        setDestinationCity("");
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not save truck hire slip.");
      }
    });
  };

  const submitTrip = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      try {
        const res = await createFleetTripAction({
          vehicleNumber,
          routeLabel,
          vendorPartyId: vendorPartyId || null,
          revenueAmount: Number(revenueAmount) || 0,
          vendorHireCost: Number(vendorHireCost) || 0,
          fuelCost: Number(fuelCost) || 0,
          tollCost: Number(tollCost) || 0,
          otherCost: Number(otherCost) || 0,
        });
        toast.success(`Trip ${res.tripNumber} saved. Net profit ${formatINR(res.netProfit)}.`);
        setVehicleNumber("");
        setRouteLabel("");
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not save fleet trip.");
      }
    });
  };

  const handleConfirm = async () => {
    if (!confirmTarget) return;
    startTransition(async () => {
      try {
        if (confirmTarget.kind === "settle") {
          await settleBrokerLoadAction(confirmTarget.id);
          toast.success(`${confirmTarget.label} marked as settled.`);
        } else {
          await reconcileFleetTripAction(confirmTarget.id);
          toast.success(`${confirmTarget.label} marked as reconciled.`);
        }
        setConfirmTarget(null);
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Action failed. Please try again.");
      }
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Freight Broker & Fleet P&L</h1>
        <p className="mt-1 text-sm text-slate-600">
          Record market-truck hire slips with dalali commission and track net profit on every vendor line-haul trip.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Open Truck Slips</CardDescription>
            <CardTitle className="text-2xl">{openLoadsCount}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Unsettled Balance Payable</CardDescription>
            <CardTitle className="text-2xl">{formatINR(openBalanceTotal)}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Line-Haul Profit</CardDescription>
            <CardTitle className={`text-2xl ${compareMoney(totalFleetProfit, "0.00") < 0 ? "text-red-700" : "text-emerald-700"}`}>
              {formatINR(totalFleetProfit)}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <TabBar
          ariaLabel="Broker and Fleet sections"
          active={tab}
          onChange={setTab}
          tabs={[
            { key: "loads", label: "Truck Hire Slips (Dalali)", icon: Handshake, badge: loads.length },
            { key: "trips", label: "Fleet Trips & P&L", icon: Route, badge: trips.length },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder={tab === "loads" ? "Search slip, truck, or city..." : "Search trip, vehicle, or route..."}
            label="Search freight records"
            className="sm:w-64"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              if (tab === "loads") {
                downloadCsv(
                  "broker-hire-slips.csv",
                  ["Slip", "Date", "Truck", "Owner", "From", "To", "Gross Freight", "Advance", "Diesel", "Dalali %", "Dalali Amt", "Balance", "Status"],
                  filteredLoads.map((l) => [l.slipNumber, l.createdAt, l.truckNumber, l.ownerName ?? "", l.originCity, l.destinationCity, l.grossFreight, l.advancePaid, l.dieselDeduction, l.dalaliPct, l.dalaliAmount, l.balancePayable, l.status]),
                );
              } else {
                downloadCsv(
                  "fleet-trips-pl.csv",
                  ["Trip", "Date", "Vehicle", "Route", "Vendor", "Revenue", "Vendor Hire", "Fuel", "Toll", "Other", "Net Profit", "Reconciled"],
                  filteredTrips.map((t) => [t.tripNumber, t.createdAt, t.vehicleNumber, t.routeLabel, t.vendorName ?? "", t.revenueAmount, t.vendorHireCost, t.fuelCost, t.tollCost, t.otherCost, t.netProfit, t.reconciled ? "YES" : "NO"]),
                );
              }
            }}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
          </Button>
        </div>
      </div>

      {tab === "loads" ? (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Plus className="h-4 w-4 text-[var(--obaf-primary)]" aria-hidden="true" /> New Market-Truck Slip</CardTitle>
              <CardDescription>Advances, diesel, and dalali commission are deducted automatically.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={submitLoad} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1.5">
                  <Label htmlFor="brk-truck">Truck Number</Label>
                  <Input id="brk-truck" required value={truckNumber} onChange={(e) => setTruckNumber(e.target.value)} placeholder="MH31CQ1234" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="brk-owner">Truck Owner (optional)</Label>
                  <Select id="brk-owner" value={ownerPartyId} onChange={(e) => setOwnerPartyId(e.target.value)}>
                    <option value="">Walk-in / Market Owner</option>
                    {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="brk-origin">From City</Label>
                  <Input id="brk-origin" required value={originCity} onChange={(e) => setOriginCity(e.target.value)} placeholder="Nagpur" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="brk-dest">To City</Label>
                  <Input id="brk-dest" required value={destinationCity} onChange={(e) => setDestinationCity(e.target.value)} placeholder="Pune" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="brk-gross">Gross Freight (₹)</Label>
                  <Input id="brk-gross" type="number" step="0.01" min="1" required value={grossFreight} onChange={(e) => setGrossFreight(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="brk-adv">Advance Paid (₹)</Label>
                  <Input id="brk-adv" type="number" step="0.01" min="0" value={advancePaid} onChange={(e) => setAdvancePaid(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="brk-diesel">Diesel Deduction (₹)</Label>
                  <Input id="brk-diesel" type="number" step="0.01" min="0" value={dieselDeduction} onChange={(e) => setDieselDeduction(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="brk-pct">Dalali Commission (%)</Label>
                  <Input id="brk-pct" type="number" step="0.01" min="0" max="50" value={dalaliPct} onChange={(e) => setDalaliPct(e.target.value)} />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 p-3.5 sm:col-span-2 lg:col-span-4 border border-slate-200">
                  <div className="flex flex-wrap gap-6 text-sm">
                    <div>
                      <span className="text-slate-500">Dalali Earned: </span>
                      <span className="font-semibold text-teal-800">{formatINR(loadPreview.dalaliAmount)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Balance Payable to Truck: </span>
                      <span className="font-bold text-slate-900">{formatINR(loadPreview.balancePayable)}</span>
                    </div>
                  </div>
                  <Button type="submit" disabled={isPending}>{isPending ? "Saving..." : "Save Hire Slip"}</Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Truck Hire Register</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {filteredLoads.length === 0 ? (
                <EmptyState icon={Truck} title="No truck hire slips yet" description="Add your first market-truck hire slip above to calculate dalali and track pending balances." />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Slip</TableHead>
                      <TableHead>Truck & Route</TableHead>
                      <TableHead className="text-right">Freight</TableHead>
                      <TableHead className="text-right">Dalali</TableHead>
                      <TableHead className="text-right">Balance</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredLoads.map((l) => (
                      <TableRow key={l.id}>
                        <TableCell>
                          <div className="font-mono text-xs font-semibold text-slate-900">{l.slipNumber}</div>
                          <div className="text-xs text-slate-500">{l.createdAt}</div>
                        </TableCell>
                        <TableCell>
                          <div className="font-medium">{l.truckNumber}</div>
                          <div className="text-xs text-slate-500">{l.originCity} → {l.destinationCity}{l.ownerName ? ` • ${l.ownerName}` : ""}</div>
                        </TableCell>
                        <TableCell className="text-right font-mono">{formatINR(l.grossFreight)}</TableCell>
                        <TableCell className="text-right font-mono text-teal-800">{formatINR(l.dalaliAmount)} ({l.dalaliPct}%)</TableCell>
                        <TableCell className="text-right font-mono font-semibold">{formatINR(l.balancePayable)}</TableCell>
                        <TableCell>
                          <Badge variant={l.status === "SETTLED" ? "success" : "warning"}>{l.status}</Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          {l.status === "OPEN" ? (
                            canFinalize ? (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={isPending}
                                onClick={() => setConfirmTarget({ kind: "settle", id: l.id, label: l.slipNumber })}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Settle
                              </Button>
                            ) : (
                              <span className="text-xs text-slate-400">Open</span>
                            )
                          ) : (
                            <span className="text-xs text-slate-400">Paid</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      ) : (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Plus className="h-4 w-4 text-[var(--obaf-primary)]" aria-hidden="true" /> New Line-Haul Trip</CardTitle>
              <CardDescription>Compare customer freight revenue against vendor hire, fuel, and toll expenses.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={submitTrip} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1.5">
                  <Label htmlFor="trp-veh">Vehicle Number</Label>
                  <Input id="trp-veh" required value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value)} placeholder="MH40BL8821" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="trp-route">Route Label</Label>
                  <Input id="trp-route" required value={routeLabel} onChange={(e) => setRouteLabel(e.target.value)} placeholder="Nagpur – Raipur" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="trp-vendor">Vendor (optional)</Label>
                  <Select id="trp-vendor" value={vendorPartyId} onChange={(e) => setVendorPartyId(e.target.value)}>
                    <option value="">Own Vehicle / Direct</option>
                    {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="trp-rev">Revenue Billed (₹)</Label>
                  <Input id="trp-rev" type="number" step="0.01" min="0" required value={revenueAmount} onChange={(e) => setRevenueAmount(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="trp-hire">Vendor Hire Cost (₹)</Label>
                  <Input id="trp-hire" type="number" step="0.01" min="0" value={vendorHireCost} onChange={(e) => setVendorHireCost(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="trp-fuel">Fuel Cost (₹)</Label>
                  <Input id="trp-fuel" type="number" step="0.01" min="0" value={fuelCost} onChange={(e) => setFuelCost(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="trp-toll">Toll Cost (₹)</Label>
                  <Input id="trp-toll" type="number" step="0.01" min="0" value={tollCost} onChange={(e) => setTollCost(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="trp-other">Other Cost (₹)</Label>
                  <Input id="trp-other" type="number" step="0.01" min="0" value={otherCost} onChange={(e) => setOtherCost(e.target.value)} />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 p-3.5 sm:col-span-2 lg:col-span-4 border border-slate-200">
                  <div className="flex flex-wrap gap-6 text-sm">
                    <div>
                      <span className="text-slate-500">Total Cost: </span>
                      <span className="font-semibold text-slate-900">{formatINR(tripPreview.totalCost)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Estimated Net Profit: </span>
                      <span className={`font-bold ${Number(tripPreview.netProfit) < 0 ? "text-red-700" : "text-emerald-700"}`}>
                        {formatINR(tripPreview.netProfit)}
                      </span>
                    </div>
                  </div>
                  <Button type="submit" disabled={isPending}>{isPending ? "Saving..." : "Save Fleet Trip"}</Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Trip Profit & Loss Register</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {filteredTrips.length === 0 ? (
                <EmptyState icon={Route} title="No fleet trips logged" description="Add a line-haul trip above to compare revenue against vendor hire, fuel, and toll costs." />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Trip</TableHead>
                      <TableHead>Vehicle & Route</TableHead>
                      <TableHead className="text-right">Revenue</TableHead>
                      <TableHead className="text-right">Costs</TableHead>
                      <TableHead className="text-right">Net Profit</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredTrips.map((t) => {
                      const costs = addMoney(addMoney(t.vendorHireCost, t.fuelCost), addMoney(t.tollCost, t.otherCost));
                      return (
                        <TableRow key={t.id}>
                          <TableCell>
                            <div className="font-mono text-xs font-semibold text-slate-900">{t.tripNumber}</div>
                            <div className="text-xs text-slate-500">{t.createdAt}</div>
                          </TableCell>
                          <TableCell>
                            <div className="font-medium">{t.vehicleNumber}</div>
                            <div className="text-xs text-slate-500">{t.routeLabel}{t.vendorName ? ` • ${t.vendorName}` : ""}</div>
                          </TableCell>
                          <TableCell className="text-right font-mono">{formatINR(t.revenueAmount)}</TableCell>
                          <TableCell className="text-right font-mono text-slate-600">{formatINR(costs)}</TableCell>
                          <TableCell className={`text-right font-mono font-semibold ${Number(t.netProfit) < 0 ? "text-red-700" : "text-emerald-700"}`}>
                            {formatINR(t.netProfit)}
                          </TableCell>
                          <TableCell>
                            <Badge variant={t.reconciled ? "success" : "secondary"}>{t.reconciled ? "Reconciled" : "Pending"}</Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            {!t.reconciled ? (
                              canFinalize ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={isPending}
                                  onClick={() => setConfirmTarget({ kind: "reconcile", id: t.id, label: t.tripNumber })}
                                >
                                  Reconcile
                                </Button>
                              ) : (
                                <span className="text-xs text-slate-400">Pending</span>
                              )
                            ) : (
                              <span className="text-xs text-slate-400">Done</span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={!!confirmTarget}
        title={confirmTarget?.kind === "settle" ? "Settle Truck Hire Slip?" : "Reconcile Fleet Trip?"}
        description={
          confirmTarget?.kind === "settle"
            ? `Confirm that balance payment for ${confirmTarget.label} has been completed.`
            : `Confirm that vendor hire, fuel, and toll expenses for ${confirmTarget?.label} are verified.`
        }
        confirmLabel={confirmTarget?.kind === "settle" ? "Mark Settled" : "Mark Reconciled"}
        busy={isPending}
        onCancel={() => setConfirmTarget(null)}
        onConfirm={handleConfirm}
      />
    </div>
  );
}
