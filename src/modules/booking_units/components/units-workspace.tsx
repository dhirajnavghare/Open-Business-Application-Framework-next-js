"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2, Grid3x3, Map as MapIcon, Plus, RotateCcw, Zap, ZoomIn, ZoomOut } from "lucide-react";
import {
  bookUnitAction,
  confirmUnitHoldAction,
  createUnitGroupAction,
  recordMeterReadingAction,
  releaseUnitHoldAction,
} from "@/modules/booking_units/actions";
import { useTerminology } from "@/components/providers/terminology-provider";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/fields";
import { ConfirmDialog, EmptyState, InlineHint, TabBar } from "@/components/ui/ux";
import { formatINR } from "@/lib/decimal";
import { formatDateTime } from "@/lib/utils";

type UnitsProps = {
  gridMode: "STUDY_SEATS" | "PG_ROOMS" | "PLOT_LAYOUT";
  defaultElectricityRate: number;
  holdDurationHours?: number;
  enableSubMeterSplitting?: boolean;
  enableShiftBookings?: boolean;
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
    unitId: string;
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
  AVAILABLE: "bg-emerald-50 border-emerald-500 text-emerald-950 hover:bg-emerald-100",
  HELD: "bg-amber-50 border-amber-500 text-amber-950 hover:bg-amber-100",
  OCCUPIED: "bg-sky-50 border-sky-500 text-sky-950",
  SOLD: "bg-slate-200 border-slate-500 text-slate-800",
  MAINTENANCE: "bg-red-50 border-red-400 text-red-900",
};

