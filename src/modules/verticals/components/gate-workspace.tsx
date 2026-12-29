"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Clock, Download, LogOut, Plus, Truck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/fields";
import { ConfirmDialog, EmptyState, SearchInput } from "@/components/ui/ux";
import { downloadCsv } from "@/lib/csv";
import { addMoney, formatINR } from "@/lib/decimal";
import { gateCheckInAction, gateCheckOutAction } from "../actions";

export type GateEntryRow = {
  id: string;
  passNumber: string;
  vehicleNumber: string;
  transporterName: string;
  driverPhone: string | null;
  purpose: string;
  dockNumber: string | null;
  freeHours: number;
  detentionRatePerHr: string;
  gateInAt: string;
  gateOutAt: string | null;
  tatMinutes: number | null;
  detentionAmount: string;
  status: string;
  notes: string | null;
};

export function GateWorkspace({
  entries,
  defaultFreeHours,
  defaultDetentionRate,
}: {
  entries: GateEntryRow[];
  defaultFreeHours: number;
  defaultDetentionRate: number;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [isPending, startTransition] = useTransition();
  const [checkoutTarget, setCheckoutTarget] = useState<GateEntryRow | null>(null);

  const [vehicleNumber, setVehicleNumber] = useState("");
  const [transporterName, setTransporterName] = useState("");
  const [driverPhone, setDriverPhone] = useState("");
  const [purpose, setPurpose] = useState<"INWARD" | "OUTWARD">("INWARD");
  const [dockNumber, setDockNumber] = useState("D-01");
  const [freeHours, setFreeHours] = useState(String(defaultFreeHours));
  const [detentionRatePerHr, setDetentionRatePerHr] = useState(String(defaultDetentionRate));
  const [notes, setNotes] = useState("");

  const insideCount = entries.filter((e) => e.status === "INSIDE").length;
  const exitedEntries = entries.filter((e) => e.status === "EXITED" && e.tatMinutes !== null);
  const avgTat = exitedEntries.length
    ? Math.round(exitedEntries.reduce((sum, e) => sum + (e.tatMinutes ?? 0), 0) / exitedEntries.length)
    : 0;
  const totalDetention = entries.reduce((sum, e) => addMoney(sum, e.detentionAmount), "0.00");

  const q = search.trim().toLowerCase();
  const filtered = entries.filter((e) => !q || `${e.passNumber} ${e.vehicleNumber} ${e.transporterName} ${e.dockNumber ?? ""}`.toLowerCase().includes(q));

  const handleCheckIn = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      try {
        const res = await gateCheckInAction({
          vehicleNumber,
          transporterName,
          driverPhone,
          purpose,
          dockNumber,
          freeHours: Number(freeHours) || defaultFreeHours,
          detentionRatePerHr: Number(detentionRatePerHr) || 0,
          notes,
        });
        toast.success(`Gate pass ${res.passNumber} issued.`);
        setVehicleNumber("");
        setTransporterName("");
        setDriverPhone("");
        setNotes("");
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not check in vehicle.");
      }
    });
  };

  const handleCheckOut = (id: string, passNumber: string) => {
    startTransition(async () => {
      try {
        const res = await gateCheckOutAction(id);
        toast.success(`${passNumber} exited. TAT ${res.tatMinutes} min, detention ${formatINR(res.detentionAmount)}.`);
        setCheckoutTarget(null);
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not check out vehicle.");
      }
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Warehouse Gate-In & Dock TAT</h1>
        <p className="mt-1 text-sm text-slate-600">
          Time-stamp every truck entering and exiting the yard to compute turnaround minutes and detention proof automatically.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Vehicles Inside Yard</CardDescription>
            <CardTitle className="text-2xl">{insideCount}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Average Turnaround (TAT)</CardDescription>
            <CardTitle className="text-2xl">{avgTat} min</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Detention Logged</CardDescription>
            <CardTitle className="text-2xl text-amber-800">{formatINR(totalDetention)}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Plus className="h-4 w-4 text-[var(--obaf-primary)]" aria-hidden="true" /> Gate Check-In</CardTitle>
          <CardDescription>Detention charges apply only after the free waiting hours expire.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCheckIn} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="gat-veh">Vehicle Number</Label>
              <Input id="gat-veh" required value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value)} placeholder="MH31DK4420" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gat-tr">Transporter Name</Label>
              <Input id="gat-tr" required value={transporterName} onChange={(e) => setTransporterName(e.target.value)} placeholder="Vidarbha Roadlines" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gat-phone">Driver Phone</Label>
              <Input id="gat-phone" value={driverPhone} onChange={(e) => setDriverPhone(e.target.value)} placeholder="98XXXXXXXX" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gat-purpose">Purpose</Label>
              <Select id="gat-purpose" value={purpose} onChange={(e) => setPurpose(e.target.value as "INWARD" | "OUTWARD")}>
                <option value="INWARD">Inward Unloading</option>
                <option value="OUTWARD">Outward Loading</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gat-dock">Dock Number</Label>
              <Input id="gat-dock" value={dockNumber} onChange={(e) => setDockNumber(e.target.value)} placeholder="D-01" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gat-free">Free Waiting (Hours)</Label>
              <Input id="gat-free" type="number" min="1" max="72" value={freeHours} onChange={(e) => setFreeHours(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gat-rate">Detention Rate / Hr (₹)</Label>
              <Input id="gat-rate" type="number" min="0" step="10" value={detentionRatePerHr} onChange={(e) => setDetentionRatePerHr(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gat-notes">Notes (optional)</Label>
              <Input id="gat-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Seal intact" />
            </div>
            <div className="flex justify-end sm:col-span-2 lg:col-span-4">
              <Button type="submit" disabled={isPending}>{isPending ? "Checking In..." : "Issue Gate-In Pass"}</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Yard Register</CardTitle>
            <CardDescription>Click Check Out when the truck leaves to calculate final TAT and detention.</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput value={search} onChange={setSearch} placeholder="Search vehicle, pass, dock..." label="Search gate entries" className="sm:w-64" />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                downloadCsv(
                  "gate-tat-register.csv",
                  ["Pass", "Vehicle", "Transporter", "Purpose", "Dock", "Gate In", "Gate Out", "TAT Min", "Detention", "Status"],
                  filtered.map((e) => [e.passNumber, e.vehicleNumber, e.transporterName, e.purpose, e.dockNumber ?? "", e.gateInAt, e.gateOutAt ?? "", e.tatMinutes ?? "", e.detentionAmount, e.status]),
                )
              }
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {filtered.length === 0 ? (
            <EmptyState icon={Truck} title="No vehicles logged" description="Check in your first vehicle above to start tracking dock turnaround times." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Pass</TableHead>
                  <TableHead>Vehicle & Transporter</TableHead>
                  <TableHead>Dock / Type</TableHead>
                  <TableHead>In / Out</TableHead>
                  <TableHead className="text-right">TAT</TableHead>
                  <TableHead className="text-right">Detention</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell className="font-mono text-xs font-semibold">{entry.passNumber}</TableCell>
                    <TableCell>
                      <div className="font-medium">{entry.vehicleNumber}</div>
                      <div className="text-xs text-slate-500">{entry.transporterName}{entry.driverPhone ? ` • ${entry.driverPhone}` : ""}</div>
                    </TableCell>
                    <TableCell>
                      <div className="text-sm">{entry.dockNumber ?? "—"}</div>
                      <div className="text-xs text-slate-500">{entry.purpose}</div>
                    </TableCell>
                    <TableCell className="text-xs">
                      <div>In: {entry.gateInAt}</div>
                      <div className="text-slate-500">Out: {entry.gateOutAt ?? "Still inside"}</div>
                    </TableCell>
                    <TableCell className="text-right font-mono text-sm">
                      {entry.tatMinutes !== null ? `${entry.tatMinutes} min` : (
                        <span className="inline-flex items-center gap-1 text-xs text-amber-700"><Clock className="h-3.5 w-3.5" aria-hidden="true" /> Live</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right font-mono font-semibold text-amber-800">{formatINR(entry.detentionAmount)}</TableCell>
                    <TableCell>
                      <Badge variant={entry.status === "INSIDE" ? "warning" : "success"}>{entry.status === "INSIDE" ? "Inside" : "Exited"}</Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      {entry.status === "INSIDE" ? (
                        <Button size="sm" variant="outline" disabled={isPending} onClick={() => setCheckoutTarget(entry)}>
                          <LogOut className="h-3.5 w-3.5" aria-hidden="true" /> Check Out
                        </Button>
                      ) : (
                        <span className="text-xs text-slate-600">Closed</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <ConfirmDialog
        open={Boolean(checkoutTarget)}
        title={`Check out ${checkoutTarget?.vehicleNumber ?? ""}?`}
        description={`This closes gate pass ${checkoutTarget?.passNumber ?? ""} now and locks final turnaround minutes and detention charges.`}
        confirmLabel="Confirm Check Out"
        busy={isPending}
        onCancel={() => setCheckoutTarget(null)}
        onConfirm={() => {
          if (checkoutTarget) handleCheckOut(checkoutTarget.id, checkoutTarget.passNumber);
        }}
      />
    </div>
  );
}
