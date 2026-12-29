"use client";

import React, { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Coins, Download, Plus, Scale } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/fields";
import { EmptyState, SearchInput, TabBar } from "@/components/ui/ux";
import { downloadCsv } from "@/lib/csv";
import { addMoney, formatINR } from "@/lib/decimal";
import { createGoldSchemeAction, payGoldSchemeInstallmentAction, recordKarigarTxnAction } from "../actions";
import { computeFineWeightG } from "../math";

export type KarigarTxnRow = {
  id: string;
  karigarName: string;
  metal: string;
  txnType: string;
  grossWeightG: string;
  purityPct: string;
  fineWeightG: string;
  makingCharge: string;
  notes: string | null;
  createdAt: string;
};

export type GoldSchemeRow = {
  id: string;
  passbookNo: string;
  customerName: string;
  customerPhone: string | null;
  monthlyAmount: string;
  tenureMonths: number;
  paidMonths: number;
  totalCollected: string;
  status: string;
};

export function JewelleryWorkspace({
  txns,
  schemes,
  defaultGoldPurityPct,
  serverBalances,
}: {
  txns: KarigarTxnRow[];
  schemes: GoldSchemeRow[];
  defaultGoldPurityPct: number;
  serverBalances?: Array<{ karigarName: string; metal: string; netFineG: string }>;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"karigar" | "schemes">("karigar");
  const [search, setSearch] = useState("");
  const [isPending, startTransition] = useTransition();

  // Karigar ledger form
  const [karigarName, setKarigarName] = useState("");
  const [metal, setMetal] = useState<"GOLD_24K" | "GOLD_22K" | "SILVER">("GOLD_22K");
  const [txnType, setTxnType] = useState<"ISSUE" | "RECEIPT" | "MELTING_LOSS">("ISSUE");
  const [grossWeightG, setGrossWeightG] = useState("10");
  const [purityPct, setPurityPct] = useState(String(defaultGoldPurityPct));
  const [makingCharge, setMakingCharge] = useState("0");
  const [notes, setNotes] = useState("");

  // Gold scheme form
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [monthlyAmount, setMonthlyAmount] = useState("5000");
  const [tenureMonths, setTenureMonths] = useState("11");

  const finePreview = useMemo(() => {
    try {
      return computeFineWeightG(Math.max(0, Number(grossWeightG) || 0), Math.max(0, Math.min(100, Number(purityPct) || 0)));
    } catch {
      return "0.0000";
    }
  }, [grossWeightG, purityPct]);

  // Prefer SQL-aggregated balances across ALL tenant rows so limit(100) never corrupts Karigar fine weight totals
  const balances = useMemo(() => {
    if (serverBalances) {
      return serverBalances
        .map((entry) => [`${entry.karigarName} (${entry.metal})`, Number(entry.netFineG)] as const)
        .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
    }
    const map = new Map<string, { label: string; bal: number }>();
    for (const t of txns) {
      const displayName = t.karigarName.trim();
      const key = `${displayName.toLowerCase()}|${t.metal}`;
      const delta = t.txnType === "ISSUE" ? Number(t.fineWeightG) : -Number(t.fineWeightG);
      const prev = map.get(key) ?? { label: `${displayName} (${t.metal})`, bal: 0 };
      map.set(key, { label: prev.label, bal: prev.bal + delta });
    }
    return Array.from(map.values())
      .map((entry) => [entry.label, entry.bal] as const)
      .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  }, [serverBalances, txns]);

  const totalSchemeCollected = schemes.reduce((sum, s) => addMoney(sum, s.totalCollected), "0.00");
  const q = search.trim().toLowerCase();
  const filteredTxns = txns.filter((t) => !q || `${t.karigarName} ${t.metal} ${t.txnType} ${t.notes ?? ""}`.toLowerCase().includes(q));
  const filteredSchemes = schemes.filter((s) => !q || `${s.passbookNo} ${s.customerName} ${s.customerPhone ?? ""}`.toLowerCase().includes(q));

  const submitTxn = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      try {
        const res = await recordKarigarTxnAction({
          karigarName,
          metal,
          txnType,
          grossWeightG: Number(grossWeightG),
          purityPct: Number(purityPct),
          makingCharge: Number(makingCharge) || 0,
          notes,
        });
        toast.success(`Logged ${txnType} (${Number(res.fineWeightG).toFixed(3)}g fine).`);
        setNotes("");
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not record karigar entry.");
      }
    });
  };

  const submitScheme = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      try {
        const res = await createGoldSchemeAction({
          customerName,
          customerPhone,
          monthlyAmount: Number(monthlyAmount),
          tenureMonths: Number(tenureMonths),
        });
        toast.success(`Gold scheme passbook ${res.passbookNo} created.`);
        setCustomerName("");
        setCustomerPhone("");
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not create gold scheme.");
      }
    });
  };

  const payInstallment = (id: string, passbookNo: string) => {
    startTransition(async () => {
      try {
        const res = await payGoldSchemeInstallmentAction(id);
        toast.success(`${passbookNo}: ${res.paidMonths} month(s) paid (${res.status}).`);
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not record installment.");
      }
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Jewellery Karigar & Gold Scheme OS</h1>
        <p className="mt-1 text-sm text-slate-600">
          Track exact fine-weight gold and silver balances with artisans and manage monthly customer gold savings passbooks.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Karigar Ledger Entries</CardDescription>
            <CardTitle className="text-2xl">{txns.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Active Gold Schemes</CardDescription>
            <CardTitle className="text-2xl">{schemes.filter((s) => s.status === "ACTIVE").length}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Scheme Deposits</CardDescription>
            <CardTitle className="text-2xl text-emerald-700">{formatINR(totalSchemeCollected)}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <TabBar
          ariaLabel="Jewellery sections"
          active={tab}
          onChange={setTab}
          tabs={[
            { key: "karigar", label: "Karigar Fine-Weight Ledger", icon: Scale, badge: txns.length },
            { key: "schemes", label: "Monthly Gold Schemes", icon: Coins, badge: schemes.length },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput value={search} onChange={setSearch} placeholder={tab === "karigar" ? "Search karigar or metal..." : "Search passbook or customer..."} label="Search jewellery records" className="sm:w-64" />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              if (tab === "karigar") {
                downloadCsv(
                  "karigar-weight-ledger.csv",
                  ["Date", "Karigar", "Metal", "Type", "Gross g", "Purity %", "Fine g", "Making INR", "Notes"],
                  filteredTxns.map((t) => [t.createdAt, t.karigarName, t.metal, t.txnType, t.grossWeightG, t.purityPct, t.fineWeightG, t.makingCharge, t.notes ?? ""]),
                );
              } else {
                downloadCsv(
                  "gold-schemes.csv",
                  ["Passbook", "Customer", "Phone", "Monthly", "Paid Months", "Tenure", "Collected", "Status"],
                  filteredSchemes.map((s) => [s.passbookNo, s.customerName, s.customerPhone ?? "", s.monthlyAmount, s.paidMonths, s.tenureMonths, s.totalCollected, s.status]),
                );
              }
            }}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
          </Button>
        </div>
      </div>

      {tab === "karigar" ? (
        <div className="space-y-6">
          {balances.length > 0 && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Live Fine-Weight Balance With Karigars</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                {balances.map(([k, bal]) => (
                  <Badge key={k} variant={bal > 0 ? "warning" : "success"} className="px-3 py-1 text-xs">
                    {k}: <span className="font-mono font-semibold">{bal.toFixed(3)} g</span>
                  </Badge>
                ))}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Plus className="h-4 w-4 text-[var(--obaf-primary)]" aria-hidden="true" /> Record Karigar Issue / Receipt</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={submitTxn} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1.5">
                  <Label htmlFor="jwl-karigar">Karigar Name</Label>
                  <Input id="jwl-karigar" required value={karigarName} onChange={(e) => setKarigarName(e.target.value)} placeholder="Ramesh Soni" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="jwl-metal">Metal</Label>
                  <Select
                    id="jwl-metal"
                    value={metal}
                    onChange={(e) => {
                      const next = e.target.value as "GOLD_24K" | "GOLD_22K" | "SILVER";
                      setMetal(next);
                      setPurityPct(next === "GOLD_24K" ? "99.9" : next === "GOLD_22K" ? "91.6" : "92.5");
                    }}
                  >
                    <option value="GOLD_22K">Gold 22K (916)</option>
                    <option value="GOLD_24K">Gold 24K (Fine)</option>
                    <option value="SILVER">Silver</option>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="jwl-type">Entry Type</Label>
                  <Select id="jwl-type" value={txnType} onChange={(e) => setTxnType(e.target.value as "ISSUE" | "RECEIPT" | "MELTING_LOSS")}>
                    <option value="ISSUE">Issue Metal to Karigar</option>
                    <option value="RECEIPT">Receive Finished Ornament</option>
                    <option value="MELTING_LOSS">Melting / Ghat Loss</option>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="jwl-gross">Gross Weight (g)</Label>
                  <Input id="jwl-gross" type="number" step="0.001" min="0.001" required value={grossWeightG} onChange={(e) => setGrossWeightG(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="jwl-purity">Purity (%)</Label>
                  <Input id="jwl-purity" type="number" step="0.001" min="1" max="100" required value={purityPct} onChange={(e) => setPurityPct(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="jwl-making">Making Charge (₹)</Label>
                  <Input id="jwl-making" type="number" step="0.01" min="0" value={makingCharge} onChange={(e) => setMakingCharge(e.target.value)} />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="jwl-notes">Job / Ornament Note</Label>
                  <Input id="jwl-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Mangalsutra chain batch #4" />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 sm:col-span-2 lg:col-span-4">
                  <div className="text-sm">
                    <span className="text-slate-500">Calculated Fine Weight: </span>
                    <span className="font-mono font-bold text-slate-900">{Number(finePreview).toFixed(4)} g</span>
                  </div>
                  <Button type="submit" disabled={isPending}>{isPending ? "Saving..." : "Record Entry"}</Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Weight Ledger History</CardTitle></CardHeader>
            <CardContent className="p-0">
              {filteredTxns.length === 0 ? (
                <EmptyState icon={Scale} title="No karigar entries yet" description="Record your first metal issue or receipt above." />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Karigar</TableHead>
                      <TableHead>Metal / Type</TableHead>
                      <TableHead className="text-right">Gross (g)</TableHead>
                      <TableHead className="text-right">Purity</TableHead>
                      <TableHead className="text-right">Fine (g)</TableHead>
                      <TableHead className="text-right">Making (₹)</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredTxns.map((t) => (
                      <TableRow key={t.id}>
                        <TableCell className="text-xs text-slate-500">{t.createdAt}</TableCell>
                        <TableCell>
                          <div className="font-medium">{t.karigarName}</div>
                          {t.notes && <div className="text-xs text-slate-500">{t.notes}</div>}
                        </TableCell>
                        <TableCell>
                          <div className="text-xs">{t.metal}</div>
                          <Badge variant={t.txnType === "ISSUE" ? "warning" : t.txnType === "RECEIPT" ? "success" : "secondary"}>
                            {t.txnType}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right font-mono">{Number(t.grossWeightG).toFixed(3)}</TableCell>
                        <TableCell className="text-right font-mono">{Number(t.purityPct).toFixed(2)}%</TableCell>
                        <TableCell className="text-right font-mono font-semibold">{Number(t.fineWeightG).toFixed(4)}</TableCell>
                        <TableCell className="text-right font-mono">{formatINR(t.makingCharge)}</TableCell>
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
              <CardTitle className="flex items-center gap-2"><Plus className="h-4 w-4 text-[var(--obaf-primary)]" aria-hidden="true" /> Open Gold Savings Passbook</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={submitScheme} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1.5">
                  <Label htmlFor="sch-name">Customer Name</Label>
                  <Input id="sch-name" required value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Customer full name" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sch-phone">Phone</Label>
                  <Input id="sch-phone" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="98XXXXXXXX" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sch-amt">Monthly Amount (₹)</Label>
                  <Input id="sch-amt" type="number" step="0.01" min="100" required value={monthlyAmount} onChange={(e) => setMonthlyAmount(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sch-ten">Tenure (Months)</Label>
                  <Input id="sch-ten" type="number" min="3" max="60" required value={tenureMonths} onChange={(e) => setTenureMonths(e.target.value)} />
                </div>
                <div className="flex justify-end sm:col-span-2 lg:col-span-4">
                  <Button type="submit" disabled={isPending}>{isPending ? "Saving..." : "Create Passbook"}</Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Gold Scheme Passbooks</CardTitle></CardHeader>
            <CardContent className="p-0">
              {filteredSchemes.length === 0 ? (
                <EmptyState icon={Coins} title="No gold schemes yet" description="Create a monthly gold savings passbook above." />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Passbook</TableHead>
                      <TableHead>Customer</TableHead>
                      <TableHead className="text-right">Monthly</TableHead>
                      <TableHead>Progress</TableHead>
                      <TableHead className="text-right">Collected</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredSchemes.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell className="font-mono text-xs font-semibold">{s.passbookNo}</TableCell>
                        <TableCell>
                          <div className="font-medium">{s.customerName}</div>
                          {s.customerPhone && <div className="text-xs text-slate-500">{s.customerPhone}</div>}
                        </TableCell>
                        <TableCell className="text-right font-mono">{formatINR(s.monthlyAmount)}</TableCell>
                        <TableCell className="text-sm">{s.paidMonths} / {s.tenureMonths} mo</TableCell>
                        <TableCell className="text-right font-mono font-semibold">{formatINR(s.totalCollected)}</TableCell>
                        <TableCell>
                          <Badge variant={s.status === "MATURED" ? "success" : "info"}>{s.status}</Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          {s.status === "ACTIVE" ? (
                            <Button size="sm" variant="outline" disabled={isPending} onClick={() => payInstallment(s.id, s.passbookNo)}>
                              Record Month {s.paidMonths + 1}
                            </Button>
                          ) : (
                            <span className="text-xs text-slate-600">Ready to Redeem</span>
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
      )}
    </div>
  );
}
