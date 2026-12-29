"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, Plus, Sun } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/fields";
import { EmptyState, SearchInput } from "@/components/ui/ux";
import { downloadCsv } from "@/lib/csv";
import { todayIsoIst } from "@/lib/date-utils";
import { addMoney, formatINR } from "@/lib/decimal";
import { advanceSolarStageAction, createSolarProjectAction } from "../actions";

export type SolarProjectRow = {
  id: string;
  projectCode: string;
  ownerName: string;
  ownerPhone: string | null;
  city: string;
  capacityKw: string;
  discomConsumerNo: string;
  netMeterRef: string | null;
  projectValue: string;
  subsidyAmount: string;
  stage: string;
  nextCleaningDue: string | null;
};

const SOLAR_STAGES = [
  "LEAD",
  "SURVEY",
  "QUOTATION",
  "NET_METER_APPLIED",
  "INSTALLED",
  "COMMISSIONED",
  "AMC_ACTIVE",
] as const;

export function SolarWorkspace({
  projects,
  amcCleaningCycleDays,
}: {
  projects: SolarProjectRow[];
  amcCleaningCycleDays: number;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [isPending, startTransition] = useTransition();

  const [ownerName, setOwnerName] = useState("");
  const [ownerPhone, setOwnerPhone] = useState("");
  const [city, setCity] = useState("Nagpur");
  const [capacityKw, setCapacityKw] = useState("5");
  const [discomConsumerNo, setDiscomConsumerNo] = useState("");
  const [projectValue, setProjectValue] = useState("285000");
  const [subsidyAmount, setSubsidyAmount] = useState("78000");

  const [editingRefId, setEditingRefId] = useState<string | null>(null);
  const [netMeterRef, setNetMeterRef] = useState("");
  const [nextCleaningDue, setNextCleaningDue] = useState("");

  const totalKw = projects.reduce((sum, p) => sum + Number(p.capacityKw), 0);
  const totalValue = projects.reduce((sum, p) => addMoney(sum, p.projectValue), "0.00");
  const totalSubsidy = projects.reduce((sum, p) => addMoney(sum, p.subsidyAmount), "0.00");

  const q = search.trim().toLowerCase();
  const filtered = projects.filter((p) => !q || `${p.projectCode} ${p.ownerName} ${p.city} ${p.discomConsumerNo} ${p.stage}`.toLowerCase().includes(q));

  const submitProject = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      try {
        const res = await createSolarProjectAction({
          ownerName,
          ownerPhone,
          city,
          capacityKw: Number(capacityKw),
          discomConsumerNo,
          projectValue: Number(projectValue) || 0,
          subsidyAmount: Number(subsidyAmount) || 0,
        });
        toast.success(`Project ${res.projectCode} added to pipeline.`);
        setOwnerName("");
        setOwnerPhone("");
        setDiscomConsumerNo("");
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not create solar project.");
      }
    });
  };

  const changeStage = (p: SolarProjectRow, nextStage: (typeof SOLAR_STAGES)[number]) => {
    startTransition(async () => {
      const due =
        nextStage === "AMC_ACTIVE" && !p.nextCleaningDue
          ? todayIsoIst(new Date(Date.now() + amcCleaningCycleDays * 86_400_000))
          : undefined;
      try {
        await advanceSolarStageAction({ id: p.id, stage: nextStage, nextCleaningDue: due });
        toast.success(`${p.projectCode} moved to ${nextStage.replaceAll("_", " ")}.`);
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not update project stage.");
      }
    });
  };

  const saveMeta = (p: SolarProjectRow) => {
    startTransition(async () => {
      try {
        await advanceSolarStageAction({
          id: p.id,
          stage: p.stage as (typeof SOLAR_STAGES)[number],
          netMeterRef,
          nextCleaningDue,
        });
        toast.success(`Updated net-meter details for ${p.projectCode}.`);
        setEditingRefId(null);
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not update net-meter reference.");
      }
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Solar EPC & MSEDCL Net-Metering</h1>
        <p className="mt-1 text-sm text-slate-600">
          Track rooftop solar projects from survey through DISCOM net-metering, subsidy, and AMC panel cleaning dates.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Pipeline Capacity</CardDescription>
            <CardTitle className="text-2xl">{totalKw.toFixed(2)} kW</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Pipeline Value</CardDescription>
            <CardTitle className="text-2xl">{formatINR(totalValue)}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Tracked Subsidy Total</CardDescription>
            <CardTitle className="text-2xl text-emerald-700">{formatINR(totalSubsidy)}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Plus className="h-4 w-4 text-[var(--obaf-primary)]" aria-hidden="true" /> New Solar Project</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={submitProject} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="sol-owner">Home / Business Owner</Label>
              <Input id="sol-owner" required value={ownerName} onChange={(e) => setOwnerName(e.target.value)} placeholder="Owner full name" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sol-phone">Phone</Label>
              <Input id="sol-phone" value={ownerPhone} onChange={(e) => setOwnerPhone(e.target.value)} placeholder="98XXXXXXXX" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sol-city">City</Label>
              <Input id="sol-city" required value={city} onChange={(e) => setCity(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sol-kw">Capacity (kW)</Label>
              <Input id="sol-kw" type="number" step="0.01" min="0.01" required value={capacityKw} onChange={(e) => setCapacityKw(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sol-discom">DISCOM Consumer No.</Label>
              <Input id="sol-discom" required value={discomConsumerNo} onChange={(e) => setDiscomConsumerNo(e.target.value)} placeholder="410012345678" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sol-val">Project Value (₹)</Label>
              <Input id="sol-val" type="number" step="0.01" min="0" required value={projectValue} onChange={(e) => setProjectValue(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sol-sub">Expected Subsidy (₹)</Label>
              <Input id="sol-sub" type="number" step="0.01" min="0" value={subsidyAmount} onChange={(e) => setSubsidyAmount(e.target.value)} />
            </div>
            <div className="flex flex-col justify-end">
              <Button type="submit" disabled={isPending}>{isPending ? "Saving..." : "Add Project"}</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Installation & Net-Metering Pipeline</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput value={search} onChange={setSearch} placeholder="Search project, owner, consumer no..." label="Search solar projects" className="sm:w-64" />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                downloadCsv(
                  "solar-pipeline.csv",
                  ["Project", "Owner", "City", "Consumer No", "Net Meter Ref", "kW", "Value", "Subsidy", "Stage", "Next Cleaning"],
                  filtered.map((p) => [p.projectCode, p.ownerName, p.city, p.discomConsumerNo, p.netMeterRef ?? "", p.capacityKw, p.projectValue, p.subsidyAmount, p.stage, p.nextCleaningDue ?? ""]),
                )
              }
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {filtered.length === 0 ? (
            <EmptyState icon={Sun} title="No solar projects yet" description="Add your first rooftop solar lead above to track MSEDCL approvals and AMC cleaning." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Project</TableHead>
                  <TableHead>Owner & City</TableHead>
                  <TableHead>Consumer / Meter</TableHead>
                  <TableHead className="text-right">kW</TableHead>
                  <TableHead className="text-right">Value / Subsidy</TableHead>
                  <TableHead>Stage</TableHead>
                  <TableHead className="text-right">Details</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="font-mono text-xs font-semibold">{p.projectCode}</TableCell>
                    <TableCell>
                      <div className="font-medium">{p.ownerName}</div>
                      <div className="text-xs text-slate-500">{p.city}{p.ownerPhone ? ` • ${p.ownerPhone}` : ""}</div>
                    </TableCell>
                    <TableCell className="text-xs">
                      <div className="font-mono">{p.discomConsumerNo}</div>
                      {p.netMeterRef && <div className="text-teal-700">Ref: {p.netMeterRef}</div>}
                      {p.nextCleaningDue && <div className="text-slate-500">Clean: {p.nextCleaningDue}</div>}
                    </TableCell>
                    <TableCell className="text-right font-mono">{Number(p.capacityKw).toFixed(2)}</TableCell>
                    <TableCell className="text-right font-mono text-xs">
                      <div className="font-semibold text-slate-900">{formatINR(p.projectValue)}</div>
                      <div className="text-emerald-700">Sub: {formatINR(p.subsidyAmount)}</div>
                    </TableCell>
                    <TableCell>
                      <Select
                        aria-label={`Stage for ${p.projectCode}`}
                        className="h-8 w-44 text-xs"
                        value={p.stage}
                        disabled={isPending}
                        onChange={(e) => changeStage(p, e.target.value as (typeof SOLAR_STAGES)[number])}
                      >
                        {SOLAR_STAGES.map((st) => (
                          <option key={st} value={st}>{st.replaceAll("_", " ")}</option>
                        ))}
                      </Select>
                    </TableCell>
                    <TableCell className="text-right">
                      {editingRefId === p.id ? (
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <Input
                            value={netMeterRef}
                            onChange={(e) => setNetMeterRef(e.target.value)}
                            placeholder="NM Ref"
                            aria-label="Net meter reference"
                            className="h-8 w-24 text-xs"
                          />
                          <Input
                            type="date"
                            value={nextCleaningDue}
                            onChange={(e) => setNextCleaningDue(e.target.value)}
                            aria-label="Next cleaning due date"
                            className="h-8 w-36 text-xs"
                          />
                          <Button size="sm" disabled={isPending} onClick={() => saveMeta(p)}>Save</Button>
                          <Button size="sm" variant="ghost" onClick={() => setEditingRefId(null)}>Cancel</Button>
                        </div>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          aria-label={`Edit net meter reference for ${p.projectCode}`}
                          onClick={() => {
                            setEditingRefId(p.id);
                            setNetMeterRef(p.netMeterRef ?? "");
                            setNextCleaningDue(p.nextCleaningDue ?? "");
                          }}
                        >
                          Edit Ref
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
    </div>
  );
}
