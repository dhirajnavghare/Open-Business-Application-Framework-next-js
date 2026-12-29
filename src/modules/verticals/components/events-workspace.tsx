"use client";

import React, { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CalendarDays, CheckCircle2, Download, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/fields";
import { ConfirmDialog, EmptyState, SearchInput } from "@/components/ui/ux";
import { downloadCsv } from "@/lib/csv";
import { addMoney, formatINR } from "@/lib/decimal";
import { addEventItemAction, createEventBookingAction, recordEventReturnAction, settleEventBookingAction } from "../actions";

export type EventBookingRow = {
  id: string;
  bookingNumber: string;
  eventName: string;
  clientName: string;
  clientPhone: string | null;
  venue: string;
  eventDate: string;
  returnDate: string;
  quotedAmount: string;
  damageCharge: string;
  status: string;
  items: Array<{
    id: string;
    itemName: string;
    qtyIssued: number;
    qtyReturned: number;
    qtyDamaged: number;
    damageRate: string;
  }>;
};

export function EventsWorkspace({
  bookings,
  warnOnOverlap,
  todayIso,
  canFinalize = true,
}: {
  bookings: EventBookingRow[];
  warnOnOverlap: boolean;
  todayIso: string;
  canFinalize?: boolean;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [isPending, startTransition] = useTransition();
  const [settleTarget, setSettleTarget] = useState<{ id: string; num: string } | null>(null);

  const [eventName, setEventName] = useState("");
  const [clientName, setClientName] = useState("");
  const [clientPhone, setClientPhone] = useState("");
  const [venue, setVenue] = useState("");
  const [eventDate, setEventDate] = useState(todayIso);
  const [returnDate, setReturnDate] = useState(todayIso);
  const [quotedAmount, setQuotedAmount] = useState("45000");
  const [itemName, setItemName] = useState("Banquet Chairs");
  const [qtyIssued, setQtyIssued] = useState("100");
  const [damageRate, setDamageRate] = useState("150");

  // Inline return logging & add-item state
  const [returningItemId, setReturningItemId] = useState<string | null>(null);
  const [qtyReturned, setQtyReturned] = useState("0");
  const [qtyDamaged, setQtyDamaged] = useState("0");
  const [addingItemBookingId, setAddingItemBookingId] = useState<string | null>(null);
  const [extraItemName, setExtraItemName] = useState("");
  const [extraQty, setExtraQty] = useState("10");
  const [extraDamageRate, setExtraDamageRate] = useState("100");

  const overlapIds = useMemo(() => {
    const active = bookings.filter((b) => b.status !== "SETTLED");
    const ids = new Set<string>();
    for (let i = 0; i < active.length; i++) {
      for (let j = i + 1; j < active.length; j++) {
        const a = active[i]!;
        const b = active[j]!;
        if (a.eventDate <= b.returnDate && b.eventDate <= a.returnDate) {
          ids.add(a.id);
          ids.add(b.id);
        }
      }
    }
    return ids;
  }, [bookings]);

  const dateHasConflict =
    warnOnOverlap &&
    bookings.some((b) => b.status !== "SETTLED" && b.eventDate <= returnDate && eventDate <= b.returnDate);

  const q = search.trim().toLowerCase();
  const filtered = bookings.filter((b) => !q || `${b.bookingNumber} ${b.eventName} ${b.clientName} ${b.venue} ${b.eventDate}`.toLowerCase().includes(q));

  const totalQuoted = bookings.reduce((sum, b) => addMoney(sum, b.quotedAmount), "0.00");
  const totalDamage = bookings.reduce((sum, b) => addMoney(sum, b.damageCharge), "0.00");

  const submitBooking = (e: React.FormEvent) => {
    e.preventDefault();
    if (returnDate < eventDate) {
      toast.error("Return date cannot be earlier than the event date.");
      return;
    }
    startTransition(async () => {
      try {
        const res = await createEventBookingAction({
          eventName,
          clientName,
          clientPhone,
          venue,
          eventDate,
          returnDate,
          quotedAmount: Number(quotedAmount) || 0,
          itemName,
          qtyIssued: Number(qtyIssued) || 1,
          damageRate: Number(damageRate) || 0,
        });
        toast.success(`Booking ${res.bookingNumber} saved.`);
        setEventName("");
        setClientName("");
        setVenue("");
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not save event booking.");
      }
    });
  };

  const submitReturn = (itemId: string) => {
    startTransition(async () => {
      try {
        const res = await recordEventReturnAction({
          itemId,
          qtyReturned: Number(qtyReturned) || 0,
          qtyDamaged: Number(qtyDamaged) || 0,
        });
        toast.success(`Return saved. Total booking damage ${formatINR(res.damageCharge)}.`);
        setReturningItemId(null);
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not record item return.");
      }
    });
  };

  const submitExtraItem = (bookingId: string) => {
    if (extraItemName.trim().length < 2) {
      toast.error("Please enter an item name.");
      return;
    }
    startTransition(async () => {
      try {
        await addEventItemAction({
          bookingId,
          itemName: extraItemName.trim(),
          qtyIssued: Number(extraQty) || 1,
          damageRate: Number(extraDamageRate) || 0,
        });
        toast.success(`Added ${extraItemName.trim()} to booking.`);
        setAddingItemBookingId(null);
        setExtraItemName("");
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not add item.");
      }
    });
  };

  const settleBooking = (id: string, num: string) => {
    startTransition(async () => {
      try {
        await settleEventBookingAction(id);
        toast.success(`${num} marked settled.`);
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not settle booking.");
      }
    });
  };

  const exportCsv = () => {
    downloadCsv(
      "event-bookings.csv",
      ["Booking No", "Event", "Client", "Venue", "Event Date", "Return Date", "Items", "Quoted", "Damage", "Status"],
      filtered.map((b) => [
        b.bookingNumber,
        b.eventName,
        b.clientName,
        b.venue,
        b.eventDate,
        b.returnDate,
        b.items.map((i) => `${i.itemName}(${i.qtyIssued}/${i.qtyReturned}/${i.qtyDamaged})`).join("; "),
        b.quotedAmount,
        b.damageCharge,
        b.status,
      ]),
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Tent House & Catering Inventory</h1>
        <p className="mt-1 text-sm text-slate-600">
          Reserve wedding/event items, spot overlapping event dates early, and auto-calculate damage charges on return.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Event Bookings</CardDescription>
            <CardTitle className="text-2xl">{bookings.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Quoted Value</CardDescription>
            <CardTitle className="text-2xl">{formatINR(totalQuoted)}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Damage Charges Logged</CardDescription>
            <CardTitle className="text-2xl text-amber-800">{formatINR(totalDamage)}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Plus className="h-4 w-4 text-[var(--obaf-primary)]" aria-hidden="true" /> New Event Booking</CardTitle>
          {dateHasConflict && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              Another booking is already scheduled on {eventDate}. Confirm stock availability before committing.
            </div>
          )}
        </CardHeader>
        <CardContent>
          <form onSubmit={submitBooking} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="evt-name">Event Name</Label>
              <Input id="evt-name" required value={eventName} onChange={(e) => setEventName(e.target.value)} placeholder="Deshmukh Wedding Reception" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="evt-client">Client Name</Label>
              <Input id="evt-client" required value={clientName} onChange={(e) => setClientName(e.target.value)} placeholder="Client full name" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="evt-phone">Phone</Label>
              <Input id="evt-phone" value={clientPhone} onChange={(e) => setClientPhone(e.target.value)} placeholder="98XXXXXXXX" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="evt-venue">Venue / Lawn</Label>
              <Input id="evt-venue" required value={venue} onChange={(e) => setVenue(e.target.value)} placeholder="Celebration Lawn" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="evt-date">Event Date</Label>
              <Input id="evt-date" type="date" required value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="evt-ret">Return Date</Label>
              <Input id="evt-ret" type="date" required value={returnDate} onChange={(e) => setReturnDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="evt-quote">Quoted Amount (₹)</Label>
              <Input id="evt-quote" type="number" step="0.01" min="0" required value={quotedAmount} onChange={(e) => setQuotedAmount(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="evt-item">Primary Item Issued</Label>
              <Input id="evt-item" required value={itemName} onChange={(e) => setItemName(e.target.value)} placeholder="Banquet Chairs" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="evt-qty">Quantity Issued</Label>
              <Input id="evt-qty" type="number" min="1" required value={qtyIssued} onChange={(e) => setQtyIssued(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="evt-dmg">Damage Rate / Piece (₹)</Label>
              <Input id="evt-dmg" type="number" min="0" step="0.01" required value={damageRate} onChange={(e) => setDamageRate(e.target.value)} />
            </div>
            <div className="flex items-end sm:col-span-2">
              <Button type="submit" disabled={isPending} className="w-full sm:w-auto">
                {isPending ? "Saving..." : "Save Event Booking"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Booking & Return Ledger</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput value={search} onChange={setSearch} placeholder="Search event, client, date..." label="Search event bookings" className="sm:w-64" />
            <Button type="button" variant="outline" size="sm" onClick={exportCsv}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {filtered.length === 0 ? (
            <EmptyState icon={CalendarDays} title="No event bookings yet" description="Add a wedding or catering reservation above to track issued and returned stock." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Booking</TableHead>
                  <TableHead>Event & Venue</TableHead>
                  <TableHead>Dates</TableHead>
                  <TableHead>Items Issued / Returned</TableHead>
                  <TableHead className="text-right">Quote / Damage</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((b) => {
                  const isOverlap = warnOnOverlap && overlapIds.has(b.id);
                  return (
                    <TableRow key={b.id}>
                      <TableCell className="font-mono text-xs font-semibold align-top">{b.bookingNumber}</TableCell>
                      <TableCell className="align-top">
                        <div className="font-medium">{b.eventName}</div>
                        <div className="text-xs text-slate-500">{b.clientName} • {b.venue}</div>
                      </TableCell>
                      <TableCell className="text-xs align-top">
                        <div className="flex items-center gap-1">
                          {b.eventDate}
                          {isOverlap && <Badge variant="warning">Overlap</Badge>}
                        </div>
                        <div className="text-slate-500">Ret: {b.returnDate}</div>
                      </TableCell>
                      <TableCell className="text-xs align-top min-w-[230px]">
                        <div className="space-y-2">
                          {b.items.map((it) => (
                            <div key={it.id} className="rounded border border-slate-100 bg-slate-50/70 p-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-medium text-slate-900">{it.itemName}</span>
                                {b.status !== "SETTLED" && returningItemId !== it.id && (
                                  <button
                                    type="button"
                                    className="text-[11px] font-medium text-teal-700 hover:underline cursor-pointer"
                                    onClick={() => {
                                      setReturningItemId(it.id);
                                      setQtyReturned(String(it.qtyReturned || Math.max(0, it.qtyIssued - it.qtyDamaged)));
                                      setQtyDamaged(String(it.qtyDamaged));
                                    }}
                                  >
                                    Log Return
                                  </button>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                Out {it.qtyIssued} • Ret {it.qtyReturned} • Dmg {it.qtyDamaged} ({formatINR(it.damageRate)}/pc)
                              </div>
                              {returningItemId === it.id && (
                                <div className="mt-1.5 flex flex-wrap items-end gap-1.5">
                                  <div className="space-y-0.5">
                                    <span className="block text-[10px] font-medium text-slate-600">Returned</span>
                                    <Input
                                      type="number"
                                      min="0"
                                      aria-label={`Quantity returned for ${it.itemName}`}
                                      className="h-9 w-16 text-xs sm:h-8"
                                      value={qtyReturned}
                                      onChange={(e) => setQtyReturned(e.target.value)}
                                    />
                                  </div>
                                  <div className="space-y-0.5">
                                    <span className="block text-[10px] font-medium text-slate-600">Damaged</span>
                                    <Input
                                      type="number"
                                      min="0"
                                      aria-label={`Quantity damaged for ${it.itemName}`}
                                      className="h-9 w-16 text-xs sm:h-8"
                                      value={qtyDamaged}
                                      onChange={(e) => setQtyDamaged(e.target.value)}
                                    />
                                  </div>
                                  <Button size="sm" disabled={isPending} onClick={() => submitReturn(it.id)}>Save</Button>
                                  <Button size="sm" variant="ghost" aria-label={`Cancel return edit for ${it.itemName}`} onClick={() => setReturningItemId(null)}>×</Button>
                                </div>
                              )}
                            </div>
                          ))}
                          {b.status !== "SETTLED" && (
                            addingItemBookingId === b.id ? (
                              <div className="flex flex-wrap items-end gap-1.5 pt-1">
                                <div className="space-y-0.5">
                                  <span className="block text-[10px] font-medium text-slate-600">Item</span>
                                  <Input
                                    aria-label="Extra item name"
                                    className="h-9 w-28 text-xs sm:h-8"
                                    value={extraItemName}
                                    onChange={(e) => setExtraItemName(e.target.value)}
                                    placeholder="Tables / Tents"
                                  />
                                </div>
                                <div className="space-y-0.5">
                                  <span className="block text-[10px] font-medium text-slate-600">Qty</span>
                                  <Input
                                    type="number"
                                    min="1"
                                    aria-label="Extra item quantity"
                                    className="h-9 w-14 text-xs sm:h-8"
                                    value={extraQty}
                                    onChange={(e) => setExtraQty(e.target.value)}
                                  />
                                </div>
                                <div className="space-y-0.5">
                                  <span className="block text-[10px] font-medium text-slate-600">Dmg ₹</span>
                                  <Input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    aria-label="Extra item damage rate"
                                    className="h-9 w-16 text-xs sm:h-8"
                                    value={extraDamageRate}
                                    onChange={(e) => setExtraDamageRate(e.target.value)}
                                  />
                                </div>
                                <Button size="sm" disabled={isPending} onClick={() => submitExtraItem(b.id)}>Add</Button>
                                <Button size="sm" variant="ghost" aria-label="Cancel add item" onClick={() => setAddingItemBookingId(null)}>×</Button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                                onClick={() => {
                                  setAddingItemBookingId(b.id);
                                  setExtraItemName("");
                                }}
                              >
                                <Plus className="h-3 w-3" aria-hidden="true" /> Add Item
                              </button>
                            )
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs align-top">
                        <div className="font-semibold text-slate-900">{formatINR(b.quotedAmount)}</div>
                        <div className={Number(b.damageCharge) > 0 ? "text-amber-800" : "text-slate-600"}>
                          Dmg: {formatINR(b.damageCharge)}
                        </div>
                      </TableCell>
                      <TableCell className="align-top">
                        <Badge variant={b.status === "SETTLED" || b.status === "RETURNED" ? "success" : "info"}>{b.status}</Badge>
                      </TableCell>
                      <TableCell className="text-right align-top">
                        {b.status !== "SETTLED" ? (
                          canFinalize ? (
                            <Button size="sm" variant="outline" disabled={isPending} onClick={() => setSettleTarget({ id: b.id, num: b.bookingNumber })}>
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Settle
                            </Button>
                          ) : (
                            <span className="text-xs text-slate-600">Open</span>
                          )
                        ) : (
                          <span className="text-xs text-slate-600">Closed</span>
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

      <ConfirmDialog
        open={!!settleTarget}
        title="Settle Event Booking?"
        description={`Confirm final settlement for ${settleTarget?.num}. After settling, no more items or returns can be added.`}
        confirmLabel="Mark Settled"
        busy={isPending}
        onCancel={() => setSettleTarget(null)}
        onConfirm={() => {
          if (!settleTarget) return;
          const target = settleTarget;
          setSettleTarget(null);
          settleBooking(target.id, target.num);
        }}
      />
    </div>
  );
}
