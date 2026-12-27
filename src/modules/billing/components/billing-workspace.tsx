"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import {
  FileText,
  Printer,
  CheckCircle2,
  Plus,
  ShieldCheck,
  CreditCard,
  UserPlus,
  PackagePlus,
} from "lucide-react";
import {
  createCatalogItemAction,
  createInvoiceAction,
  createPartyAction,
  finalizeInvoiceAction,
  recordPaymentAction,
} from "@/modules/billing/actions";
import { useTerminology } from "@/components/providers/terminology-provider";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/fields";
import { formatINR } from "@/lib/decimal";
import { formatDateShort } from "@/lib/utils";

type BillingWorkspaceProps = {
  taxMode: string;
  enableMandiPatti: boolean;
  defaultTemplate: "a4_gst_invoice" | "thermal_80mm" | "a5_bilingual_patti" | "lr_3copy_bilty";
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    invoiceType: string;
    partyId: string;
    partyName: string;
    issueDate: Date | string;
    dueDate: Date | string | null;
    subtotal: string;
    cgstTotal: string;
    sgstTotal: string;
    igstTotal: string;
    grandTotal: string;
    paidAmount: string;
    status: string;
    printTemplate: string;
    docSignatureId: string | null;
  }>;
  parties: Array<{ id: string; name: string; partyType: string; city: string | null; gstinMasked: string | null }>;
  items: Array<{ id: string; sku: string; name: string; unit: string; hsnSac: string | null; taxRate: string; salePrice: string }>;
  payments: Array<{ id: string; paymentNumber: string; partyName: string; amount: string; mode: string; paymentDate: Date | string }>;
};