const STATUS_LABEL: Record<string, string> = {
  AVAILABLE: "Open",
  HELD: "On Hold",
  OCCUPIED: "Booked",
  SOLD: "Sold",
  MAINTENANCE: "Repair",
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
  holdDurationHours = 48,
  enableSubMeterSplitting = true,
  enableShiftBookings = true,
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
  const [releaseTarget, setReleaseTarget] = useState<{ id: string; code: string } | null>(null);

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
  const groupUnits = useMemo(
    () => (activeGroup ? units.filter((u) => u.groupId === activeGroup.id) : []),
    [activeGroup, units],
  );
  const selectedUnit = units.find((u) => u.id === selectedUnitId);

  const counts = useMemo(
    () => ({
      available: groupUnits.filter((u) => u.status === "AVAILABLE").length,
      held: groupUnits.filter((u) => u.status === "HELD").length,
      occupied: groupUnits.filter((u) => u.status === "OCCUPIED").length,
      sold: groupUnits.filter((u) => u.status === "SOLD").length,
    }),
    [groupUnits],
  );

  const meterConsumed = Math.max(0, (Number(currRead) || 0) - (Number(prevRead) || 0));
  const meterTotal = meterConsumed * (Number(ratePerUnit) || 0);

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUnit || !partyId) {
      toast.error(`Please select an open ${unitTerm.toLowerCase()} and ${partyTerm.toLowerCase()}.`);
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
      toast.success(`Saved booking ${res.bookingNumber} (${confirmNow ? "Confirmed" : "On Hold"}).`);
      setSelectedUnitId(null);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not complete this booking.");
    } finally {
      setBusy(false);
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await createUnitGroupAction({
        name: gName.trim(),
        groupType: gType,
        unitCount: Number(gCount),
        prefix: gPrefix.trim() || "U",
        monthlyRent: 1000,
      });
      toast.success("Layout created and opened.");
      setSelectedGroupId(res.groupId);
      setGName("");
      setTab("grid");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create layout.");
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
        meterCode: meterCode.trim(),
        previousReading: Number(prevRead),
        currentReading: Number(currRead),
        ratePerUnit: Number(ratePerUnit),
      });
      toast.success(`Split ${formatINR(res.totalCharge)} across ${res.splitCount} occupants (${formatINR(res.perOccupantShare)} each).`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not calculate electricity split.");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmHold = async (bookingId: string, code: string) => {
    setBusy(true);
    try {
      await confirmUnitHoldAction(bookingId);
      toast.success(`Hold on ${code} confirmed.`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not confirm this hold.");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRelease = async () => {
    if (!releaseTarget) return;
    setBusy(true);
    try {
      await releaseUnitHoldAction(releaseTarget.id);
      toast.success(`${releaseTarget.code} is now open for booking again.`);
      setReleaseTarget(null);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not release hold.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {t("units", "Seats, Rooms & Plot Map")}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Tap any open tile to hold or confirm—two staff members can never double-book the same {unitTerm.toLowerCase()}.
          </p>
        </div>
        <TabBar
          ariaLabel="Booking sections"
          active={tab}
          onChange={setTab}
          tabs={[
            { key: "grid", label: "Visual Map", icon: gridMode === "PLOT_LAYOUT" ? MapIcon : Grid3x3 },
            { key: "bookings", label: "Bookings", badge: bookings.length },
            ...(enableSubMeterSplitting ? [{ key: "meters" as const, label: "Electricity Split", icon: Zap }] : []),
            { key: "create", label: "New Layout", icon: Plus },
          ]}
        />
      </div>

      {tab === "grid" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader className="space-y-3 pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {groups.length > 0 ? (
                  <Select
                    aria-label="Choose floor or layout"
                    value={activeGroup?.id ?? ""}
                    onChange={(e) => setSelectedGroupId(e.target.value)}
                    className="sm:w-64"
                  >
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <CardTitle>Visual Map</CardTitle>
                )}
                {activeGroup?.groupType === "PLOT_LAYOUT" && (
                  <div className="flex items-center gap-1">
                    <Button size="icon" variant="outline" aria-label="Zoom out plot map" onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}>
                      <ZoomOut className="h-4 w-4" />
                    </Button>
                    <span className="w-12 text-center text-xs font-medium text-slate-700">{Math.round(zoom * 100)}%</span>
                    <Button size="icon" variant="outline" aria-label="Zoom in plot map" onClick={() => setZoom((z) => Math.min(2, Number((z + 0.15).toFixed(2))))}>
                      <ZoomIn className="h-4 w-4" />
                    </Button>
                    <Button size="icon" variant="ghost" aria-label="Reset zoom" onClick={() => setZoom(1)}>
                      <RotateCcw className="h-4 w-4" />
                    </Button>
                  </div>
                )}
              </div>
              {groupUnits.length > 0 && (
                <div className="flex flex-wrap gap-2 text-xs" aria-label="Map legend">
                  <Badge variant="success">● Open: {counts.available}</Badge>
                  <Badge variant="warning">◐ On Hold: {counts.held}</Badge>
                  <Badge variant="info">■ Booked: {counts.occupied}</Badge>
                  <Badge variant="secondary">✓ Sold: {counts.sold}</Badge>
                </div>
              )}
            </CardHeader>
            <CardContent>
              {groupUnits.length === 0 ? (
                <EmptyState
                  icon={Grid3x3}
                  title="No layout created yet"
                  description="Create your first room, floor, or plot layout to start accepting bookings."
                  actionLabel="Create New Layout"
                  onAction={() => setTab("create")}
                />
              ) : activeGroup?.groupType === "PLOT_LAYOUT" ? (
                <div className="overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <svg
                    width={activeGroup.layoutWidth * zoom}
                    height={activeGroup.layoutHeight * zoom}
                    viewBox={`0 0 ${activeGroup.layoutWidth} ${activeGroup.layoutHeight}`}
                    className="mx-auto"
                    role="group"
                    aria-label={activeGroup.name}
                  >
                    {groupUnits.map((u) => (
                      <g
                        key={u.id}
                        role="button"
                        tabIndex={0}
                        aria-label={`${u.code}, ${STATUS_LABEL[u.status] ?? u.status}`}
                        onClick={() => setSelectedUnitId(u.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelectedUnitId(u.id);
                          }
                        }}
                        className="cursor-pointer focus:outline-none group"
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
                          className="group-focus-visible:stroke-teal-700 group-focus-visible:stroke-[3]"
                        />
                        <text x={u.svgX + u.svgW / 2} y={u.svgY + u.svgH / 2 - 4} textAnchor="middle" fontSize="11" fontWeight="bold" fill="#0f172a">
                          {u.code}
                        </text>
                        <text x={u.svgX + u.svgW / 2} y={u.svgY + u.svgH / 2 + 11} textAnchor="middle" fontSize="9" fill="#334155">
                          {STATUS_LABEL[u.status] ?? u.status}
                        </text>
                      </g>
                    ))}
                  </svg>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-7">
                  {groupUnits.map((u) => (
                    <button
                      type="button"
                      key={u.id}
                      onClick={() => setSelectedUnitId(u.id)}
                      aria-label={`${u.code}, ${STATUS_LABEL[u.status] ?? u.status}`}
                      aria-pressed={selectedUnitId === u.id}
                      className={`min-h-[56px] rounded-xl border-2 p-2 text-center transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--obaf-primary)] ${
                        STATUS_STYLE[u.status] ?? "bg-slate-50 border-slate-300"
                      } ${selectedUnitId === u.id ? "ring-2 ring-[var(--obaf-primary)] ring-offset-1" : ""}`}
                    >
                      <div className="font-mono text-sm font-bold">{u.code}</div>
                      <div className="text-[10px] font-semibold uppercase">{STATUS_LABEL[u.status] ?? u.status}</div>
                    </button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{selectedUnit ? `Book ${selectedUnit.code}` : `Select a ${unitTerm}`}</CardTitle>
              <CardDescription>
                {selectedUnit
                  ? `Currently: ${STATUS_LABEL[selectedUnit.status] ?? selectedUnit.status}`
                  : `Click or tap any tile on the left to hold or confirm a booking.`}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {selectedUnit ? (
                selectedUnit.status !== "AVAILABLE" ? (
                  <div className="space-y-3">
                    <InlineHint tone={selectedUnit.status === "HELD" ? "warning" : "info"}>
                      <strong>{selectedUnit.code}</strong> is currently{" "}
                      <strong>{STATUS_LABEL[selectedUnit.status] ?? selectedUnit.status}</strong>.
                      {selectedUnit.status === "HELD"
                        ? " Confirm or release the active hold below."
                        : " Select an open green tile to create a new booking."}
                    </InlineHint>
                    {(() => {
                      // Strictly match by unitId (never unitCode, which can repeat across floors/groups)
                      const activeHold = bookings.find(
                        (b) => b.unitId === selectedUnit.id && b.status === "HELD",
                      );
                      if (!activeHold) return null;
                      return (
                        <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs">
                          <div className="font-semibold text-amber-950">
                            Held by {activeHold.partyName} ({activeHold.bookingNumber})
                          </div>
                          {activeHold.holdExpiresAt && (
                            <div className="text-amber-900">
                              Expires {formatDateTime(activeHold.holdExpiresAt)}
                            </div>
                          )}
                          <div className="flex flex-wrap gap-2 pt-1">
                            <Button
                              size="sm"
                              onClick={() => void handleConfirmHold(activeHold.id, selectedUnit.code)}
                              disabled={busy}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Confirm Hold
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setReleaseTarget({ id: activeHold.id, code: selectedUnit.code })}
                              disabled={busy}
                            >
                              Release Hold
                            </Button>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                ) : (
                <form onSubmit={handleBook} className="space-y-3">
                  {parties.length === 0 && (
                    <InlineHint tone="warning">
                      Add a {partyTerm.toLowerCase()} first in Billing → Customers to place bookings.
                    </InlineHint>
                  )}
                  <div className="space-y-1.5">
                    <Label htmlFor="book-party">{partyTerm} <span className="text-red-600">*</span></Label>
                    <Select id="book-party" value={partyId} onChange={(e) => setPartyId(e.target.value)} required>
                      <option value="">Select {partyTerm}</option>
                      {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </Select>
                  </div>
                  {enableShiftBookings && (
                    <div className="space-y-1.5">
                      <Label htmlFor="book-shift">Shift / Time Slot</Label>
                      <Input id="book-shift" value={shiftName} onChange={(e) => setShiftName(e.target.value)} />
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <Label htmlFor="book-amount">Amount (₹)</Label>
                    <Input id="book-amount" type="number" step="0.01" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} />
                  </div>
                  <label className="flex items-start gap-2 text-sm text-slate-800 cursor-pointer">
                    <input type="checkbox" checked={confirmNow} onChange={(e) => setConfirmNow(e.target.checked)} className="mt-1 h-4 w-4 accent-teal-700" />
                    <span>Confirm immediately (leave unchecked to place a temporary {holdDurationHours}-hour hold)</span>
                  </label>
                  <Button
                    type="submit"
                    size="lg"
                    className="w-full"
                    disabled={busy || !partyId || selectedUnit.status !== "AVAILABLE"}
                  >
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    {busy ? "Saving..." : confirmNow ? "Confirm Booking" : `Place ${holdDurationHours}-hr Hold`}
                  </Button>
                </form>
                )
              ) : (
                <InlineHint>
                  <strong>Tip:</strong> Green tiles are open right now. Amber tiles are on temporary
                  hold and can be released from the Bookings tab.
                </InlineHint>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "bookings" && (
        <Card>
          <CardContent className="p-0">
            {bookings.length === 0 ? (
              <EmptyState
                icon={CheckCircle2}
                title="No bookings yet"
                description="Select an open seat, room, or plot from the Visual Map to create your first booking."
                actionLabel="Open Visual Map"
                onAction={() => setTab("grid")}
              />
            ) : (
              <Table>
                <TableHeader><TableRow><TableHead>Ref</TableHead><TableHead>{unitTerm}</TableHead><TableHead>{partyTerm}</TableHead><TableHead>Amount</TableHead><TableHead>Hold Expires</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
                <TableBody>
                  {bookings.map((b) => (
                    <TableRow key={b.id}>
                      <TableCell className="font-mono text-xs">{b.bookingNumber}</TableCell>
                      <TableCell className="font-mono font-semibold">{b.unitCode}</TableCell>
                      <TableCell className="font-medium">{b.partyName}</TableCell>
                      <TableCell>{formatINR(b.amount)}</TableCell>
                      <TableCell className="text-xs text-slate-600">{b.holdExpiresAt ? formatDateTime(b.holdExpiresAt) : "—"}</TableCell>
                      <TableCell><Badge variant={b.status === "CONFIRMED" ? "success" : b.status === "HELD" ? "warning" : "secondary"}>{b.status === "HELD" ? "On Hold" : b.status}</Badge></TableCell>
                      <TableCell className="text-right">
                        {b.status === "HELD" && (
                          <div className="inline-flex items-center gap-1.5">
                            <Button size="sm" onClick={() => void handleConfirmHold(b.id, b.unitCode)} disabled={busy}>
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Confirm
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => setReleaseTarget({ id: b.id, code: b.unitCode })} disabled={busy}>Release Hold</Button>
                          </div>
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

      {tab === "meters" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>Split Electricity Bill</CardTitle>
              <CardDescription>Divides the total electricity bill equally among active occupants.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {groups.length === 0 && (
                <InlineHint tone="warning">
                  Create a floor or layout in the New Layout tab before splitting electricity readings.
                </InlineHint>
              )}
              <form onSubmit={handleMeter} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="mtr-group">Floor / Room Group</Label>
                  <Select id="mtr-group" value={activeGroup?.id ?? ""} onChange={(e) => setSelectedGroupId(e.target.value)} required>
                    {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                  </Select>
                </div>
                <div className="space-y-1.5"><Label htmlFor="mtr-code">Meter Name / Code</Label><Input id="mtr-code" required value={meterCode} onChange={(e) => setMeterCode(e.target.value)} /></div>
                <div className="space-y-1.5"><Label htmlFor="mtr-prev">Previous Reading (kWh)</Label><Input id="mtr-prev" type="number" step="0.01" min="0" required value={prevRead} onChange={(e) => setPrevRead(e.target.value)} /></div>
                <div className="space-y-1.5"><Label htmlFor="mtr-curr">Current Reading (kWh)</Label><Input id="mtr-curr" type="number" step="0.01" min="0" required value={currRead} onChange={(e) => setCurrRead(e.target.value)} /></div>
                <div className="space-y-1.5"><Label htmlFor="mtr-rate">Rate per Unit (₹)</Label><Input id="mtr-rate" type="number" step="0.01" min="0.01" required value={ratePerUnit} onChange={(e) => setRatePerUnit(e.target.value)} /></div>
                <div className="rounded-lg bg-slate-100 px-3 py-2 text-sm flex justify-between">
                  <span className="text-slate-600">{meterConsumed.toFixed(2)} kWh used</span>
                  <span className="font-bold text-slate-900">{formatINR(meterTotal)}</span>
                </div>
                <Button type="submit" className="w-full" disabled={busy || !activeGroup}>Calculate & Save Split</Button>
              </form>
            </CardContent>
          </Card>
          <Card className="lg:col-span-2">
            <CardContent className="p-0">
              {meterReadings.length === 0 ? (
                <EmptyState
                  icon={Zap}
                  title="No meter readings yet"
                  description="Enter the previous and current meter reading on the left to split charges automatically."
                />
              ) : (
                <Table>
                  <TableHeader><TableRow><TableHead>Meter</TableHead><TableHead>Used</TableHead><TableHead>Total Bill</TableHead><TableHead>People</TableHead><TableHead>Each Share</TableHead></TableRow></TableHeader>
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
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "create" && (
        <Card className="max-w-xl">
          <CardHeader>
            <CardTitle>Create a New Layout</CardTitle>
            <CardDescription>Auto-generate numbered seats, hostel beds, or land plots in one step.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateGroup} className="space-y-4">
              <div className="space-y-1.5"><Label htmlFor="grp-name">Layout Name <span className="text-red-600">*</span></Label><Input id="grp-name" required value={gName} onChange={(e) => setGName(e.target.value)} placeholder="e.g., Hall A — Study Seats" /></div>
              <div className="space-y-1.5">
                <Label htmlFor="grp-type">Layout Type</Label>
                <Select id="grp-type" value={gType} onChange={(e) => setGType(e.target.value as typeof gType)}>
                  <option value="STUDY_ROOM">Study Room / Library Seat Grid</option>
                  <option value="PG_FLOOR">PG / Hostel Beds</option>
                  <option value="PLOT_LAYOUT">Interactive Plot Map</option>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5"><Label htmlFor="grp-count">How many units?</Label><Input id="grp-count" type="number" min="1" max="120" value={gCount} onChange={(e) => setGCount(e.target.value)} /></div>
                <div className="space-y-1.5"><Label htmlFor="grp-prefix">Label Prefix</Label><Input id="grp-prefix" required maxLength={8} value={gPrefix} onChange={(e) => setGPrefix(e.target.value)} placeholder="S or P" /></div>
              </div>
              <Button type="submit" size="lg" disabled={busy}>{busy ? "Creating..." : "Create Layout"}</Button>
            </form>
          </CardContent>
        </Card>
      )}

      <ConfirmDialog
        open={Boolean(releaseTarget)}
        title={`Release hold on ${releaseTarget?.code ?? "this unit"}?`}
        description="This unit will become Open immediately so anyone else can book it."
        confirmLabel="Yes, Release Hold"
        destructive
        busy={busy}
        onCancel={() => setReleaseTarget(null)}
        onConfirm={handleConfirmRelease}
      />
    </div>
  );
}
