"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, Droplets, Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/fields";
import { EmptyState, SearchInput } from "@/components/ui/ux";
import { downloadCsv } from "@/lib/csv";
import { addMoney, formatINR } from "@/lib/decimal";
import { createJarAccountAction, logJarMovementAction } from "../actions";

export type JarAccountRow = {
  id: string;
  customerName: string;
  phone: string | null;
  routeName: string;
  ratePerJar: string;
  depositHeld: string;
  jarsBalance: number;
  totalBilled: string;
};

export type JarTxnHistoryRow = {
  id: string;
  customerName: string;
  jarsDelivered: number;
  emptiesReturned: number;
  chargeAmount: string;
  balanceAfter: number;
  createdAt: string;
};

export function JarsWorkspace({
  accounts,
  recentTxns = [],
  defaultRatePerJar,
  defaultDepositPerJar,
}: {
  accounts: JarAccountRow[];
  recentTxns?: JarTxnHistoryRow[];
  defaultRatePerJar: number;
  defaultDepositPerJar: number;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [isPending, startTransition] = useTransition();

  const [customerName, setCustomerName] = useState("");
  const [phone, setPhone] = useState("");
  const [routeName, setRouteName] = useState("Morning Route A");
  const [ratePerJar, setRatePerJar] = useState(String(defaultRatePerJar));
  const [depositHeld, setDepositHeld] = useState(String(defaultDepositPerJar));

  const [activeAccountId, setActiveAccountId] = useState<string | null>(null);
  const [jarsDelivered, setJarsDelivered] = useState("1");
  const [emptiesReturned, setEmptiesReturned] = useState("1");

  const totalJarsOut = accounts.reduce((sum, a) => sum + a.jarsBalance, 0);
  const totalDeposit = accounts.reduce((sum, a) => addMoney(sum, a.depositHeld), "0.00");
  const totalBilled = accounts.reduce((sum, a) => addMoney(sum, a.totalBilled), "0.00");

  const q = search.trim().toLowerCase();
  const filtered = accounts.filter((a) => !q || `${a.customerName} ${a.routeName} ${a.phone ?? ""}`.toLowerCase().includes(q));

  const submitAccount = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      try {
        await createJarAccountAction({
          customerName,
          phone,
          routeName,
          ratePerJar: Number(ratePerJar) || 0,
          depositHeld: Number(depositHeld) || 0,
        });
        toast.success(`Added ${customerName} to ${routeName}.`);
        setCustomerName("");
        setPhone("");
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not create route account.");
      }
    });
  };

  const submitMovement = (accountId: string, customerLabel: string) => {
    startTransition(async () => {
      try {
        const res = await logJarMovementAction({
          accountId,
          jarsDelivered: Number(jarsDelivered) || 0,
          emptiesReturned: Number(emptiesReturned) || 0,
        });
        toast.success(`${customerLabel}: balance ${res.balanceAfter} jars, billed ${formatINR(res.chargeAmount)}.`);
        setActiveAccountId(null);
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not log jar movement.");
      }
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Water Jar & Deposit Route OS</h1>
        <p className="mt-1 text-sm text-slate-600">
          Track daily 20L jar deliveries, empty jar returns, live customer balances, and refundable deposits.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Empty Jars With Customers</CardDescription>
            <CardTitle className="text-2xl">{totalJarsOut}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Deposits Held</CardDescription>
            <CardTitle className="text-2xl">{formatINR(totalDeposit)}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Delivery Billing</CardDescription>
            <CardTitle className="text-2xl text-emerald-700">{formatINR(totalBilled)}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Plus className="h-4 w-4 text-[var(--obaf-primary)]" aria-hidden="true" /> Add Route Customer</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={submitAccount} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="space-y-1.5">
              <Label htmlFor="jar-name">Customer / Office</Label>
              <Input id="jar-name" required value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Apex Dental Clinic" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="jar-phone">Phone</Label>
              <Input id="jar-phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98XXXXXXXX" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="jar-route">Route Name</Label>
              <Input id="jar-route" required value={routeName} onChange={(e) => setRouteName(e.target.value)} placeholder="Morning Route A" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="jar-rate">Rate / Jar (₹)</Label>
              <Input id="jar-rate" type="number" step="0.01" min="0" required value={ratePerJar} onChange={(e) => setRatePerJar(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="jar-dep">Deposit Held (₹)</Label>
              <Input id="jar-dep" type="number" step="0.01" min="0" required value={depositHeld} onChange={(e) => setDepositHeld(e.target.value)} />
            </div>
            <div className="flex justify-end sm:col-span-2 lg:col-span-5">
              <Button type="submit" disabled={isPending}>{isPending ? "Saving..." : "Add Customer"}</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Route Ledger</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput value={search} onChange={setSearch} placeholder="Search customer or route..." label="Search jar accounts" className="sm:w-64" />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                downloadCsv(
                  "water-jar-routes.csv",
                  ["Customer", "Phone", "Route", "Rate", "Deposit Held", "Empty Balance", "Total Billed"],
                  filtered.map((a) => [a.customerName, a.phone ?? "", a.routeName, a.ratePerJar, a.depositHeld, a.jarsBalance, a.totalBilled]),
                )
              }
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {filtered.length === 0 ? (
            <EmptyState icon={Droplets} title="No route customers yet" description="Add your first customer above to start tracking jar deliveries and returns." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Customer</TableHead>
                  <TableHead>Route</TableHead>
                  <TableHead className="text-right">Rate</TableHead>
                  <TableHead className="text-right">Deposit</TableHead>
                  <TableHead className="text-right">Empty Balance</TableHead>
                  <TableHead className="text-right">Total Billed</TableHead>
                  <TableHead className="text-right">Daily Log</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell>
                      <div className="font-medium">{a.customerName}</div>
                      {a.phone && <div className="text-xs text-slate-500">{a.phone}</div>}
                    </TableCell>
                    <TableCell><Badge variant="secondary">{a.routeName}</Badge></TableCell>
                    <TableCell className="text-right font-mono">{formatINR(a.ratePerJar)}</TableCell>
                    <TableCell className="text-right font-mono">{formatINR(a.depositHeld)}</TableCell>
                    <TableCell className="text-right">
                      <Badge variant={a.jarsBalance > 0 ? "warning" : "success"}>{a.jarsBalance} jars</Badge>
                    </TableCell>
                    <TableCell className="text-right font-mono font-semibold">{formatINR(a.totalBilled)}</TableCell>
                    <TableCell className="text-right">
                      {activeAccountId === a.id ? (
                        <div className="flex flex-wrap items-end justify-end gap-1.5">
                          <div className="space-y-0.5 text-left">
                            <span className="block text-[10px] font-medium text-slate-600">Out</span>
                            <Input
                              type="number"
                              min="0"
                              aria-label="Full jars delivered"
                              className="h-9 w-16 text-xs sm:h-8"
                              value={jarsDelivered}
                              onChange={(e) => setJarsDelivered(e.target.value)}
                            />
                          </div>
                          <div className="space-y-0.5 text-left">
                            <span className="block text-[10px] font-medium text-slate-600">In</span>
                            <Input
                              type="number"
                              min="0"
                              aria-label="Empty jars returned"
                              className="h-9 w-16 text-xs sm:h-8"
                              value={emptiesReturned}
                              onChange={(e) => setEmptiesReturned(e.target.value)}
                            />
                          </div>
                          <Button size="sm" disabled={isPending} onClick={() => submitMovement(a.id, a.customerName)}>Save</Button>
                          <Button size="sm" variant="ghost" onClick={() => setActiveAccountId(null)}>Cancel</Button>
                        </div>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setActiveAccountId(a.id);
                            setJarsDelivered("1");
                            setEmptiesReturned("1");
                          }}
                        >
                          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Log Trip
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {recentTxns.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent Deliveries & Returns</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Time</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead className="text-right">Delivered</TableHead>
                  <TableHead className="text-right">Empties Back</TableHead>
                  <TableHead className="text-right">Billed</TableHead>
                  <TableHead className="text-right">Balance After</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recentTxns.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell className="text-xs text-slate-500">{t.createdAt}</TableCell>
                    <TableCell className="font-medium">{t.customerName}</TableCell>
                    <TableCell className="text-right font-mono">{t.jarsDelivered}</TableCell>
                    <TableCell className="text-right font-mono">{t.emptiesReturned}</TableCell>
                    <TableCell className="text-right font-mono">{formatINR(t.chargeAmount)}</TableCell>
                    <TableCell className="text-right font-mono font-semibold">{t.balanceAfter}</TableCell>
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
