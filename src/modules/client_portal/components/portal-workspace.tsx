"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { Boxes, FileText, LayoutGrid, ShieldCheck, Truck } from "lucide-react";
import { Badge, Card, CardContent, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/card";
import { EmptyState, SearchInput, TabBar } from "@/components/ui/ux";
import { formatINR } from "@/lib/decimal";
import { formatDateShort } from "@/lib/utils";

type PortalProps = {
  tenantName: string;
  hasBilling: boolean;
  hasInventory: boolean;
  hasUnits: boolean;
  hasLogistics: boolean;
  invoices: Array<{ id: string; invoiceNumber: string; issueDate: Date | string; grandTotal: string; status: string; docSignatureId: string | null }>;
  stock: Array<{ id: string; itemName: string; sku: string; godownName: string; batchNumber: string; expiryDate: Date | string | null; qtyAvailable: string }>;
  units: Array<{ id: string; code: string; unitType: string; areaSqft: string; basePrice: string; status: string }>;
  lrs: Array<{ id: string; lrNumber: string; originCity: string; destinationCity: string; status: string; totalFreight: string; docSignatureId: string | null }>;
};

const PORTAL_INVOICE_STATUS: Record<string, { label: string; variant: "success" | "info" | "secondary" }> = {
  PAID: { label: "Paid", variant: "success" },
  PARTIAL: { label: "Part Paid", variant: "info" },
  FINALIZED: { label: "Unpaid", variant: "info" },
  CANCELLED: { label: "Cancelled", variant: "secondary" },
};

const PORTAL_UNIT_STATUS: Record<string, { label: string; variant: "success" | "warning" | "info" | "secondary" }> = {
  AVAILABLE: { label: "Open", variant: "success" },
  HELD: { label: "On Hold", variant: "warning" },
  OCCUPIED: { label: "Booked", variant: "info" },
  SOLD: { label: "Sold", variant: "secondary" },
  MAINTENANCE: { label: "Maintenance", variant: "secondary" },
};

const PORTAL_LR_STATUS: Record<string, { label: string; variant: "success" | "info" | "secondary" }> = {
  BOOKED: { label: "Booked", variant: "info" },
  IN_TRANSIT: { label: "In Transit", variant: "info" },
  POD_VERIFIED: { label: "Delivered", variant: "success" },
  BILLED: { label: "Billed", variant: "success" },
  CANCELLED: { label: "Cancelled", variant: "secondary" },
};

export function PortalWorkspace({
  tenantName,
  hasBilling,
  hasInventory,
  hasUnits,
  hasLogistics,
  invoices,
  stock,
  units,
  lrs,
}: PortalProps) {
  const availableTabs: Array<{ key: "billing" | "inventory" | "units" | "logistics"; label: string; icon: React.ComponentType<{ className?: string }>; badge: number }> = [];
  if (hasBilling) availableTabs.push({ key: "billing", label: "Bills & PDFs", icon: FileText, badge: invoices.length });
  if (hasInventory) availableTabs.push({ key: "inventory", label: "Live Stock", icon: Boxes, badge: stock.length });
  if (hasUnits) availableTabs.push({ key: "units", label: "Units & Plots", icon: LayoutGrid, badge: units.length });
  if (hasLogistics) availableTabs.push({ key: "logistics", label: "Shipments", icon: Truck, badge: lrs.length });

  const [tab, setTab] = useState(availableTabs[0]?.key ?? "billing");
  const [search, setSearch] = useState("");

  const q = search.trim().toLowerCase();
  const filteredInvoices = useMemo(
    () => invoices.filter((i) => !q || i.invoiceNumber.toLowerCase().includes(q)),
    [invoices, q],
  );
  const filteredStock = useMemo(
    () => stock.filter((s) => !q || s.itemName.toLowerCase().includes(q) || s.sku.toLowerCase().includes(q) || s.batchNumber.toLowerCase().includes(q)),
    [stock, q],
  );
  const filteredLrs = useMemo(
    () => lrs.filter((l) => !q || l.lrNumber.toLowerCase().includes(q) || l.originCity.toLowerCase().includes(q) || l.destinationCity.toLowerCase().includes(q)),
    [lrs, q],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{tenantName} — Customer Portal</h1>
          <p className="mt-1 text-sm text-slate-600">
            View and download your bills, stock, bookings, or shipments in one simple place.
          </p>
        </div>
        {availableTabs.length > 0 && (
          <TabBar
            ariaLabel="Portal sections"
            active={tab}
            onChange={(k) => {
              setTab(k);
              setSearch("");
            }}
            tabs={availableTabs}
          />
        )}
      </div>

      {availableTabs.length === 0 && (
        <Card>
          <EmptyState
            icon={FileText}
            title="Nothing shared yet"
            description="Your business contact has not turned on any portal sections for this account yet."
          />
        </Card>
      )}

      {tab === "billing" && hasBilling && (
        <Card>
          <div className="border-b border-slate-100 p-4">
            <SearchInput value={search} onChange={setSearch} placeholder="Search by bill number..." label="Search bills" className="max-w-sm" />
          </div>
          <CardContent className="p-0">
            {filteredInvoices.length === 0 ? (
              <EmptyState icon={FileText} title="No bills available" description="Finalized bills shared with you will appear here with a PDF download link." />
            ) : (
              <Table>
                <TableHeader><TableRow><TableHead>Bill No.</TableHead><TableHead>Date</TableHead><TableHead>Total</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Download / Verify</TableHead></TableRow></TableHeader>
                <TableBody>
                  {filteredInvoices.map((i) => {
                    const sm = PORTAL_INVOICE_STATUS[i.status] ?? { label: i.status, variant: "secondary" as const };
                    return (
                    <TableRow key={i.id}>
                      <TableCell className="font-mono text-xs font-semibold">{i.invoiceNumber}</TableCell>
                      <TableCell>{formatDateShort(i.issueDate)}</TableCell>
                      <TableCell className="font-semibold">{formatINR(i.grandTotal)}</TableCell>
                      <TableCell><Badge variant={sm.variant}>{sm.label}</Badge></TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex gap-1.5">
                          <a href={`/api/pdf/invoice/${i.id}`} target="_blank" rel="noreferrer" className="inline-flex min-h-9 sm:min-h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium hover:bg-slate-50">
                            <FileText className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" /> PDF
                          </a>
                          {i.docSignatureId && i.status !== "CANCELLED" && (
                            <Link href={`/verify/${i.docSignatureId}`} className="inline-flex min-h-9 sm:min-h-8 items-center gap-1 rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-medium text-teal-900 hover:bg-teal-100">
                              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> Verify
                            </Link>
                          )}
                        </div>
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

      {tab === "inventory" && hasInventory && (
        <Card>
          <div className="border-b border-slate-100 p-4">
            <SearchInput value={search} onChange={setSearch} placeholder="Search item, code, or batch..." label="Search stock" className="max-w-sm" />
          </div>
          <CardContent className="p-0">
            {filteredStock.length === 0 ? (
              <EmptyState icon={Boxes} title="No stock shared yet" description="Available godown batches assigned to your account will show here." />
            ) : (
              <Table>
                <TableHeader><TableRow><TableHead>Code</TableHead><TableHead>Item</TableHead><TableHead>Godown</TableHead><TableHead>Batch</TableHead><TableHead>Expiry</TableHead><TableHead>Available</TableHead></TableRow></TableHeader>
                <TableBody>
                  {filteredStock.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell className="font-mono text-xs">{s.sku}</TableCell>
                      <TableCell className="font-medium">{s.itemName}</TableCell>
                      <TableCell>{s.godownName}</TableCell>
                      <TableCell className="font-mono text-xs">{s.batchNumber}</TableCell>
                      <TableCell className="text-xs text-slate-600">{s.expiryDate ? formatDateShort(s.expiryDate) : "—"}</TableCell>
                      <TableCell className="font-mono font-semibold">{s.qtyAvailable}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}

      {tab === "units" && hasUnits && (
        units.length === 0 ? (
          <Card>
            <EmptyState icon={LayoutGrid} title="No units or plots yet" description="Assigned or available seats, rooms, or plots will appear here." />
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {units.map((u) => {
              const um = PORTAL_UNIT_STATUS[u.status] ?? { label: u.status, variant: "secondary" as const };
              return (
              <Card key={u.id} className="p-4 text-center">
                <div className="font-mono text-base font-bold text-slate-900">{u.code}</div>
                <div className="mt-1 text-xs text-slate-600">{u.unitType.replace(/_/g, " ")}</div>
                {Number(u.areaSqft) > 0 && (
                  <div className="text-xs text-slate-500">{Number(u.areaSqft).toFixed(0)} sq ft</div>
                )}
                {Number(u.basePrice) > 0 && (
                  <div className="mt-1 text-xs font-semibold text-slate-800">{formatINR(u.basePrice)}</div>
                )}
                <Badge variant={um.variant} className="mt-2">
                  {um.label}
                </Badge>
              </Card>
              );
            })}
          </div>
        )
      )}

      {tab === "logistics" && hasLogistics && (
        <Card>
          <div className="border-b border-slate-100 p-4">
            <SearchInput value={search} onChange={setSearch} placeholder="Search LR number or city..." label="Search shipments" className="max-w-sm" />
          </div>
          <CardContent className="p-0">
            {filteredLrs.length === 0 ? (
              <EmptyState icon={Truck} title="No shipments yet" description="Your LR bookings and delivery confirmations will show here." />
            ) : (
              <Table>
                <TableHeader><TableRow><TableHead>LR No.</TableHead><TableHead>Route</TableHead><TableHead>Freight</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Proof</TableHead></TableRow></TableHeader>
                <TableBody>
                  {filteredLrs.map((l) => {
                    const lm = PORTAL_LR_STATUS[l.status] ?? { label: l.status, variant: "secondary" as const };
                    const isCancelled = l.status === "CANCELLED";
                    return (
                    <TableRow key={l.id}>
                      <TableCell className="font-mono text-xs font-semibold">{l.lrNumber}</TableCell>
                      <TableCell>{l.originCity} → {l.destinationCity}</TableCell>
                      <TableCell>{formatINR(l.totalFreight)}</TableCell>
                      <TableCell><Badge variant={lm.variant}>{lm.label}</Badge></TableCell>
                      <TableCell className="text-right">
                        {isCancelled ? (
                          <span className="text-xs text-slate-500">Cancelled</span>
                        ) : (
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            <a href={`/api/pdf/lr/${l.id}`} className="inline-flex min-h-9 sm:min-h-8 items-center rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50">PDF</a>
                            <Link href={`/print/lr/${l.id}`} className="inline-flex min-h-9 sm:min-h-8 items-center rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50">Print</Link>
                            {l.docSignatureId && (
                              <Link href={`/verify/${l.docSignatureId}`} className="inline-flex min-h-9 sm:min-h-8 items-center gap-1 rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-medium text-teal-900 hover:bg-teal-100">
                                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> Verify
                              </Link>
                            )}
                          </div>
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
      )}
    </div>
  );
}
