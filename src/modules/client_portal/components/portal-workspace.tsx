"use client";

import React, { useState } from "react";
import Link from "next/link";
import { FileText, ShieldCheck } from "lucide-react";
import { Badge, Card, CardContent, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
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
  const availableTabs: Array<{ key: "billing" | "inventory" | "units" | "logistics"; label: string }> = [];
  if (hasBilling) availableTabs.push({ key: "billing", label: "Invoices & PDFs" });
  if (hasInventory) availableTabs.push({ key: "inventory", label: "Live Brand Stock" });
  if (hasUnits) availableTabs.push({ key: "units", label: "Units / Plot Status" });
  if (hasLogistics) availableTabs.push({ key: "logistics", label: "LR / POD Tracking" });

  const [tab, setTab] = useState(availableTabs[0]?.key ?? "billing");

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{tenantName} — Client Portal</h1>
          <p className="text-sm text-slate-500">
            Adaptive white-labeled portal exposing only tabs matching active parent modules ({availableTabs.length}).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {availableTabs.map((t) => (
            <Button key={t.key} size="sm" variant={tab === t.key ? "default" : "outline"} onClick={() => setTab(t.key)}>
              {t.label}
            </Button>
          ))}
        </div>
      </div>

      {tab === "billing" && hasBilling && (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader><TableRow><TableHead>Invoice</TableHead><TableHead>Date</TableHead><TableHead>Total</TableHead><TableHead>Status</TableHead><TableHead className="text-right">PDF / Verify</TableHead></TableRow></TableHeader>
              <TableBody>
                {invoices.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell className="font-mono text-xs font-semibold">{i.invoiceNumber}</TableCell>
                    <TableCell>{formatDateShort(i.issueDate)}</TableCell>
                    <TableCell className="font-semibold">{formatINR(i.grandTotal)}</TableCell>
                    <TableCell><Badge variant={i.status === "PAID" ? "success" : "info"}>{i.status}</Badge></TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex gap-1.5">
                        <a href={`/api/pdf/invoice/${i.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs">
                          <FileText className="h-3.5 w-3.5 text-teal-700" /> PDF
                        </a>
                        {i.docSignatureId && (
                          <Link href={`/verify/${i.docSignatureId}`} className="inline-flex items-center gap-1 rounded border border-teal-200 bg-teal-50 px-2 py-1 text-xs text-teal-800">
                            <ShieldCheck className="h-3.5 w-3.5" /> Verify
                          </Link>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {tab === "inventory" && hasInventory && (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader><TableRow><TableHead>SKU</TableHead><TableHead>Item</TableHead><TableHead>Godown</TableHead><TableHead>Batch</TableHead><TableHead>Available</TableHead></TableRow></TableHeader>
              <TableBody>
                {stock.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="font-mono text-xs">{s.sku}</TableCell>
                    <TableCell>{s.itemName}</TableCell>
                    <TableCell>{s.godownName}</TableCell>
                    <TableCell className="font-mono text-xs">{s.batchNumber}</TableCell>
                    <TableCell className="font-mono font-semibold">{s.qtyAvailable}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {tab === "units" && hasUnits && (
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
          {units.map((u) => (
            <Card key={u.id} className="p-3 text-center">
              <div className="font-mono text-sm font-bold">{u.code}</div>
              <Badge variant={u.status === "AVAILABLE" ? "success" : "warning"} className="mt-1">{u.status}</Badge>
            </Card>
          ))}
        </div>
      )}

      {tab === "logistics" && hasLogistics && (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader><TableRow><TableHead>LR No.</TableHead><TableHead>Route</TableHead><TableHead>Freight</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Proof</TableHead></TableRow></TableHeader>
              <TableBody>
                {lrs.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="font-mono text-xs font-semibold">{l.lrNumber}</TableCell>
                    <TableCell>{l.originCity} → {l.destinationCity}</TableCell>
                    <TableCell>{formatINR(l.totalFreight)}</TableCell>
                    <TableCell><Badge variant={l.status === "POD_VERIFIED" ? "success" : "info"}>{l.status}</Badge></TableCell>
                    <TableCell className="text-right">
                      {l.docSignatureId && (
                        <Link href={`/verify/${l.docSignatureId}`} className="text-xs text-teal-700 hover:underline">Verify PQC</Link>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
