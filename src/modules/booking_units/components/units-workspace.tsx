"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Grid3x3, Map, Zap, ZoomIn, ZoomOut, Plus, CheckCircle2 } from "lucide-react";
import {
  bookUnitAction,
  createUnitGroupAction,
  recordMeterReadingAction,
  releaseUnitHoldAction,
} from "@/modules/booking_units/actions";
import { useTerminology } from "@/components/providers/terminology-provider";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/fields";
import { formatINR } from "@/lib/decimal";
import { formatDateTime } from "@/lib/utils";

type UnitsProps = {
  gridMode: "STUDY_SEATS" | "PG_ROOMS" | "PLOT_LAYOUT";
  defaultElectricityRate: number;
  groups: Array<{ id: string; name: string; groupType: string; layoutWidth: number; layoutHeight: number }>;
  units: Array<{
    id: string;
    groupId: string;
    code: string;
    label: string;
    unitType: string;
    areaSqft: string;
    monthlyRent: string;
    basePrice: string;
    status: string;
    svgX: number;
    svgY: number;
    svgW: number;
    svgH: number;
  }>;
  bookings: Array<{
    id: string;
    bookingNumber: string;
    unitCode: string;
    partyName: string;
    bookingType: string;
    holdExpiresAt: Date | string | null;
    amount: string;
    status: string;
  }>;
  meterReadings: Array<{
    id: string;
    meterCode: string;
    previousReading: string;
    currentReading: string;
    consumedUnits: string;
    totalCharge: string;
    splitCount: number;
    perOccupantShare: string;
  }>;
  parties: Array<{ id: string; name: string }>;
};

const STATUS_STYLE: Record<string, string> = {
  AVAILABLE: "bg-emerald-50 border-emerald-400 text-emerald-900",
  HELD: "bg-amber-50 border-amber-400 text-amber-900",
  OCCUPIED: "bg-sky-50 border-sky-400 text-sky-900",
  SOLD: "bg-slate-200 border-slate-500 text-slate-800",
  MAINTENANCE: "bg-red-50 border-red-300 text-red-800",
};

const SVG_FILL: Record<string, string> = {
  AVAILABLE: "#d1fae5",
  HELD: "#fef3c7",
  OCCUPIED: "#e0f2fe",
  SOLD: "#e2e8f0",
  MAINTENANCE: "#fee2e2",
};