export function BillingWorkspace({
  taxMode,
  enableMandiPatti,
  defaultTemplate,
  invoices,
  parties,
  items,
  payments,
}: BillingWorkspaceProps) {
  const router = useRouter();
  const { t } = useTerminology();
  const partyTerm = t("party", "Party");
  const invoiceTerm = t("invoice", "Invoice");
  const itemTerm = t("item", "Item");

  const [tab, setTab] = useState<"invoices" | "new" | "parties" | "items" | "payments">("invoices");
  const [busy, setBusy] = useState(false);

  // Invoice form state
  const [partyId, setPartyId] = useState(parties[0]?.id ?? "");
  const [invoiceType, setInvoiceType] = useState<"TAX_INVOICE" | "BILL_OF_SUPPLY" | "PATTI">(
    taxMode === "GST" ? "TAX_INVOICE" : enableMandiPatti ? "PATTI" : "BILL_OF_SUPPLY",
  );
  const [template, setTemplate] = useState(defaultTemplate);
  const [isInterState, setIsInterState] = useState(false);
  const [finalizeNow, setFinalizeNow] = useState(true);
  const [selectedItemId, setSelectedItemId] = useState(items[0]?.id ?? "");
  const [desc, setDesc] = useState(items[0]?.name ?? "");
  const [qty, setQty] = useState("1");
  const [rate, setRate] = useState(items[0]?.salePrice ?? "100");
  const [taxRate, setTaxRate] = useState(items[0]?.taxRate ?? (taxMode === "GST" ? "18" : "0"));

  // Mandi fields
  const [commodity, setCommodity] = useState("Soybean / सोयाबीन");
  const [grossWt, setGrossWt] = useState("520");
  const [tareWt, setTareWt] = useState("20");
  const [rateQtl, setRateQtl] = useState("4600");
  const [hamali, setHamali] = useState("150");
  const [tulai, setTulai] = useState("50");
  const [commPct, setCommPct] = useState("2.5");

  // Party form
  const [pName, setPName] = useState("");
  const [pPhone, setPPhone] = useState("");
  const [pCity, setPCity] = useState("Nagpur");
  const [pGstin, setPGstin] = useState("");

  // Item form
  const [iSku, setISku] = useState("");
  const [iName, setIName] = useState("");
  const [iUnit, setIUnit] = useState("BOX");
  const [iHsn, setIHsn] = useState("3004");
  const [iPrice, setIPrice] = useState("250");
  const [iTax, setITax] = useState(taxMode === "GST" ? "18" : "0");

  // Payment quick form
  const [payInvId, setPayInvId] = useState("");
  const [payAmt, setPayAmt] = useState("");
  const [payMode, setPayMode] = useState<"UPI" | "CASH" | "NEFT">("UPI");

  const totalBilled = invoices.reduce((acc, inv) => acc + Number(inv.grandTotal), 0);
  const totalCollected = invoices.reduce((acc, inv) => acc + Number(inv.paidAmount), 0);
  const totalPending = Math.max(0, totalBilled - totalCollected);

  const handleItemSelect = (id: string) => {
    setSelectedItemId(id);
    const found = items.find((x) => x.id === id);
    if (found) {
      setDesc(found.name);
      setRate(found.salePrice);
      setTaxRate(found.taxRate);
    }
  };

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!partyId) {
      toast.error(`Please select or create a ${partyTerm} first.`);
      return;
    }
    setBusy(true);
    try {
      const payload = {
        partyId,
        invoiceType,
        printTemplate: template,
        isInterState,
        finalizeNow,
        lines: [
          {
            itemId: selectedItemId || null,
            description: desc || commodity,
            qty: Number(qty),
            unit: items.find((x) => x.id === selectedItemId)?.unit ?? "PCS",
            rate: Number(rate),
            taxRate: taxMode === "GST" ? Number(taxRate) : 0,
          },
        ],
        ...(invoiceType === "PATTI"
          ? {
              mandi: {
                commodity,
                bagsCount: 10,
                grossWeightKg: Number(grossWt),
                tareWeightKg: Number(tareWt),
                ratePerQuintal: Number(rateQtl),
                hamaliCharge: Number(hamali),
                tulaiCharge: Number(tulai),
                commissionPct: Number(commPct),
              },
            }
          : {}),
      };
      const res = await createInvoiceAction(payload);
      toast.success(
        `${invoiceTerm} ${res.invoiceNumber} created${res.docSignatureId ? " & PQC signed!" : " as draft."}`,
      );
      setTab("invoices");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create invoice");
    } finally {
      setBusy(false);
    }
  };

  const handleFinalize = async (invoiceId: string) => {
    setBusy(true);
    try {
      const res = await finalizeInvoiceAction(invoiceId);
      toast.success(`Finalized & signed (${res.docSignatureId})`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Finalization failed");
    } finally {
      setBusy(false);
    }
  };

  const handleCreateParty = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await createPartyAction({
        partyType: "CUSTOMER",
        name: pName,
        phone: pPhone,
        city: pCity,
        gstin: pGstin,
      });
      toast.success(`${partyTerm} created (GSTIN encrypted at rest).`);
      setPName("");
      setPPhone("");
      setPGstin("");
      setPartyId(res.id);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(false);
    }
  };

  const handleCreateItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await createCatalogItemAction({
        sku: iSku,
        name: iName,
        unit: iUnit,
        hsnSac: iHsn,
        salePrice: Number(iPrice),
        taxRate: Number(iTax),
        trackBatches: true,
      });
      toast.success(`${itemTerm} added to catalog.`);
      setISku("");
      setIName("");
      setSelectedItemId(res.id);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payInvId) return;
    setBusy(true);
    try {
      const res = await recordPaymentAction({
        invoiceId: payInvId,
        amount: Number(payAmt),
        mode: payMode,
      });
      toast.success(`Payment ${res.paymentNumber} recorded (${res.newStatus}).`);
      setPayAmt("");
      setPayInvId("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Payment failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {invoiceTerm}s & Settlements
          </h1>
          <p className="text-sm text-slate-500">
            Row-locked numbering, pure-JS PDF engine, atomic inventory hook & hybrid ML-DSA-65 QR proof.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(["invoices", "new", "parties", "items", "payments"] as const).map((k) => (
            <Button
              key={k}
              size="sm"
              variant={tab === k ? "default" : "outline"}
              onClick={() => setTab(k)}
            >
              {k === "new" && <Plus className="h-3.5 w-3.5" />}
              {k === "parties" && <UserPlus className="h-3.5 w-3.5" />}
              {k === "items" && <PackagePlus className="h-3.5 w-3.5" />}
              {k === "payments" && <CreditCard className="h-3.5 w-3.5" />}
              {k === "invoices"
                ? `${invoiceTerm}s`
                : k === "new"
                  ? `New ${invoiceTerm}`
                  : k === "parties"
                    ? `${partyTerm}s`
                    : k === "items"
                      ? `Catalog`
                      : "Payments"}
            </Button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Billed</CardDescription>
            <CardTitle className="text-xl">{formatINR(totalBilled)}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Collected</CardDescription>
            <CardTitle className="text-xl text-emerald-700">{formatINR(totalCollected)}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Outstanding Balance</CardDescription>
            <CardTitle className="text-xl text-amber-700">{formatINR(totalPending)}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      {tab === "invoices" && (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Number</TableHead>
                  <TableHead>{partyTerm}</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Total</TableHead>
                  <TableHead>Paid</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>PQC Proof</TableHead>
                  <TableHead className="text-right">Print / Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invoices.map((inv) => (
                  <TableRow key={inv.id}>
                    <TableCell className="font-mono text-xs font-semibold">{inv.invoiceNumber}</TableCell>
                    <TableCell>{inv.partyName}</TableCell>
                    <TableCell className="text-xs text-slate-500">{formatDateShort(inv.issueDate)}</TableCell>
                    <TableCell className="font-semibold">{formatINR(inv.grandTotal)}</TableCell>
                    <TableCell className="text-emerald-700">{formatINR(inv.paidAmount)}</TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          inv.status === "PAID"
                            ? "success"
                            : inv.status === "FINALIZED" || inv.status === "PARTIAL"
                              ? "info"
                              : "warning"
                        }
                      >
                        {inv.status}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {inv.docSignatureId ? (
                        <Link
                          href={`/verify/${inv.docSignatureId}`}
                          className="inline-flex items-center gap-1 font-mono text-[11px] text-teal-700 hover:underline"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" /> {inv.docSignatureId.slice(0, 12)}
                        </Link>
                      ) : (
                        <span className="text-xs text-slate-400">Draft</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {inv.status === "DRAFT" && (
                          <Button size="sm" onClick={() => handleFinalize(inv.id)} disabled={busy}>
                            <CheckCircle2 className="h-3.5 w-3.5" /> Finalize
                          </Button>
                        )}
                        <a
                          href={`/api/pdf/invoice/${inv.id}?template=${inv.printTemplate}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs hover:bg-slate-50"
                          title="Download Pure-JS PDF"
                        >
                          <FileText className="h-3.5 w-3.5 text-teal-700" /> PDF
                        </a>
                        <Link
                          href={`/print/invoice/${inv.id}?template=${inv.printTemplate}`}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs hover:bg-slate-50"
                          title="Browser print view"
                        >
                          <Printer className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {invoices.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={8} className="py-8 text-center text-sm text-slate-500">
                      No {invoiceTerm.toLowerCase()}s yet. Click &ldquo;New {invoiceTerm}&rdquo; to create one.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {tab === "new" && (
        <Card>
          <CardHeader>
            <CardTitle>Create {invoiceTerm}</CardTitle>
            <CardDescription>
              Finalizing emits <code className="font-mono">invoice.finalized</code> inside InnoDB transaction (deducting stock if inventory is enabled) and signs a PQC verification QR.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateInvoice} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5">
                <Label>{partyTerm}</Label>
                <Select value={partyId} onChange={(e) => setPartyId(e.target.value)} required>
                  <option value="">Select {partyTerm}</option>
                  {parties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} {p.city ? `(${p.city})` : ""}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Document Type</Label>
                <Select
                  value={invoiceType}
                  onChange={(e) => setInvoiceType(e.target.value as "TAX_INVOICE" | "BILL_OF_SUPPLY" | "PATTI")}
                >
                  <option value="TAX_INVOICE">Tax Invoice (GST)</option>
                  <option value="BILL_OF_SUPPLY">Bill of Supply (Non-GST)</option>
                  {enableMandiPatti && <option value="PATTI">Bilingual Mandi Patti</option>}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Print / PDF Template</Label>
                <Select
                  value={template}
                  onChange={(e) => setTemplate(e.target.value as typeof template)}
                >
                  <option value="a4_gst_invoice">A4 GST Invoice</option>
                  <option value="thermal_80mm">Thermal 80mm Receipt</option>
                  <option value="a5_bilingual_patti">A5 Bilingual Patti (EN/MR/HI)</option>
                </Select>
              </div>

              {invoiceType !== "PATTI" ? (
                <>
                  <div className="space-y-1.5">
                    <Label>{itemTerm} (Optional stock link)</Label>
                    <Select value={selectedItemId} onChange={(e) => handleItemSelect(e.target.value)}>
                      <option value="">Custom line item</option>
                      {items.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.sku} — {it.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label>Description</Label>
                    <Input required value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Service / SKU description" />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Quantity</Label>
                    <Input type="number" step="0.0001" required value={qty} onChange={(e) => setQty(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Rate (₹)</Label>
                    <Input type="number" step="0.01" required value={rate} onChange={(e) => setRate(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>GST Rate (%)</Label>
                    <Input type="number" step="0.01" value={taxRate} onChange={(e) => setTaxRate(e.target.value)} />
                  </div>
                </>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <Label>Commodity (English / मराठी / हिंदी)</Label>
                    <Input value={commodity} onChange={(e) => setCommodity(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Gross Weight (kg)</Label>
                    <Input type="number" step="0.01" value={grossWt} onChange={(e) => setGrossWt(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Tare Weight (kg)</Label>
                    <Input type="number" step="0.01" value={tareWt} onChange={(e) => setTareWt(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Rate per Quintal (₹)</Label>
                    <Input type="number" step="0.01" value={rateQtl} onChange={(e) => setRateQtl(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Hamali (₹)</Label>
                    <Input type="number" step="0.01" value={hamali} onChange={(e) => setHamali(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Tulai (₹)</Label>
                    <Input type="number" step="0.01" value={tulai} onChange={(e) => setTulai(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Commission (%)</Label>
                    <Input type="number" step="0.01" value={commPct} onChange={(e) => setCommPct(e.target.value)} />
                  </div>
                </>
              )}

              <div className="flex items-center gap-4 sm:col-span-2 lg:col-span-3">
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input type="checkbox" checked={isInterState} onChange={(e) => setIsInterState(e.target.checked)} className="accent-teal-700" />
                  Inter-state supply (IGST)
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input type="checkbox" checked={finalizeNow} onChange={(e) => setFinalizeNow(e.target.checked)} className="accent-teal-700" />
                  Finalize immediately (deduct stock + PQC sign QR)
                </label>
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <Button type="submit" disabled={busy}>
                  <CheckCircle2 className="h-4 w-4" />
                  {busy ? "Processing..." : finalizeNow ? `Create & Finalize ${invoiceTerm}` : "Save Draft"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {tab === "parties" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>Add {partyTerm}</CardTitle>
              <CardDescription>GSTIN & PAN encrypted with AES-256-GCM + AAD.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreateParty} className="space-y-3">
                <div className="space-y-1">
                  <Label>Name</Label>
                  <Input required value={pName} onChange={(e) => setPName(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>Phone</Label>
                  <Input value={pPhone} onChange={(e) => setPPhone(e.target.value)} placeholder="+919822000000" />
                </div>
                <div className="space-y-1">
                  <Label>City</Label>
                  <Input value={pCity} onChange={(e) => setPCity(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>GSTIN (Encrypted)</Label>
                  <Input value={pGstin} onChange={(e) => setPGstin(e.target.value.toUpperCase())} />
                </div>
                <Button type="submit" className="w-full" disabled={busy}>Add {partyTerm}</Button>
              </form>
            </CardContent>
          </Card>
          <Card className="lg:col-span-2">
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>City</TableHead>
                    <TableHead>GSTIN (Masked)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {parties.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="font-medium">{p.name}</TableCell>
                      <TableCell><Badge variant="secondary">{p.partyType}</Badge></TableCell>
                      <TableCell>{p.city ?? "—"}</TableCell>
                      <TableCell className="font-mono text-xs">{p.gstinMasked ?? "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "items" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>Add {itemTerm}</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreateItem} className="space-y-3">
                <div className="space-y-1"><Label>SKU</Label><Input required value={iSku} onChange={(e) => setISku(e.target.value)} /></div>
                <div className="space-y-1"><Label>Name</Label><Input required value={iName} onChange={(e) => setIName(e.target.value)} /></div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1"><Label>Unit</Label><Input value={iUnit} onChange={(e) => setIUnit(e.target.value)} /></div>
                  <div className="space-y-1"><Label>HSN/SAC</Label><Input value={iHsn} onChange={(e) => setIHsn(e.target.value)} /></div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1"><Label>Sale Price</Label><Input type="number" step="0.01" value={iPrice} onChange={(e) => setIPrice(e.target.value)} /></div>
                  <div className="space-y-1"><Label>GST %</Label><Input type="number" step="0.01" value={iTax} onChange={(e) => setITax(e.target.value)} /></div>
                </div>
                <Button type="submit" className="w-full" disabled={busy}>Save {itemTerm}</Button>
              </form>
            </CardContent>
          </Card>
          <Card className="lg:col-span-2">
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow><TableHead>SKU</TableHead><TableHead>Name</TableHead><TableHead>HSN</TableHead><TableHead>Rate</TableHead><TableHead>Tax</TableHead></TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((it) => (
                    <TableRow key={it.id}>
                      <TableCell className="font-mono text-xs">{it.sku}</TableCell>
                      <TableCell>{it.name}</TableCell>
                      <TableCell className="font-mono text-xs">{it.hsnSac ?? "—"}</TableCell>
                      <TableCell>{formatINR(it.salePrice)}</TableCell>
                      <TableCell>{it.taxRate}%</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "payments" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader><CardTitle>Record Payment</CardTitle></CardHeader>
            <CardContent>
              <form onSubmit={handleRecordPayment} className="space-y-3">
                <div className="space-y-1">
                  <Label>{invoiceTerm}</Label>
                  <Select value={payInvId} onChange={(e) => setPayInvId(e.target.value)} required>
                    <option value="">Select open {invoiceTerm}</option>
                    {invoices.filter((i) => i.status !== "PAID" && i.status !== "CANCELLED").map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.invoiceNumber} — Bal ₹{(Number(i.grandTotal) - Number(i.paidAmount)).toFixed(2)}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1"><Label>Amount (₹)</Label><Input type="number" step="0.01" required value={payAmt} onChange={(e) => setPayAmt(e.target.value)} /></div>
                <div className="space-y-1">
                  <Label>Mode</Label>
                  <Select value={payMode} onChange={(e) => setPayMode(e.target.value as "UPI" | "CASH" | "NEFT")}>
                    <option value="UPI">UPI</option>
                    <option value="CASH">Cash</option>
                    <option value="NEFT">NEFT / RTGS</option>
                  </Select>
                </div>
                <Button type="submit" className="w-full" disabled={busy}>Record Payment</Button>
              </form>
            </CardContent>
          </Card>
          <Card className="lg:col-span-2">
            <CardContent className="p-0">
              <Table>
                <TableHeader><TableRow><TableHead>Receipt</TableHead><TableHead>{partyTerm}</TableHead><TableHead>Mode</TableHead><TableHead>Amount</TableHead><TableHead>Date</TableHead></TableRow></TableHeader>
                <TableBody>
                  {payments.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="font-mono text-xs">{p.paymentNumber}</TableCell>
                      <TableCell>{p.partyName}</TableCell>
                      <TableCell><Badge variant="secondary">{p.mode}</Badge></TableCell>
                      <TableCell className="font-semibold text-emerald-700">{formatINR(p.amount)}</TableCell>
                      <TableCell className="text-xs text-slate-500">{formatDateShort(p.paymentDate)}</TableCell>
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
