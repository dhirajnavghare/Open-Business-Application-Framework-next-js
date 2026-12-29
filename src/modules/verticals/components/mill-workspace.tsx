"use client";

import React, { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, Factory, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/fields";
import { EmptyState, SearchInput } from "@/components/ui/ux";
import { downloadCsv } from "@/lib/csv";
import { createMillRunAction } from "../actions";
import { computeMillYield } from "../math";
import { DeviceKeyCard } from "./device-key-card";

export type MillRunRow = {
  id: string;
  runNumber: string;
  commodity: string;
  weighbridgeTicket: string | null;
  source: string;
  inputWeightKg: string;
  outputWeightKg: string;
  byproductWeightKg: string;
  lossWeightKg: string;
  yieldPct: string;
  notes: string | null;
  createdAt: string;
};

export function MillWorkspace({
  runs,
  minTargetYieldPct,
  tokenPrefix = null,
  canManageKey = false,
}: {
  runs: MillRunRow[];
  minTargetYieldPct: number;
  tokenPrefix?: string | null;
  canManageKey?: boolean;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [isPending, startTransition] = useTransition();

  const [commodity, setCommodity] = useState("Tur Dal");
  const [weighbridgeTicket, setWeighbridgeTicket] = useState("");
  const [inputWeightKg, setInputWeightKg] = useState("1000");
  const [outputWeightKg, setOutputWeightKg] = useState("720");
  const [byproductWeightKg, setByproductWeightKg] = useState("220");
  const [notes, setNotes] = useState("");

  const preview = useMemo(() => {
    try {
      return computeMillYield({
        inputWeightKg: Math.max(0, Number(inputWeightKg) || 0),
        outputWeightKg: Math.max(0, Number(outputWeightKg) || 0),
        byproductWeightKg: Math.max(0, Number(byproductWeightKg) || 0),
      });
    } catch {
      return { inputWeightKg: "0.0000", outputWeightKg: "0.0000", byproductWeightKg: "0.0000", lossWeightKg: "0.0000", yieldPct: "0.00" };
    }
  }, [inputWeightKg, outputWeightKg, byproductWeightKg]);

  const totalInput = runs.reduce((sum, r) => sum + Number(r.inputWeightKg), 0);
  const totalOutput = runs.reduce((sum, r) => sum + Number(r.outputWeightKg), 0);
  const avgYield = totalInput > 0 ? ((totalOutput / totalInput) * 100).toFixed(2) : "0.00";
  const belowTarget = runs.filter((r) => Number(r.yieldPct) < minTargetYieldPct).length;

  const q = search.trim().toLowerCase();
  const filtered = runs.filter((r) => !q || `${r.runNumber} ${r.commodity} ${r.weighbridgeTicket ?? ""} ${r.source}`.toLowerCase().includes(q));

  const submitRun = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      try {
        const res = await createMillRunAction({
          commodity,
          weighbridgeTicket,
          inputWeightKg: Number(inputWeightKg),
          outputWeightKg: Number(outputWeightKg) || 0,
          byproductWeightKg: Number(byproductWeightKg) || 0,
          notes,
        });
        toast.success(`Run ${res.runNumber} saved. Yield ${res.yieldPct}%.`);
        setWeighbridgeTicket("");
        setNotes("");
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not record mill run.");
      }
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Agro Mill Yield & Weighbridge</h1>
        <p className="mt-1 text-sm text-slate-600">
          Track input grain or cotton weight against finished output, byproducts, and moisture/invisible loss percentage.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Input Processed</CardDescription>
            <CardTitle className="text-2xl">{totalInput.toFixed(0)} kg</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Average Yield</CardDescription>
            <CardTitle className={`text-2xl ${Number(avgYield) < minTargetYieldPct && runs.length ? "text-amber-800" : "text-emerald-700"}`}>
              {avgYield}%
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Runs Below Target ({minTargetYieldPct}%)</CardDescription>
            <CardTitle className="text-2xl">{belowTarget}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <DeviceKeyCard
        moduleKey="agro_mill"
        endpointPath="POST /api/integrations/weighbridge"
        samplePayload={`{"commodity":"Tur Dal","weighbridgeTicket":"WB-401","inputWeightKg":1200,"outputWeightKg":860,"byproductWeightKg":260}`}
        tokenPrefix={tokenPrefix}
        canManage={canManageKey}
      />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Plus className="h-4 w-4 text-[var(--obaf-primary)]" aria-hidden="true" /> Record Processing Run</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={submitRun} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="mil-comm">Commodity</Label>
              <Input id="mil-comm" required value={commodity} onChange={(e) => setCommodity(e.target.value)} placeholder="Tur Dal / Raw Cotton" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mil-ticket">Weighbridge Ticket (optional)</Label>
              <Input id="mil-ticket" value={weighbridgeTicket} onChange={(e) => setWeighbridgeTicket(e.target.value)} placeholder="WB-2026-09" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mil-in">Input Weight (kg)</Label>
              <Input id="mil-in" type="number" step="0.01" min="0.1" required value={inputWeightKg} onChange={(e) => setInputWeightKg(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mil-out">Finished Output (kg)</Label>
              <Input id="mil-out" type="number" step="0.01" min="0" required value={outputWeightKg} onChange={(e) => setOutputWeightKg(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mil-by">Byproduct / Chuni / Seed (kg)</Label>
              <Input id="mil-by" type="number" step="0.01" min="0" value={byproductWeightKg} onChange={(e) => setByproductWeightKg(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mil-notes">Notes (optional)</Label>
              <Input id="mil-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Moisture 11%" />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3.5 sm:col-span-2 lg:col-span-3">
              <div className="flex flex-wrap gap-6 text-sm">
                <div>
                  <span className="text-slate-500">Live Yield: </span>
                  <span className={`font-bold ${Number(preview.yieldPct) < minTargetYieldPct ? "text-amber-800" : "text-emerald-700"}`}>
                    {preview.yieldPct}%
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Process / Invisible Loss: </span>
                  <span className="font-semibold text-slate-900">{Number(preview.lossWeightKg).toFixed(2)} kg</span>
                </div>
              </div>
              <Button type="submit" disabled={isPending}>{isPending ? "Saving..." : "Save Mill Run"}</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Yield Run Register</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput value={search} onChange={setSearch} placeholder="Search run, commodity, ticket..." label="Search mill runs" className="sm:w-64" />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                downloadCsv(
                  "agro-mill-yield.csv",
                  ["Run", "Date", "Commodity", "Ticket", "Source", "Input kg", "Output kg", "Byproduct kg", "Loss kg", "Yield %"],
                  filtered.map((r) => [r.runNumber, r.createdAt, r.commodity, r.weighbridgeTicket ?? "", r.source, r.inputWeightKg, r.outputWeightKg, r.byproductWeightKg, r.lossWeightKg, r.yieldPct]),
                )
              }
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {filtered.length === 0 ? (
            <EmptyState icon={Factory} title="No mill runs yet" description="Log your first milling batch above or push readings from the weighbridge API." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Run</TableHead>
                  <TableHead>Commodity / Ticket</TableHead>
                  <TableHead>Source</TableHead>
                  <TableHead className="text-right">Input (kg)</TableHead>
                  <TableHead className="text-right">Output (kg)</TableHead>
                  <TableHead className="text-right">Byproduct</TableHead>
                  <TableHead className="text-right">Loss (kg)</TableHead>
                  <TableHead className="text-right">Yield %</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>
                      <div className="font-mono text-xs font-semibold">{r.runNumber}</div>
                      <div className="text-xs text-slate-500">{r.createdAt}</div>
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">{r.commodity}</div>
                      {r.weighbridgeTicket && <div className="font-mono text-xs text-slate-500">{r.weighbridgeTicket}</div>}
                    </TableCell>
                    <TableCell>
                      <Badge variant={r.source === "WEIGHBRIDGE" ? "pqc" : "secondary"}>{r.source}</Badge>
                    </TableCell>
                    <TableCell className="text-right font-mono">{Number(r.inputWeightKg).toFixed(2)}</TableCell>
                    <TableCell className="text-right font-mono">{Number(r.outputWeightKg).toFixed(2)}</TableCell>
                    <TableCell className="text-right font-mono text-slate-600">{Number(r.byproductWeightKg).toFixed(2)}</TableCell>
                    <TableCell className="text-right font-mono text-slate-600">{Number(r.lossWeightKg).toFixed(2)}</TableCell>
                    <TableCell className="text-right">
                      <Badge variant={Number(r.yieldPct) < minTargetYieldPct ? "warning" : "success"}>{r.yieldPct}%</Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