export function UnitsWorkspace({
  gridMode,
  defaultElectricityRate,
  groups,
  units,
  bookings,
  meterReadings,
  parties,
}: UnitsProps) {
  const router = useRouter();
  const { t } = useTerminology();
  const unitTerm = t("unit", "Unit");
  const partyTerm = t("party", "Customer");

  const [tab, setTab] = useState<"grid" | "bookings" | "meters" | "create">("grid");
  const [selectedGroupId, setSelectedGroupId] = useState(groups[0]?.id ?? "");
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [busy, setBusy] = useState(false);

  // Booking form
  const [partyId, setPartyId] = useState(parties[0]?.id ?? "");
  const [confirmNow, setConfirmNow] = useState(false);
  const [shiftName, setShiftName] = useState("Morning (6AM–2PM)");
  const [amount, setAmount] = useState("1000");

  // Group creation
  const [gName, setGName] = useState("");
  const [gType, setGType] = useState<"STUDY_ROOM" | "PG_FLOOR" | "PLOT_LAYOUT">(
    gridMode === "PLOT_LAYOUT" ? "PLOT_LAYOUT" : gridMode === "PG_ROOMS" ? "PG_FLOOR" : "STUDY_ROOM",
  );
  const [gCount, setGCount] = useState("18");
  const [gPrefix, setGPrefix] = useState(gridMode === "PLOT_LAYOUT" ? "P" : "S");

  // Meter form
  const [meterCode, setMeterCode] = useState("MTR-FL1");
  const [prevRead, setPrevRead] = useState("1200");
  const [currRead, setCurrRead] = useState("1350");
  const [ratePerUnit, setRatePerUnit] = useState(String(defaultElectricityRate));

  const activeGroup = groups.find((g) => g.id === selectedGroupId) ?? groups[0];
  const groupUnits = activeGroup ? units.filter((u) => u.groupId === activeGroup.id) : [];
  const selectedUnit = units.find((u) => u.id === selectedUnitId);

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUnit || !partyId) {
      toast.error(`Select an available ${unitTerm} and ${partyTerm}.`);
      return;
    }
    setBusy(true);
    try {
      const bookingType =
        activeGroup?.groupType === "PLOT_LAYOUT"
          ? confirmNow
            ? "PLOT_SALE"
            : "PLOT_HOLD"
          : activeGroup?.groupType === "PG_FLOOR"
            ? "BED_STAY"
            : "SHIFT_SEAT";
      const res = await bookUnitAction({
        unitId: selectedUnit.id,
        partyId,
        bookingType,
        shiftName,
        amount: Number(amount),
        depositAmount: 0,
        confirmImmediately: confirmNow,
      });
      toast.success(`${res.bookingNumber} locked atomically (${res.status})!`);
      setSelectedUnitId(null);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Booking failed");
    } finally {
      setBusy(false);
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await createUnitGroupAction({
        name: gName,
        groupType: gType,
        unitCount: Number(gCount),
        prefix: gPrefix,
        monthlyRent: 1000,
      });
      toast.success("Unit layout created.");
      setSelectedGroupId(res.groupId);
      setGName("");
      setTab("grid");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(false);
    }
  };

  const handleMeter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroup) return;
    setBusy(true);
    try {
      const res = await recordMeterReadingAction({
        groupId: activeGroup.id,
        meterCode,
        previousReading: Number(prevRead),
        currentReading: Number(currRead),
        ratePerUnit: Number(ratePerUnit),
      });
      toast.success(`Total ₹${res.totalCharge} split across ${res.splitCount} occupant(s) → ₹${res.perOccupantShare} each!`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Meter split failed");
    } finally {
      setBusy(false);
    }
  };

  const handleRelease = async (id: string) => {
    setBusy(true);
    try {
      await releaseUnitHoldAction(id);
      toast.success("Hold released — unit is now AVAILABLE.");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Release failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {t("units", "Units, Seats & Plot Map")}
          </h1>
          <p className="text-sm text-slate-500">
            InnoDB row-locked (<code className="font-mono">SELECT ... FOR UPDATE</code>) zero-double-booking guarantee + sub-meter auto-split.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={tab === "grid" ? "default" : "outline"} onClick={() => setTab("grid")}>
            {gridMode === "PLOT_LAYOUT" ? <Map className="h-3.5 w-3.5" /> : <Grid3x3 className="h-3.5 w-3.5" />} Visual Map
          </Button>
          <Button size="sm" variant={tab === "bookings" ? "default" : "outline"} onClick={() => setTab("bookings")}>Bookings</Button>
          <Button size="sm" variant={tab === "meters" ? "default" : "outline"} onClick={() => setTab("meters")}><Zap className="h-3.5 w-3.5" /> Sub-Meters</Button>
          <Button size="sm" variant={tab === "create" ? "default" : "outline"} onClick={() => setTab("create")}><Plus className="h-3.5 w-3.5" /> New Layout</Button>
        </div>
      </div>

      {tab === "grid" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
              <div className="flex items-center gap-2">
                <Select value={activeGroup?.id ?? ""} onChange={(e) => setSelectedGroupId(e.target.value)} className="h-8 w-56">
                  {groups.map((g) => <option key={g.id} value={g.id}>{g.name} ({g.groupType})</option>)}
                </Select>
              </div>
              {activeGroup?.groupType === "PLOT_LAYOUT" && (
                <div className="flex gap-1">
                  <Button size="icon" variant="outline" onClick={() => setZoom((z) => Math.max(0.6, z - 0.15))}><ZoomOut className="h-4 w-4" /></Button>
                  <Button size="icon" variant="outline" onClick={() => setZoom((z) => Math.min(2, z + 0.15))}><ZoomIn className="h-4 w-4" /></Button>
                </div>
              )}
            </CardHeader>
            <CardContent>
              {activeGroup?.groupType === "PLOT_LAYOUT" ? (
                <div className="overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <svg
                    width={activeGroup.layoutWidth * zoom}
                    height={activeGroup.layoutHeight * zoom}
                    viewBox={`0 0 ${activeGroup.layoutWidth} ${activeGroup.layoutHeight}`}
                    className="mx-auto"
                  >
                    {groupUnits.map((u) => (
                      <g
                        key={u.id}
                        onClick={() => setSelectedUnitId(u.id)}
                        className="cursor-pointer"
                      >
                        <rect
                          x={u.svgX}
                          y={u.svgY}
                          width={u.svgW}
                          height={u.svgH}
                          rx={6}
                          fill={SVG_FILL[u.status] ?? "#f1f5f9"}
                          stroke={selectedUnitId === u.id ? "#0f766e" : "#64748b"}
                          strokeWidth={selectedUnitId === u.id ? 3 : 1}
                        />
                        <text x={u.svgX + u.svgW / 2} y={u.svgY + u.svgH / 2 - 4} textAnchor="middle" fontSize="11" fontWeight="bold" fill="#0f172a">
                          {u.code}
                        </text>
                        <text x={u.svgX + u.svgW / 2} y={u.svgY + u.svgH / 2 + 11} textAnchor="middle" fontSize="8" fill="#475569">
                          {u.status}
                        </text>
                      </g>
                    ))}
                  </svg>
                </div>
              ) : (
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 md:grid-cols-8">
                  {groupUnits.map((u) => (
                    <button
                      type="button"
                      key={u.id}
                      onClick={() => setSelectedUnitId(u.id)}
                      className={`rounded-lg border p-2.5 text-center transition cursor-pointer ${
                        STATUS_STYLE[u.status] ?? "bg-slate-50 border-slate-300"
                      } ${selectedUnitId === u.id ? "ring-2 ring-[var(--obaf-primary)]" : ""}`}
                    >
                      <div className="font-mono text-xs font-bold">{u.code}</div>
                      <div className="text-[9px] font-medium uppercase">{u.status}</div>
                    </button>
                  ))}
                </div>
              )}
              {groupUnits.length === 0 && (
                <div className="py-10 text-center text-sm text-slate-500">
                  No layout created yet. Click &ldquo;New Layout&rdquo; to generate seats, beds, or plots.
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{selectedUnit ? `Book ${selectedUnit.code}` : `Select a ${unitTerm}`}</CardTitle>
              <CardDescription>
                {selectedUnit ? `Status: ${selectedUnit.status}` : `Click any tile/plot on the map to hold or confirm.`}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {selectedUnit ? (
                <form onSubmit={handleBook} className="space-y-3">
                  <div className="space-y-1">
                    <Label>{partyTerm}</Label>
                    <Select value={partyId} onChange={(e) => setPartyId(e.target.value)} required>
                      <option value="">Select {partyTerm}</option>
                      {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label>Shift / Slot</Label>
                    <Input value={shiftName} onChange={(e) => setShiftName(e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label>Amount (₹)</Label>
                    <Input type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-700">
                    <input type="checkbox" checked={confirmNow} onChange={(e) => setConfirmNow(e.target.checked)} className="accent-teal-700" />
                    Confirm immediately (otherwise create 48-hr hold)
                  </label>
                  <Button type="submit" className="w-full" disabled={busy || selectedUnit.status !== "AVAILABLE"}>
                    <CheckCircle2 className="h-4 w-4" />
                    {confirmNow ? "Confirm Booking" : "Place Hold"}
                  </Button>
                </form>
              ) : (
                <div className="flex flex-wrap gap-2 text-[11px]">
                  <Badge variant="success">AVAILABLE</Badge>
                  <Badge variant="warning">HELD</Badge>
                  <Badge variant="info">OCCUPIED</Badge>
                  <Badge variant="secondary">SOLD</Badge>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "bookings" && (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader><TableRow><TableHead>Ref</TableHead><TableHead>{unitTerm}</TableHead><TableHead>{partyTerm}</TableHead><TableHead>Amount</TableHead><TableHead>Hold Expiry</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
              <TableBody>
                {bookings.map((b) => (
                  <TableRow key={b.id}>
                    <TableCell className="font-mono text-xs">{b.bookingNumber}</TableCell>
                    <TableCell className="font-mono font-semibold">{b.unitCode}</TableCell>
                    <TableCell>{b.partyName}</TableCell>
                    <TableCell>{formatINR(b.amount)}</TableCell>
                    <TableCell className="text-xs text-slate-500">{b.holdExpiresAt ? formatDateTime(b.holdExpiresAt) : "—"}</TableCell>
                    <TableCell><Badge variant={b.status === "CONFIRMED" ? "success" : b.status === "HELD" ? "warning" : "secondary"}>{b.status}</Badge></TableCell>
                    <TableCell className="text-right">
                      {b.status === "HELD" && (
                        <Button size="sm" variant="outline" onClick={() => handleRelease(b.id)} disabled={busy}>Release</Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {tab === "meters" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader><CardTitle>Sub-Meter Reading</CardTitle><CardDescription>Splits electricity charge equally in exact paise across active occupants.</CardDescription></CardHeader>
            <CardContent>
              <form onSubmit={handleMeter} className="space-y-3">
                <div className="space-y-1"><Label>Meter Code</Label><Input value={meterCode} onChange={(e) => setMeterCode(e.target.value)} /></div>
                <div className="space-y-1"><Label>Previous Reading (kWh)</Label><Input type="number" step="0.01" value={prevRead} onChange={(e) => setPrevRead(e.target.value)} /></div>
                <div className="space-y-1"><Label>Current Reading (kWh)</Label><Input type="number" step="0.01" value={currRead} onChange={(e) => setCurrRead(e.target.value)} /></div>
                <div className="space-y-1"><Label>Rate / Unit (₹)</Label><Input type="number" step="0.01" value={ratePerUnit} onChange={(e) => setRatePerUnit(e.target.value)} /></div>
                <Button type="submit" className="w-full" disabled={busy}>Compute & Save Split</Button>
              </form>
            </CardContent>
          </Card>
          <Card className="lg:col-span-2">
            <CardContent className="p-0">
              <Table>
                <TableHeader><TableRow><TableHead>Meter</TableHead><TableHead>Consumed</TableHead><TableHead>Total Charge</TableHead><TableHead>Split</TableHead><TableHead>Per Occupant</TableHead></TableRow></TableHeader>
                <TableBody>
                  {meterReadings.map((m) => (
                    <TableRow key={m.id}>
                      <TableCell className="font-mono text-xs">{m.meterCode}</TableCell>
                      <TableCell className="font-mono">{m.consumedUnits} kWh</TableCell>
                      <TableCell className="font-semibold">{formatINR(m.totalCharge)}</TableCell>
                      <TableCell>{m.splitCount}</TableCell>
                      <TableCell className="font-semibold text-teal-700">{formatINR(m.perOccupantShare)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "create" && (
        <Card className="max-w-xl">
          <CardHeader><CardTitle>Create Visual Layout</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={handleCreateGroup} className="space-y-3">
              <div className="space-y-1"><Label>Layout Name</Label><Input required value={gName} onChange={(e) => setGName(e.target.value)} placeholder="Hall A — 60 Study Seats" /></div>
              <div className="space-y-1">
                <Label>Type</Label>
                <Select value={gType} onChange={(e) => setGType(e.target.value as typeof gType)}>
                  <option value="STUDY_ROOM">Study Room / Abhyasika Grid</option>
                  <option value="PG_FLOOR">PG Floor / Beds</option>
                  <option value="PLOT_LAYOUT">SVG Plot Layout Map</option>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1"><Label>Unit Count</Label><Input type="number" min="1" max="120" value={gCount} onChange={(e) => setGCount(e.target.value)} /></div>
                <div className="space-y-1"><Label>Prefix</Label><Input value={gPrefix} onChange={(e) => setGPrefix(e.target.value)} /></div>
              </div>
              <Button type="submit" disabled={busy}>Generate Layout</Button>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
