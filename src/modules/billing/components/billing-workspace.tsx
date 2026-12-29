"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import {
  CheckCircle2,
  CreditCard,
  Download,
  FileText,
  PackagePlus,
  Plus,
  Printer,
  ShieldCheck,
  Trash2,
  UserPlus,
  XCircle,
} from "lucide-react";
import {
  cancelInvoiceAction,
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
import { ConfirmDialog, EmptyState, InlineHint, SearchInput, TabBar } from "@/components/ui/ux";
import { downloadCsv } from "@/lib/csv";
import { todayIsoIst } from "@/lib/date-utils";
import {
  addMoney,
  compareMoney,
  formatINR,
  mulWeightKgByQuintalRate,
  percentOfMoney,
  subMoney,
  subQty,
} from "@/lib/decimal";
import { computeMultiLineInvoiceTotals } from "@/modules/billing/math";
import { formatDateShort } from "@/lib/utils";

type BillingWorkspaceProps = {
  initialTab?: "invoices" | "new" | "parties" | "items" | "payments";
  defaultMonth?: string;
  taxMode: string;
  enableMandiPatti: boolean;
  enableThermal80mm?: boolean;
  canFinalize?: boolean;
  canCancel?: boolean;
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

const INVOICE_STATUS_META: Record<string, { label: string; variant: "success" | "info" | "warning" | "secondary" }> = {
  PAID: { label: "Paid", variant: "success" },
  PARTIAL: { label: "Part Paid", variant: "info" },
  FINALIZED: { label: "Final / Unpaid", variant: "info" },
  DRAFT: { label: "Draft", variant: "warning" },
  CANCELLED: { label: "Cancelled", variant: "secondary" },
};

export function BillingWorkspace({
  initialTab = "invoices",
  defaultMonth,
  taxMode,
  enableMandiPatti,
  enableThermal80mm = true,
  canFinalize = true,
  canCancel = false,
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

  const [tab, setTab] = useState<"invoices" | "new" | "parties" | "items" | "payments">(initialTab);
  const [prevInitialTab, setPrevInitialTab] = useState(initialTab);
  if (initialTab !== prevInitialTab) {
    setPrevInitialTab(initialTab);
    setTab(initialTab);
  }
  const [gstrMonth, setGstrMonth] = useState(() => defaultMonth || todayIsoIst().slice(0, 7));
  const [busy, setBusy] = useState(false);

  const handleGstrDownload = async (format: "json" | "csv") => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(gstrMonth.trim())) {
      toast.error("Please choose a valid month (YYYY-MM) before downloading GSTR-1.");
      return;
    }
    setBusy(true);
    try {
      const resp = await fetch(
        `/api/exports/gstr1?month=${encodeURIComponent(gstrMonth.trim())}&format=${format}`,
        { method: "GET" },
      );
      if (!resp.ok) {
        const body = (await resp.json().catch(() => ({}))) as { error?: string };
        toast.error(body.error || `GSTR-1 export failed (HTTP ${resp.status}).`);
        return;
      }
      const includedCount = Number(resp.headers.get("X-OBAF-GSTR1-Included") ?? "-1");
      const warnCount = Number(resp.headers.get("X-OBAF-GSTR1-Warnings") ?? "0");
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `gstr1-${gstrMonth.trim()}.${format}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (includedCount === 0) {
        toast.warning(`No finalized GST bills found for ${gstrMonth.trim()} — empty summary downloaded.`);
      } else if (warnCount > 0) {
        toast.warning(`Downloaded GSTR-1 (${includedCount} bill(s), ${warnCount} pre-flight warning(s)). Review warnings before filing.`);
      } else {
        toast.success(`Downloaded GSTR-1 ${format.toUpperCase()} for ${gstrMonth.trim()} (${includedCount} bill(s)).`);
      }
    } catch {
      toast.error("Network error while exporting GSTR-1. Please retry.");
    } finally {
      setBusy(false);
    }
  };

  // Filters
  const [invSearch, setInvSearch] = useState("");
  const [invStatus, setInvStatus] = useState<string>("ALL");
  const [cancelTarget, setCancelTarget] = useState<{ id: string; invoiceNumber: string; status: string } | null>(null);
  const [cancelReason, setCancelReason] = useState("");

  // Invoice form state
  const [partyId, setPartyId] = useState(parties[0]?.id ?? "");
  const [invoiceType, setInvoiceType] = useState<"TAX_INVOICE" | "BILL_OF_SUPPLY" | "PATTI">(
    taxMode === "GST" ? "TAX_INVOICE" : enableMandiPatti ? "PATTI" : "BILL_OF_SUPPLY",
  );
  const [template, setTemplate] = useState(defaultTemplate);
  const [isInterState, setIsInterState] = useState(false);
  const [finalizeNow, setFinalizeNow] = useState(canFinalize);
  const [lines, setLines] = useState<
    Array<{ id: string; itemId: string; description: string; qty: string; rate: string; taxRate: string }>
  >([
    {
      id: "line-1",
      itemId: items[0]?.id ?? "",
      description: items[0]?.name ?? "",
      qty: "1",
      rate: items[0]?.salePrice ?? "100",
      taxRate: items[0]?.taxRate ?? (taxMode === "GST" ? "18" : "0"),
    },
  ]);

  // Mandi fields
  const [commodity, setCommodity] = useState("Soybean / सोयाबीन");
  const [bagsCount, setBagsCount] = useState("10");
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

  const openInvoices = useMemo(
    () => invoices.filter((i) => i.status === "FINALIZED" || i.status === "PARTIAL"),
    [invoices],
  );

  const filteredInvoices = useMemo(() => {
    const q = invSearch.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (invStatus !== "ALL" && inv.status !== invStatus) return false;
      if (!q) return true;
      return (
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.partyName.toLowerCase().includes(q)
      );
    });
  }, [invoices, invSearch, invStatus]);

  const activeInvoices = useMemo(
    () => invoices.filter((i) => i.status !== "CANCELLED" && i.status !== "DRAFT"),
    [invoices],
  );
  const draftCount = useMemo(
    () => invoices.filter((i) => i.status === "DRAFT").length,
    [invoices],
  );
  const totalBilled = activeInvoices.reduce((acc, inv) => addMoney(acc, inv.grandTotal), "0.00");
  const totalCollected = activeInvoices.reduce((acc, inv) => addMoney(acc, inv.paidAmount), "0.00");
  const totalPendingRaw = subMoney(totalBilled, totalCollected);
  const totalPending = compareMoney(totalPendingRaw, "0.00") > 0 ? totalPendingRaw : "0.00";

  // Live bill preview (safe BigInt exact math, avoids surprises before saving)
  const preview = useMemo(() => {
    try {
      if (invoiceType === "PATTI") {
        const netKg = subQty(grossWt || "0", tareWt || "0");
        if (Number(netKg) <= 0) return { label: "Net Payable", total: "0.00", detail: "Gross weight must exceed tare weight" };
        const grossVal = mulWeightKgByQuintalRate(netKg, rateQtl || "0");
        const comm = percentOfMoney(grossVal, commPct || "0");
        const deductions = addMoney(addMoney(hamali || "0", tulai || "0"), comm);
        const netPay = subMoney(grossVal, deductions);
        return {
          label: "Net Payable",
          total: compareMoney(netPay, "0.00") >= 0 ? netPay : "0.00",
          detail: `Net ${Number(netKg).toFixed(2)} kg • Gross ${formatINR(grossVal)} − Deductions ${formatINR(deductions)}`,
        };
      }
      const calc = computeMultiLineInvoiceTotals(lines, {
        taxMode: invoiceType === "BILL_OF_SUPPLY" ? "NON_GST" : taxMode,
        isInterState,
      });
      if (compareMoney(calc.taxTotal, "0.00") > 0) {
        return {
          label: "Estimated Total",
          total: calc.grandTotal,
          detail: isInterState
            ? `Subtotal ${formatINR(calc.subtotal)} + IGST ${formatINR(calc.igstTotal)}`
            : `Subtotal ${formatINR(calc.subtotal)} + CGST ${formatINR(calc.cgstTotal)} + SGST ${formatINR(calc.sgstTotal)}`,
        };
      }
      return { label: "Estimated Total", total: calc.subtotal, detail: `No tax applied` };
    } catch {
      return { label: "Estimated Total", total: "0.00", detail: "Enter valid numbers to preview" };
    }
  }, [invoiceType, grossWt, tareWt, rateQtl, commPct, hamali, tulai, lines, taxMode, isInterState]);

  const updateLine = (lineId: string, patch: Partial<(typeof lines)[number]>) => {
    setLines((prev) => prev.map((ln) => (ln.id === lineId ? { ...ln, ...patch } : ln)));
  };

  const handleLineItemSelect = (lineId: string, id: string) => {
    const found = items.find((x) => x.id === id);
    if (found) {
      updateLine(lineId, {
        itemId: id,
        description: found.name,
        rate: found.salePrice,
        taxRate: found.taxRate,
      });
    } else {
      updateLine(lineId, { itemId: "" });
    }
  };

  const handleAddLine = () => {
    setLines((prev) => [
      ...prev,
      {
        id: `line-${Date.now()}-${prev.length + 1}`,
        itemId: "",
        description: "",
        qty: "1",
        rate: "0",
        taxRate: taxMode === "GST" ? "18" : "0",
      },
    ]);
  };

  const handleRemoveLine = (lineId: string) => {
    setLines((prev) => (prev.length > 1 ? prev.filter((ln) => ln.id !== lineId) : prev));
  };

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!partyId) {
      toast.error(`Please select or add a ${partyTerm} first.`);
      return;
    }
    setBusy(true);
    try {
      const effectiveTaxEnabled = taxMode === "GST" && invoiceType !== "BILL_OF_SUPPLY";
      const payload = {
        partyId,
        invoiceType,
        printTemplate: template,
        isInterState: effectiveTaxEnabled && isInterState,
        finalizeNow,
        lines:
          invoiceType === "PATTI"
            ? [
                {
                  itemId: null,
                  description: commodity,
                  qty: 1,
                  unit: "KG",
                  rate: 0,
                  taxRate: 0,
                },
              ]
            : lines.map((ln) => ({
                itemId: ln.itemId || null,
                description: ln.description || "Item",
                qty: Number(ln.qty),
                unit: items.find((x) => x.id === ln.itemId)?.unit ?? "PCS",
                rate: Number(ln.rate),
                taxRate: effectiveTaxEnabled ? Number(ln.taxRate) : 0,
              })),
        ...(invoiceType === "PATTI"
          ? {
              mandi: {
                commodity,
                bagsCount: Number(bagsCount) || 0,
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
        `${invoiceTerm} ${res.invoiceNumber} saved${res.docSignatureId ? " and signed!" : " as a draft."}`,
      );
      setLines([
        {
          id: `line-${Date.now()}`,
          itemId: items[0]?.id ?? "",
          description: items[0]?.name ?? "",
          qty: "1",
          rate: items[0]?.salePrice ?? "0",
          taxRate: items[0]?.taxRate ?? (taxMode === "GST" ? "18" : "0"),
        },
      ]);
      setIsInterState(false);
      setCommodity("Soybean / सोयाबीन");
      setBagsCount("10");
      setGrossWt("520");
      setTareWt("20");
      setRateQtl("4600");
      setTab("invoices");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Could not create ${invoiceTerm.toLowerCase()}.`);
    } finally {
      setBusy(false);
    }
  };

  const handleFinalize = async (invoiceId: string) => {
    setBusy(true);
    try {
      const res = await finalizeInvoiceAction(invoiceId);
      toast.success(`Finalized & ready to share (${res.docSignatureId}).`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not finalize this bill.");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    setBusy(true);
    try {
      await cancelInvoiceAction({
        invoiceId: cancelTarget.id,
        reason: cancelReason.trim() || "Cancelled from billing workspace",
      });
      toast.success(`Cancelled ${cancelTarget.invoiceNumber}.`);
      setCancelTarget(null);
      setCancelReason("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not cancel this bill.");
    } finally {
      setBusy(false);
    }
  };

  const handleExportInvoicesCsv = () => {
    downloadCsv(
      "invoices",
      ["Bill No.", partyTerm, "Date", "Subtotal", "CGST", "SGST", "IGST", "Total", "Paid", "Status", "Verification ID"],
      filteredInvoices.map((inv) => [
        inv.invoiceNumber,
        inv.partyName,
        formatDateShort(inv.issueDate),
        inv.subtotal,
        inv.cgstTotal,
        inv.sgstTotal,
        inv.igstTotal,
        inv.grandTotal,
        inv.paidAmount,
        inv.status,
        inv.docSignatureId ?? "",
      ]),
    );
  };

  const handleCreateParty = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await createPartyAction({
        partyType: "CUSTOMER",
        name: pName.trim(),
        phone: pPhone.trim(),
        city: pCity.trim(),
        gstin: pGstin.trim(),
      });
      toast.success(`${partyTerm} added safely.`);
      setPName("");
      setPPhone("");
      setPGstin("");
      setPartyId(res.id);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Could not add ${partyTerm.toLowerCase()}.`);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await createCatalogItemAction({
        sku: iSku.trim(),
        name: iName.trim(),
        unit: iUnit.trim() || "PCS",
        hsnSac: iHsn.trim(),
        salePrice: Number(iPrice),
        taxRate: Number(iTax),
        trackBatches: true,
      });
      toast.success(`${itemTerm} added to your catalog.`);
      setISku("");
      setIName("");
      setLines((prev) =>
        prev.map((ln, idx) =>
          idx === 0 && !ln.description && !ln.itemId
            ? { ...ln, itemId: res.id, description: iName.trim(), rate: iPrice, taxRate: iTax }
            : ln,
        ),
      );
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Could not add ${itemTerm.toLowerCase()}.`);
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
      toast.success(`Payment ${res.paymentNumber} saved.`);
      setPayAmt("");
      setPayInvId("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not record payment.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {invoiceTerm}s & Payments
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Create bills, track collections, download PDFs, and print receipts easily.
          </p>
        </div>
        <TabBar
          ariaLabel="Billing sections"
          active={tab}
          onChange={setTab}
          tabs={[
            { key: "invoices", label: `${invoiceTerm}s`, badge: invoices.length },
            { key: "new", label: `New ${invoiceTerm}`, icon: Plus },
            { key: "parties", label: `${partyTerm}s`, icon: UserPlus, badge: parties.length },
            { key: "items", label: "Catalog", icon: PackagePlus, badge: items.length },
            { key: "payments", label: "Payments", icon: CreditCard, badge: openInvoices.length },
          ]}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-4">
            <CardDescription>
              Finalized Billed{draftCount > 0 ? ` (${draftCount} draft${draftCount === 1 ? "" : "s"} excluded)` : ""}
            </CardDescription>
            <CardTitle className="text-2xl">{formatINR(totalBilled)}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-4">
            <CardDescription>Received</CardDescription>
            <CardTitle className="text-2xl text-emerald-700">{formatINR(totalCollected)}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-4">
            <CardDescription>Pending to Collect</CardDescription>
            <CardTitle className="text-2xl text-amber-800">{formatINR(totalPending)}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      {tab === "invoices" && (
        <Card>
          <div className="flex flex-col gap-2.5 border-b border-slate-100 p-4 sm:flex-row sm:items-center">
            <SearchInput
              value={invSearch}
              onChange={setInvSearch}
              placeholder={`Search by bill number or ${partyTerm.toLowerCase()}...`}
              label={`Search ${invoiceTerm.toLowerCase()}s`}
            />
            <Select
              aria-label="Filter by bill status"
              value={invStatus}
              onChange={(e) => setInvStatus(e.target.value)}
              className="sm:w-44"
            >
              <option value="ALL">All statuses ({invoices.length})</option>
              <option value="DRAFT">Draft</option>
              <option value="FINALIZED">Final / Unpaid</option>
              <option value="PARTIAL">Part Paid</option>
              <option value="PAID">Paid</option>
              <option value="CANCELLED">Cancelled</option>
            </Select>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleExportInvoicesCsv}
              disabled={filteredInvoices.length === 0}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
            </Button>
            {canFinalize && taxMode === "GST" && (
              <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
                <Input
                  type="month"
                  aria-label="GSTR-1 export month"
                  value={gstrMonth}
                  onChange={(e) => setGstrMonth(e.target.value)}
                  className="h-11 w-40 text-xs sm:h-9 sm:w-36"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void handleGstrDownload("json")}
                  className="border-teal-300 bg-teal-50 text-teal-900 hover:bg-teal-100"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" /> GSTR-1 JSON
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void handleGstrDownload("csv")}
                >
                  GSTR-1 CSV
                </Button>
              </div>
            )}
          </div>
          <CardContent className="p-0">
            {filteredInvoices.length === 0 ? (
              <EmptyState
                icon={FileText}
                title={invoices.length === 0 ? `No ${invoiceTerm.toLowerCase()}s yet` : "No matching bills"}
                description={
                  invoices.length === 0
                    ? `Create your first ${invoiceTerm.toLowerCase()} to download a PDF or print a receipt.`
                    : "Try clearing your search or choosing a different status filter."
                }
                actionLabel={invoices.length === 0 ? `New ${invoiceTerm}` : "Reset Filters"}
                onAction={() => {
                  if (invoices.length === 0) setTab("new");
                  else {
                    setInvSearch("");
                    setInvStatus("ALL");
                  }
                }}
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Bill No.</TableHead>
                    <TableHead>{partyTerm}</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Total</TableHead>
                    <TableHead>Paid</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Authenticity</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredInvoices.map((inv) => {
                    const sm = INVOICE_STATUS_META[inv.status] ?? { label: inv.status, variant: "secondary" as const };
                    return (
                      <TableRow key={inv.id}>
                        <TableCell className="font-mono text-xs font-semibold">{inv.invoiceNumber}</TableCell>
                        <TableCell className="font-medium">{inv.partyName}</TableCell>
                        <TableCell className="text-xs text-slate-600">{formatDateShort(inv.issueDate)}</TableCell>
                        <TableCell className="font-semibold">{formatINR(inv.grandTotal)}</TableCell>
                        <TableCell className="text-emerald-700">{formatINR(inv.paidAmount)}</TableCell>
                        <TableCell>
                          <Badge variant={sm.variant}>{sm.label}</Badge>
                        </TableCell>
                        <TableCell>
                          {inv.docSignatureId ? (
                            <Link
                              href={`/verify/${inv.docSignatureId}`}
                              className="inline-flex items-center gap-1 font-mono text-xs text-teal-700 hover:underline"
                            >
                              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> {inv.docSignatureId.slice(0, 12)}
                            </Link>
                          ) : (
                            <span className="text-xs text-slate-500">Draft</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {inv.status === "DRAFT" && canFinalize && (
                              <Button size="sm" onClick={() => handleFinalize(inv.id)} disabled={busy}>
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Finalize
                              </Button>
                            )}
                            <a
                              href={`/api/pdf/invoice/${inv.id}?template=${encodeURIComponent(inv.printTemplate)}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex min-h-11 sm:min-h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50"
                              title="Download PDF"
                            >
                              <FileText className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" /> PDF
                            </a>
                            <Link
                              href={`/print/invoice/${inv.id}?template=${encodeURIComponent(inv.printTemplate)}`}
                              className="inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 items-center justify-center rounded-md border border-slate-300 bg-white px-2 py-1 text-xs hover:bg-slate-50"
                              aria-label={`Print ${inv.invoiceNumber}`}
                              title="Print receipt"
                            >
                              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                            </Link>
                            {canCancel &&
                              (inv.status === "DRAFT" || inv.status === "FINALIZED") &&
                              compareMoney(inv.paidAmount, "0.00") === 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCancelTarget({
                                      id: inv.id,
                                      invoiceNumber: inv.invoiceNumber,
                                      status: inv.status,
                                    })
                                  }
                                  disabled={busy}
                                  aria-label={`Cancel ${inv.invoiceNumber}`}
                                  title="Cancel unpaid bill"
                                  className="inline-flex min-h-9 min-w-9 sm:min-h-8 sm:min-w-8 items-center justify-center rounded-md border border-red-200 bg-white px-2 py-1 text-xs text-red-700 hover:bg-red-50 disabled:opacity-50"
                                >
                                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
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

      {tab === "new" && (
        <Card>
          <CardHeader>
            <CardTitle>Create {invoiceTerm}</CardTitle>
            <CardDescription>
              Fill in the details below. You will see the estimated total before saving.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {parties.length === 0 && (
              <InlineHint tone="warning">
                You need at least one {partyTerm.toLowerCase()} before creating a bill.{" "}
                <button
                  type="button"
                  onClick={() => setTab("parties")}
                  className="font-semibold underline underline-offset-2"
                >
                  Add a {partyTerm.toLowerCase()} now
                </button>
              </InlineHint>
            )}
            <form onSubmit={handleCreateInvoice} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="bill-party">
                  {partyTerm} <span className="text-red-600">*</span>
                </Label>
                <Select id="bill-party" value={partyId} onChange={(e) => setPartyId(e.target.value)} required>
                  <option value="">Select {partyTerm}</option>
                  {parties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} {p.city ? `(${p.city})` : ""}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="bill-type">Bill Type</Label>
                <Select
                  id="bill-type"
                  value={invoiceType}
                  onChange={(e) => {
                    const nextType = e.target.value as "TAX_INVOICE" | "BILL_OF_SUPPLY" | "PATTI";
                    setInvoiceType(nextType);
                    if (nextType === "BILL_OF_SUPPLY") {
                      setIsInterState(false);
                      setLines((prev) => prev.map((ln) => ({ ...ln, taxRate: "0" })));
                    }
                  }}
                >
                  {taxMode === "GST" && <option value="TAX_INVOICE">Tax Invoice (GST)</option>}
                  <option value="BILL_OF_SUPPLY">Bill of Supply (Non-GST)</option>
                  {enableMandiPatti && <option value="PATTI">Bilingual Mandi Patti</option>}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="bill-template">Print Layout</Label>
                <Select
                  id="bill-template"
                  value={template}
                  onChange={(e) => setTemplate(e.target.value as typeof template)}
                >
                  <option value="a4_gst_invoice">A4 Full Page (GST)</option>
                  {(enableThermal80mm || defaultTemplate === "thermal_80mm") && (
                    <option value="thermal_80mm">Thermal 80mm Slip</option>
                  )}
                  <option value="a5_bilingual_patti">A5 Patti (EN / MR / HI)</option>
                  <option value="lr_3copy_bilty">3-Copy Bilty Format</option>
                </Select>
              </div>

              {invoiceType !== "PATTI" ? (
                <div className="space-y-3 sm:col-span-2 lg:col-span-3">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-900">
                      Bill Items ({lines.length})
                    </span>
                    <Button type="button" size="sm" variant="outline" onClick={handleAddLine}>
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add Another Line
                    </Button>
                  </div>
                  <div className="space-y-3">
                    {lines.map((ln, idx) => (
                      <div
                        key={ln.id}
                        className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:grid-cols-2 lg:grid-cols-12"
                      >
                        <div className="space-y-1 lg:col-span-3">
                          <Label htmlFor={`bill-item-${idx}`}>{itemTerm} (optional)</Label>
                          <Select
                            id={`bill-item-${idx}`}
                            value={ln.itemId}
                            onChange={(e) => handleLineItemSelect(ln.id, e.target.value)}
                          >
                            <option value="">Custom description</option>
                            {items.map((it) => (
                              <option key={it.id} value={it.id}>
                                {it.sku} — {it.name}
                              </option>
                            ))}
                          </Select>
                        </div>
                        <div className="space-y-1 lg:col-span-3">
                          <Label htmlFor={`bill-desc-${idx}`}>
                            Description <span className="text-red-600">*</span>
                          </Label>
                          <Input
                            id={`bill-desc-${idx}`}
                            required
                            value={ln.description}
                            onChange={(e) => updateLine(ln.id, { description: e.target.value })}
                            placeholder="What are you billing for?"
                          />
                        </div>
                        <div className="space-y-1 lg:col-span-2">
                          <Label htmlFor={idx === 0 ? "bill-qty" : `bill-qty-${idx}`}>
                            Qty <span className="text-red-600">*</span>
                          </Label>
                          <Input
                            id={idx === 0 ? "bill-qty" : `bill-qty-${idx}`}
                            type="number"
                            step="0.0001"
                            min="0.0001"
                            required
                            value={ln.qty}
                            onChange={(e) => updateLine(ln.id, { qty: e.target.value })}
                          />
                        </div>
                        <div className="space-y-1 lg:col-span-2">
                          <Label htmlFor={`bill-rate-${idx}`}>
                            Rate (₹) <span className="text-red-600">*</span>
                          </Label>
                          <Input
                            id={`bill-rate-${idx}`}
                            type="number"
                            step="0.01"
                            min="0"
                            required
                            value={ln.rate}
                            onChange={(e) => updateLine(ln.id, { rate: e.target.value })}
                          />
                        </div>
                        <div className="flex items-end gap-1.5 lg:col-span-2">
                          <div className="flex-1 space-y-1">
                            <Label htmlFor={`bill-tax-${idx}`}>GST %</Label>
                            <Input
                              id={`bill-tax-${idx}`}
                              type="number"
                              step="0.01"
                              min="0"
                              max="50"
                              disabled={taxMode !== "GST" || invoiceType === "BILL_OF_SUPPLY"}
                              value={taxMode === "GST" && invoiceType !== "BILL_OF_SUPPLY" ? ln.taxRate : "0"}
                              onChange={(e) => updateLine(ln.id, { taxRate: e.target.value })}
                            />
                          </div>
                          {lines.length > 1 && (
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              aria-label={`Remove line ${idx + 1}`}
                              onClick={() => handleRemoveLine(ln.id)}
                            >
                              <Trash2 className="h-4 w-4 text-red-600" />
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="mandi-comm">Commodity (EN / मराठी / हिंदी)</Label>
                    <Input id="mandi-comm" value={commodity} onChange={(e) => setCommodity(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="mandi-bags">Bags / पोती</Label>
                    <Input id="mandi-bags" type="number" min="0" value={bagsCount} onChange={(e) => setBagsCount(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="mandi-gross">Gross Weight (kg)</Label>
                    <Input id="mandi-gross" type="number" step="0.01" min="0.01" required value={grossWt} onChange={(e) => setGrossWt(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="mandi-tare">Tare Weight (kg)</Label>
                    <Input id="mandi-tare" type="number" step="0.01" min="0" required value={tareWt} onChange={(e) => setTareWt(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="mandi-rate">Rate per Quintal (₹)</Label>
                    <Input id="mandi-rate" type="number" step="0.01" min="0.01" required value={rateQtl} onChange={(e) => setRateQtl(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="mandi-hamali">Hamali (₹)</Label>
                    <Input id="mandi-hamali" type="number" step="0.01" min="0" value={hamali} onChange={(e) => setHamali(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="mandi-tulai">Tulai (₹)</Label>
                    <Input id="mandi-tulai" type="number" step="0.01" min="0" value={tulai} onChange={(e) => setTulai(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="mandi-pct">Commission (%)</Label>
                    <Input id="mandi-pct" type="number" step="0.01" min="0" max="25" value={commPct} onChange={(e) => setCommPct(e.target.value)} />
                  </div>
                </>
              )}

              <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-4 sm:col-span-2 lg:col-span-3">
                <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide text-teal-800">
                      {preview.label}
                    </div>
                    <div className="text-xs text-teal-900">{preview.detail}</div>
                  </div>
                  <div className="text-2xl font-bold text-teal-950">{formatINR(preview.total)}</div>
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-5 sm:col-span-2 lg:col-span-3">
                {invoiceType === "TAX_INVOICE" && taxMode === "GST" && (
                  <label className="flex items-center gap-2 text-sm text-slate-800 cursor-pointer">
                    <input type="checkbox" checked={isInterState} onChange={(e) => setIsInterState(e.target.checked)} className="h-4 w-4 accent-teal-700" />
                    Buyer is in another state (charge IGST)
                  </label>
                )}
                {canFinalize ? (
                  <label className="flex items-center gap-2 text-sm text-slate-800 cursor-pointer">
                    <input type="checkbox" checked={finalizeNow} onChange={(e) => setFinalizeNow(e.target.checked)} className="h-4 w-4 accent-teal-700" />
                    Finalize right away (updates stock & adds verification QR)
                  </label>
                ) : (
                  <span className="text-xs text-slate-600">Saved as Draft for manager approval.</span>
                )}
              </div>
              <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-3">
                <Button type="submit" size="lg" disabled={busy || !partyId}>
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  {busy ? "Saving..." : finalizeNow ? `Create & Finalize ${invoiceTerm}` : "Save Draft"}
                </Button>
                <Button type="button" size="lg" variant="outline" onClick={() => setTab("invoices")}>
                  Cancel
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
              <CardDescription>Tax IDs are saved encrypted for privacy.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreateParty} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="party-name">Name <span className="text-red-600">*</span></Label>
                  <Input id="party-name" required placeholder="Business or person name" value={pName} onChange={(e) => setPName(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="party-phone">Phone (for WhatsApp reminders)</Label>
                  <Input id="party-phone" type="tel" inputMode="tel" value={pPhone} onChange={(e) => setPPhone(e.target.value)} placeholder="+919822000000" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="party-city">City</Label>
                  <Input id="party-city" value={pCity} onChange={(e) => setPCity(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="party-gstin">GSTIN (optional)</Label>
                  <Input id="party-gstin" placeholder="27AAECA1234F1Z5" value={pGstin} onChange={(e) => setPGstin(e.target.value.toUpperCase())} />
                </div>
                <Button type="submit" className="w-full" disabled={busy}>Add {partyTerm}</Button>
              </form>
            </CardContent>
          </Card>
          <Card className="lg:col-span-2">
            <CardContent className="p-0">
              {parties.length === 0 ? (
                <EmptyState
                  icon={UserPlus}
                  title={`No ${partyTerm.toLowerCase()}s added yet`}
                  description={`Use the form to add your first ${partyTerm.toLowerCase()}.`}
                />
              ) : (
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
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "items" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>Add {itemTerm}</CardTitle>
              <CardDescription>Saved items auto-fill rates when creating bills.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreateItem} className="space-y-3">
                <div className="space-y-1.5"><Label htmlFor="item-sku">Item Code / SKU <span className="text-red-600">*</span></Label><Input id="item-sku" required placeholder="e.g., MED-001" value={iSku} onChange={(e) => setISku(e.target.value)} /></div>
                <div className="space-y-1.5"><Label htmlFor="item-name">Name <span className="text-red-600">*</span></Label><Input id="item-name" required placeholder="Product or service name" value={iName} onChange={(e) => setIName(e.target.value)} /></div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1.5"><Label htmlFor="item-unit">Unit</Label><Input id="item-unit" value={iUnit} onChange={(e) => setIUnit(e.target.value)} /></div>
                  <div className="space-y-1.5"><Label htmlFor="item-hsn">HSN/SAC</Label><Input id="item-hsn" value={iHsn} onChange={(e) => setIHsn(e.target.value)} /></div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1.5"><Label htmlFor="item-price">Sale Price (₹)</Label><Input id="item-price" type="number" step="0.01" min="0" required value={iPrice} onChange={(e) => setIPrice(e.target.value)} /></div>
                  <div className="space-y-1.5"><Label htmlFor="item-tax">GST %</Label><Input id="item-tax" type="number" step="0.01" min="0" max="50" required value={iTax} onChange={(e) => setITax(e.target.value)} /></div>
                </div>
                <Button type="submit" className="w-full" disabled={busy}>Save {itemTerm}</Button>
              </form>
            </CardContent>
          </Card>
          <Card className="lg:col-span-2">
            <CardContent className="p-0">
              {items.length === 0 ? (
                <EmptyState
                  icon={PackagePlus}
                  title="Your catalog is empty"
                  description="Add products or services on the left to pick them quickly on bills."
                />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow><TableHead>Code</TableHead><TableHead>Name</TableHead><TableHead>HSN</TableHead><TableHead>Rate</TableHead><TableHead>Tax</TableHead></TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((it) => (
                      <TableRow key={it.id}>
                        <TableCell className="font-mono text-xs">{it.sku}</TableCell>
                        <TableCell className="font-medium">{it.name}</TableCell>
                        <TableCell className="font-mono text-xs">{it.hsnSac ?? "—"}</TableCell>
                        <TableCell>{formatINR(it.salePrice)}</TableCell>
                        <TableCell>{it.taxRate}%</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "payments" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>Record Payment</CardTitle>
              <CardDescription>Select an unpaid bill to update its balance.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleRecordPayment} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="pay-inv">{invoiceTerm} <span className="text-red-600">*</span></Label>
                  <Select
                    id="pay-inv"
                    value={payInvId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setPayInvId(nextId);
                      const found = openInvoices.find((i) => i.id === nextId);
                      if (found) setPayAmt(subMoney(found.grandTotal, found.paidAmount));
                    }}
                    required
                  >
                    <option value="">Select open {invoiceTerm.toLowerCase()}</option>
                    {openInvoices.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.invoiceNumber} — Bal {formatINR(subMoney(i.grandTotal, i.paidAmount))}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pay-amt">Amount Received (₹) <span className="text-red-600">*</span></Label>
                  <Input
                    id="pay-amt"
                    type="number"
                    step="0.01"
                    min="0.01"
                    max={(() => {
                      const f = openInvoices.find((i) => i.id === payInvId);
                      return f ? subMoney(f.grandTotal, f.paidAmount) : undefined;
                    })()}
                    required
                    value={payAmt}
                    onChange={(e) => setPayAmt(e.target.value)}
                  />
                  <p className="text-xs text-slate-500">Auto-fills full remaining balance; edit for partial payment.</p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pay-mode">Payment Method</Label>
                  <Select id="pay-mode" value={payMode} onChange={(e) => setPayMode(e.target.value as "UPI" | "CASH" | "NEFT")}>
                    <option value="UPI">UPI</option>
                    <option value="CASH">Cash</option>
                    <option value="NEFT">Bank Transfer (NEFT / RTGS)</option>
                  </Select>
                </div>
                <Button type="submit" className="w-full" disabled={busy || !payInvId}>Save Payment</Button>
              </form>
            </CardContent>
          </Card>
          <Card className="lg:col-span-2">
            <CardContent className="p-0">
              {payments.length === 0 ? (
                <EmptyState
                  icon={CreditCard}
                  title="No payments recorded yet"
                  description="When a customer pays a finalized bill, record it here to track balances."
                />
              ) : (
                <Table>
                  <TableHeader><TableRow><TableHead>Receipt</TableHead><TableHead>{partyTerm}</TableHead><TableHead>Method</TableHead><TableHead>Amount</TableHead><TableHead>Date</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {payments.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell className="font-mono text-xs">{p.paymentNumber}</TableCell>
                        <TableCell className="font-medium">{p.partyName}</TableCell>
                        <TableCell><Badge variant="secondary">{p.mode}</Badge></TableCell>
                        <TableCell className="font-semibold text-emerald-700">{formatINR(p.amount)}</TableCell>
                        <TableCell className="text-xs text-slate-600">{formatDateShort(p.paymentDate)}</TableCell>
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
        open={Boolean(cancelTarget)}
        title={cancelTarget ? `Cancel ${cancelTarget.invoiceNumber}?` : "Cancel bill?"}
        description={
          cancelTarget?.status === "FINALIZED"
            ? "This marks the bill as Cancelled, restores linked stock & LRs, posts a ledger reversal, and revokes its QR seal. This cannot be undone."
            : "This will mark the draft bill as Cancelled so it cannot be finalized or paid."
        }
        confirmLabel="Cancel Bill"
        destructive
        busy={busy}
        onCancel={() => {
          setCancelTarget(null);
          setCancelReason("");
        }}
        onConfirm={handleConfirmCancel}
      >
        <div className="space-y-1.5">
          <Label htmlFor="cancel-invoice-reason">Cancellation Reason (optional)</Label>
          <Input
            id="cancel-invoice-reason"
            maxLength={200}
            placeholder="e.g., Duplicate entry or customer changed order"
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
          />
        </div>
      </ConfirmDialog>
    </div>
  );
}
