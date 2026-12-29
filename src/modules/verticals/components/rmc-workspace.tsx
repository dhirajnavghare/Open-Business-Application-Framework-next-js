"use client";

import React, { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Download, Plus, Truck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/fields";
import { EmptyState, SearchInput } from "@/components/ui/ux";
import { downloadCsv } from "@/lib/csv";
import { formatINR, mulQtyByRate } from "@/lib/decimal";
import { confirmRmcDeliveryAction, createRmcChalanAction } from "../actions";
import type { SimplePartyOption } from "./broker-workspace";

export type RmcChalanRow = {
  id: string;
  chalanNumber: string;
  partyName: string | null;
  siteName: string;
  mixGrade: string;
  mixerVehicle: string;
  qtyCum: string;
  ratePerCum: string;
  totalAmount: string;
  slumpMm: string | null;
  status: string;
  receivedBy: string | null;
  receivedAt: string | null;
  createdAt: string;
};

export function RmcWorkspace({
  chalans,
  parties,
  defaultRatePerCum,
}: {
  chalans: RmcChalanRow[];
  parties: SimplePartyOption[];
  defaultRatePerCum: number;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [isPending, startTransition] = useTransition();
  const [receivingId, setReceivingId] = useState<string | null>(null);
  const [receiverName, setReceiverName] = useState("");

  const [partyId, setPartyId] = useState("");
  const [siteName, setSiteName] = useState("");
  const [mixGrade, setMixGrade] = useState("M25");
  const [mixerVehicle, setMixerVehicle] = useState("");
  const [qtyCum, setQtyCum] = useState("6");
  const [ratePerCum, setRatePerCum] = useState(String(defaultRatePerCum));
  const [slumpMm, setSlumpMm] = useState("100");

  const estTotal = useMemo(() => {
    try {
      return mulQtyByRate(Math.max(0, Number(qtyCum) || 0), Math.max(0, Number(ratePerCum) || 0));
    } catch {
      return "0.00";
    }
  }, [qtyCum, ratePerCum]);

  const siteTotals = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of chalans) {
      map.set(c.siteName, (map.get(c.siteName) ?? 0) + Number(c.qtyCum));
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5);
  }, [chalans]);

  const totalCum = chalans.reduce((sum, c) => sum + Number(c.qtyCum), 0);
  const q = search.trim().toLowerCase();
  const filtered = chalans.filter((c) => !q || `${c.chalanNumber} ${c.siteName} ${c.mixGrade} ${c.mixerVehicle} ${c.partyName ?? ""}`.toLowerCase().includes(q));

  const submitChalan = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      try {
        const res = await createRmcChalanAction({
          partyId: partyId || null,
          siteName,
          mixGrade,
          mixerVehicle,
          qtyCum: Number(qtyCum),
          ratePerCum: Number(ratePerCum) || 0,
          slumpMm,
        });
        toast.success(`Chalan ${res.chalanNumber} dispatched (${formatINR(res.totalAmount)}).`);
        setMixerVehicle("");
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not dispatch chalan.");
      }
    });
  };

  const confirmDelivery = (id: string, chalanNumber: string) => {
    if (receiverName.trim().length < 2) {
      toast.error("Please enter the site receiver name.");
      return;
    }
    startTransition(async () => {
      try {
        await confirmRmcDeliveryAction({ id, receivedBy: receiverName.trim() });
        toast.success(`${chalanNumber} marked received by ${receiverName.trim()}.`);
        setReceivingId(null);
        setReceiverName("");
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not confirm delivery.");
      }
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">RMC & Site Material Chalans</h1>
        <p className="mt-1 text-sm text-slate-600">
          Issue concrete and building-material chalans, track mixer deliveries, and monitor cumulative m³ per site.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Chalans</CardDescription>
            <CardTitle className="text-2xl">{chalans.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Quantity Dispatched</CardDescription>
            <CardTitle className="text-2xl">{totalCum.toFixed(2)} m³</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Pending Site Confirmation</CardDescription>
            <CardTitle className="text-2xl">{chalans.filter((c) => c.status === "DISPATCHED").length}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      {siteTotals.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Site-Wise Quantity Summary (Top Sites)</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {siteTotals.map(([site, qty]) => (
              <Badge key={site} variant="pqc" className="px-3 py-1 text-xs">
                {site}: <span className="font-mono font-semibold">{qty.toFixed(2)} m³</span>
              </Badge>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Plus className="h-4 w-4 text-[var(--obaf-primary)]" aria-hidden="true" /> Dispatch RMC / Material Chalan</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={submitChalan} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="rmc-site">Site Name</Label>
              <Input id="rmc-site" required value={siteName} onChange={(e) => setSiteName(e.target.value)} placeholder="MIHAN Tower B" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rmc-party">Contractor / Buyer (optional)</Label>
              <Select id="rmc-party" value={partyId} onChange={(e) => setPartyId(e.target.value)}>
                <option value="">Direct Site</option>
                {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rmc-grade">Mix Grade / Material</Label>
              <Input id="rmc-grade" required value={mixGrade} onChange={(e) => setMixGrade(e.target.value)} placeholder="M25" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rmc-veh">Mixer / Tipper No.</Label>
              <Input id="rmc-veh" required value={mixerVehicle} onChange={(e) => setMixerVehicle(e.target.value)} placeholder="MH40N5512" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rmc-qty">Quantity (m³)</Label>
              <Input id="rmc-qty" type="number" step="0.01" min="0.01" required value={qtyCum} onChange={(e) => setQtyCum(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rmc-rate">Rate per m³ (₹)</Label>
              <Input id="rmc-rate" type="number" step="0.01" min="0" required value={ratePerCum} onChange={(e) => setRatePerCum(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rmc-slump">Slump (mm, optional)</Label>
              <Input id="rmc-slump" value={slumpMm} onChange={(e) => setSlumpMm(e.target.value)} placeholder="100" />
            </div>
            <div className="flex flex-col justify-end">
              <Button type="submit" disabled={isPending}>{isPending ? "Saving..." : `Dispatch (${formatINR(estTotal)})`}</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Dispatch Register</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput value={search} onChange={setSearch} placeholder="Search chalan, site, grade..." label="Search chalans" className="sm:w-64" />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                downloadCsv(
                  "rmc-chalans.csv",
                  ["Chalan", "Date", "Site", "Contractor", "Grade", "Vehicle", "Qty m3", "Rate", "Total", "Status", "Received By"],
                  filtered.map((c) => [c.chalanNumber, c.createdAt, c.siteName, c.partyName ?? "", c.mixGrade, c.mixerVehicle, c.qtyCum, c.ratePerCum, c.totalAmount, c.status, c.receivedBy ?? ""]),
                )
              }
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {filtered.length === 0 ? (
            <EmptyState icon={Truck} title="No chalans dispatched yet" description="Create your first concrete or material chalan above." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Chalan</TableHead>
                  <TableHead>Site & Grade</TableHead>
                  <TableHead>Vehicle</TableHead>
                  <TableHead className="text-right">Qty (m³)</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell>
                      <div className="font-mono text-xs font-semibold">{c.chalanNumber}</div>
                      <div className="text-xs text-slate-500">{c.createdAt}</div>
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">{c.siteName}</div>
                      <div className="text-xs text-slate-500">{c.mixGrade}{c.slumpMm ? ` • Slump ${c.slumpMm}mm` : ""}{c.partyName ? ` • ${c.partyName}` : ""}</div>
                    </TableCell>
                    <TableCell className="font-mono text-xs">{c.mixerVehicle}</TableCell>
                    <TableCell className="text-right font-mono">{Number(c.qtyCum).toFixed(2)}</TableCell>
                    <TableCell className="text-right font-mono font-semibold">{formatINR(c.totalAmount)}</TableCell>
                    <TableCell>
                      <Badge variant={c.status === "RECEIVED" ? "success" : "warning"}>{c.status}</Badge>
                      {c.receivedBy && <div className="mt-0.5 text-[11px] text-slate-500">By {c.receivedBy}</div>}
                    </TableCell>
                    <TableCell className="text-right">
                      {c.status === "DISPATCHED" ? (
                        receivingId === c.id ? (
                          <div className="flex items-center justify-end gap-1.5">
                            <Input
                              value={receiverName}
                              onChange={(e) => setReceiverName(e.target.value)}
                              placeholder="Site engineer"
                              aria-label="Received by name"
                              className="h-9 w-32 text-xs sm:h-8"
                            />
                            <Button size="sm" disabled={isPending} onClick={() => confirmDelivery(c.id, c.chalanNumber)}>Save</Button>
                            <Button size="sm" variant="ghost" onClick={() => setReceivingId(null)}>Cancel</Button>
                          </div>
                        ) : (
                          <Button size="sm" variant="outline" onClick={() => { setReceivingId(c.id); setReceiverName(""); }}>
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Received
                          </Button>
                        )
                      ) : (
                        <span className="text-xs text-slate-400">Confirmed</span>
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
  );
}
