"use client";

import React, { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BedDouble, Download, FlaskConical, MessageCircle, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/fields";
import { ConfirmDialog, EmptyState, SearchInput, TabBar } from "@/components/ui/ux";
import { downloadCsv } from "@/lib/csv";
import { addMoney, formatINR, percentOfMoney } from "@/lib/decimal";
import { createIpdAdmissionAction, createLabReferralAction, markLabReferralSharedAction, updateIpdStatusAction } from "../actions";
import { DeviceKeyCard } from "./device-key-card";

export type IpdAdmissionRow = {
  id: string;
  admissionNumber: string;
  patientName: string;
  patientPhone: string | null;
  wardBed: string;
  doctorName: string;
  diagnosisOrOt: string | null;
  tpaInsurer: string | null;
  tpaStatus: string;
  estimatedAmount: string;
  approvedAmount: string;
  status: string;
  admittedAt: string;
};

export type LabReferralRow = {
  id: string;
  sampleCode: string;
  patientName: string;
  patientPhone: string | null;
  testPanel: string;
  referringDoctor: string;
  billAmount: string;
  referralPct: string;
  referralAmount: string;
  reportFileName: string | null;
  reportIngestSource: string;
  status: string;
  createdAt: string;
};

const TPA_OPTIONS = ["NONE", "PENDING", "APPROVED", "QUERY", "SETTLED"] as const;

export function IpdWorkspace({
  admissions,
  referrals,
  defaultReferralPct,
  tokenPrefix = null,
  canManageKey = false,
}: {
  admissions: IpdAdmissionRow[];
  referrals: LabReferralRow[];
  defaultReferralPct: number;
  tokenPrefix?: string | null;
  canManageKey?: boolean;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"ipd" | "lab">("ipd");
  const [search, setSearch] = useState("");
  const [isPending, startTransition] = useTransition();
  const [dischargeTarget, setDischargeTarget] = useState<IpdAdmissionRow | null>(null);
  const [editingTpaId, setEditingTpaId] = useState<string | null>(null);
  const [tpaApprovedInput, setTpaApprovedInput] = useState("0");

  // IPD admission form
  const [patientName, setPatientName] = useState("");
  const [patientPhone, setPatientPhone] = useState("");
  const [wardBed, setWardBed] = useState("");
  const [doctorName, setDoctorName] = useState("");
  const [diagnosisOrOt, setDiagnosisOrOt] = useState("");
  const [tpaInsurer, setTpaInsurer] = useState("");
  const [estimatedAmount, setEstimatedAmount] = useState("25000");

  // Lab referral form
  const [sampleCode, setSampleCode] = useState("");
  const [labPatient, setLabPatient] = useState("");
  const [labPhone, setLabPhone] = useState("");
  const [testPanel, setTestPanel] = useState("");
  const [referringDoctor, setReferringDoctor] = useState("");
  const [billAmount, setBillAmount] = useState("1500");
  const [referralPct, setReferralPct] = useState(String(defaultReferralPct));

  const estReferral = useMemo(() => {
    try {
      return percentOfMoney(Math.max(0, Number(billAmount) || 0), Math.max(0, Math.min(50, Number(referralPct) || 0)));
    } catch {
      return "0.00";
    }
  }, [billAmount, referralPct]);

  const activeBeds = admissions.filter((a) => a.status === "ADMITTED").length;
  const totalTpaApproved = admissions.reduce((sum, a) => addMoney(sum, a.approvedAmount), "0.00");
  const totalReferralDue = referrals.reduce((sum, r) => addMoney(sum, r.referralAmount), "0.00");

  const q = search.trim().toLowerCase();
  const filteredAdm = admissions.filter((a) => !q || `${a.admissionNumber} ${a.patientName} ${a.wardBed} ${a.doctorName} ${a.tpaInsurer ?? ""}`.toLowerCase().includes(q));
  const filteredLab = referrals.filter((r) => !q || `${r.sampleCode} ${r.patientName} ${r.referringDoctor} ${r.testPanel}`.toLowerCase().includes(q));

  const submitAdmission = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      try {
        const res = await createIpdAdmissionAction({
          patientName,
          patientPhone,
          wardBed,
          doctorName,
          diagnosisOrOt,
          tpaInsurer,
          estimatedAmount: Number(estimatedAmount) || 0,
        });
        toast.success(`Admission ${res.admissionNumber} created.`);
        setPatientName("");
        setPatientPhone("");
        setWardBed("");
        setDiagnosisOrOt("");
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not admit patient.");
      }
    });
  };

  const updateTpa = (id: string, tpaStatus: (typeof TPA_OPTIONS)[number]) => {
    startTransition(async () => {
      try {
        await updateIpdStatusAction({ id, tpaStatus });
        toast.success(`TPA status updated to ${tpaStatus}.`);
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not update TPA status.");
      }
    });
  };

  const saveApprovedAmount = (id: string) => {
    startTransition(async () => {
      try {
        await updateIpdStatusAction({ id, approvedAmount: Math.max(0, Number(tpaApprovedInput) || 0) });
        toast.success("TPA approved amount updated.");
        setEditingTpaId(null);
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not save approved amount.");
      }
    });
  };

  const markShared = (r: LabReferralRow) => {
    startTransition(async () => {
      try {
        await markLabReferralSharedAction(r.id);
        toast.success(`${r.sampleCode} marked as shared.`);
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not mark report shared.");
      }
    });
  };

  const shareLabWhatsapp = (r: LabReferralRow) => {
    if (r.status !== "REPORT_READY") {
      toast.warning(`Report for ${r.sampleCode} is still pending upload. Upload or ingest the report before sending "report ready".`);
      return;
    }
    const digits = (r.patientPhone ?? "").replace(/\D/g, "");
    if (digits.length < 10) {
      toast.error(`Add a valid 10-digit phone number for ${r.patientName} before sharing on WhatsApp.`);
      return;
    }
    const phone = digits.length === 10 ? `91${digits}` : digits;
    const msg = encodeURIComponent(
      `Hello ${r.patientName}, your lab report for ${r.testPanel} (Sample ${r.sampleCode}) is ready.${r.reportFileName ? ` File: ${r.reportFileName}` : ""}`,
    );
    // HTML spec: window.open(..., "noopener,noreferrer") always returns null; clear opener explicitly instead
    const popup = window.open(`https://wa.me/${phone}?text=${msg}`, "_blank");
    if (!popup) {
      toast.warning("Popup was blocked by your browser. Allow popups for this site, or click Mark Shared after sending manually.");
      return;
    }
    popup.opener = null;
    markShared(r);
  };

  const exportCsv = () => {
    if (tab === "ipd") {
      downloadCsv(
        "ipd-admissions.csv",
        ["Admission No", "Patient", "Ward/Bed", "Doctor", "TPA Insurer", "TPA Status", "Estimate", "Approved", "Status", "Admitted"],
        filteredAdm.map((a) => [a.admissionNumber, a.patientName, a.wardBed, a.doctorName, a.tpaInsurer ?? "", a.tpaStatus, a.estimatedAmount, a.approvedAmount, a.status, a.admittedAt]),
      );
    } else {
      downloadCsv(
        "lab-referrals.csv",
        ["Sample Code", "Patient", "Phone", "Test Panel", "Referring Doctor", "Bill", "Referral %", "Commission", "Source", "Status"],
        filteredLab.map((r) => [r.sampleCode, r.patientName, r.patientPhone ?? "", r.testPanel, r.referringDoctor, r.billAmount, r.referralPct, r.referralAmount, r.reportIngestSource, r.status]),
      );
    }
  };

  const submitReferral = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      try {
        const res = await createLabReferralAction({
          sampleCode,
          patientName: labPatient,
          patientPhone: labPhone,
          testPanel,
          referringDoctor,
          billAmount: Number(billAmount) || 0,
          referralPct: Number(referralPct) || 0,
        });
        toast.success(`Sample saved. Doctor referral ${formatINR(res.referralAmount)}.`);
        setSampleCode("");
        setLabPatient("");
        setLabPhone("");
        setTestPanel("");
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not save lab referral.");
      }
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Nursing Home IPD, TPA & Diagnostics Lab</h1>
        <p className="mt-1 text-sm text-slate-600">
          Track bed admissions, cashless TPA pre-authorizations, doctor lab referrals, and automated lab watcher reports.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Currently Admitted</CardDescription>
            <CardTitle className="text-2xl">{activeBeds}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>TPA Approved Total</CardDescription>
            <CardTitle className="text-2xl text-emerald-700">{formatINR(totalTpaApproved)}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Doctor Referral Ledger</CardDescription>
            <CardTitle className="text-2xl">{formatINR(totalReferralDue)}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <TabBar
          ariaLabel="IPD and Lab tabs"
          active={tab}
          onChange={setTab}
          tabs={[
            { key: "ipd", label: "IPD & TPA Cashless", icon: BedDouble, badge: admissions.length },
            { key: "lab", label: "Lab Reports & Referrals", icon: FlaskConical, badge: referrals.length },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput value={search} onChange={setSearch} placeholder={tab === "ipd" ? "Search patient, ward, doctor..." : "Search sample, doctor, test..."} label="Search clinical records" className="sm:w-64" />
          <Button type="button" variant="outline" size="sm" onClick={exportCsv}>
            <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
          </Button>
        </div>
      </div>

      {tab === "ipd" ? (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Plus className="h-4 w-4 text-[var(--obaf-primary)]" aria-hidden="true" /> New IPD Admission</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={submitAdmission} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1.5">
                  <Label htmlFor="ipd-name">Patient Name</Label>
                  <Input id="ipd-name" required value={patientName} onChange={(e) => setPatientName(e.target.value)} placeholder="Patient full name" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ipd-phone">Phone</Label>
                  <Input id="ipd-phone" value={patientPhone} onChange={(e) => setPatientPhone(e.target.value)} placeholder="98XXXXXXXX" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ipd-bed">Ward / Bed</Label>
                  <Input id="ipd-bed" required value={wardBed} onChange={(e) => setWardBed(e.target.value)} placeholder="ICU-03 / PVT-102" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ipd-doc">Doctor</Label>
                  <Input id="ipd-doc" required value={doctorName} onChange={(e) => setDoctorName(e.target.value)} placeholder="Dr. Kulkarni" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ipd-dx">Diagnosis / OT Note</Label>
                  <Input id="ipd-dx" value={diagnosisOrOt} onChange={(e) => setDiagnosisOrOt(e.target.value)} placeholder="Observation / Procedure" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ipd-tpa">TPA Insurer (blank = Cash)</Label>
                  <Input id="ipd-tpa" value={tpaInsurer} onChange={(e) => setTpaInsurer(e.target.value)} placeholder="Star Health / MediAssist" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ipd-est">Estimated Bill (₹)</Label>
                  <Input id="ipd-est" type="number" step="0.01" min="0" value={estimatedAmount} onChange={(e) => setEstimatedAmount(e.target.value)} />
                </div>
                <div className="flex flex-col justify-end">
                  <Button type="submit" disabled={isPending}>{isPending ? "Saving..." : "Admit Patient"}</Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Admissions & TPA Desk</CardTitle></CardHeader>
            <CardContent className="p-0">
              {filteredAdm.length === 0 ? (
                <EmptyState icon={BedDouble} title="No IPD admissions yet" description="Admit a patient above to track bed status and TPA approvals." />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Admission</TableHead>
                      <TableHead>Patient & Ward</TableHead>
                      <TableHead>Doctor / TPA</TableHead>
                      <TableHead className="text-right">Estimate / Approved</TableHead>
                      <TableHead>TPA Status</TableHead>
                      <TableHead className="text-right">Discharge</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredAdm.map((a) => (
                      <TableRow key={a.id}>
                        <TableCell>
                          <div className="font-mono text-xs font-semibold">{a.admissionNumber}</div>
                          <div className="text-xs text-slate-500">{a.admittedAt}</div>
                        </TableCell>
                        <TableCell>
                          <div className="font-medium">{a.patientName}</div>
                          <div className="text-xs text-slate-500">{a.wardBed}{a.diagnosisOrOt ? ` • ${a.diagnosisOrOt}` : ""}</div>
                        </TableCell>
                        <TableCell>
                          <div className="text-sm">{a.doctorName}</div>
                          <div className="text-xs text-slate-500">{a.tpaInsurer ?? "Cash / Self-Pay"}</div>
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs">
                          <div className="text-slate-900">{formatINR(a.estimatedAmount)}</div>
                          {editingTpaId === a.id ? (
                            <div className="mt-1 flex items-center justify-end gap-1">
                              <Input
                                type="number"
                                min="0"
                                step="100"
                                aria-label={`Approved TPA amount for ${a.patientName}`}
                                className="h-7 w-24 text-xs"
                                value={tpaApprovedInput}
                                onChange={(e) => setTpaApprovedInput(e.target.value)}
                              />
                              <Button size="sm" disabled={isPending} onClick={() => saveApprovedAmount(a.id)}>Save</Button>
                              <Button size="sm" variant="ghost" aria-label="Cancel approved amount edit" onClick={() => setEditingTpaId(null)}>×</Button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="text-emerald-700 hover:underline cursor-pointer"
                              onClick={() => {
                                setEditingTpaId(a.id);
                                setTpaApprovedInput(String(Number(a.approvedAmount)));
                              }}
                            >
                              Appr: {formatINR(a.approvedAmount)}
                            </button>
                          )}
                        </TableCell>
                        <TableCell>
                          <Select
                            aria-label={`TPA status for ${a.patientName}`}
                            className="h-8 w-32 text-xs"
                            value={a.tpaStatus}
                            disabled={isPending}
                            onChange={(e) => updateTpa(a.id, e.target.value as (typeof TPA_OPTIONS)[number])}
                          >
                            {TPA_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                          </Select>
                        </TableCell>
                        <TableCell className="text-right">
                          {a.status === "ADMITTED" ? (
                            <Button size="sm" variant="outline" disabled={isPending} onClick={() => setDischargeTarget(a)}>Discharge</Button>
                          ) : (
                            <Badge variant="success">Discharged</Badge>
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
      ) : (
        <div className="space-y-6">
          <DeviceKeyCard
            moduleKey="clinic_ipd"
            endpointPath="POST /api/integrations/lab-watcher"
            samplePayload={`{"sampleCode":"LAB-101","patientName":"Patient Name","testPanel":"CBC","reportFileName":"LAB-101.pdf"}`}
            tokenPrefix={tokenPrefix}
            canManage={canManageKey}
          />

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Plus className="h-4 w-4 text-[var(--obaf-primary)]" aria-hidden="true" /> Log Lab Referral</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={submitReferral} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1.5">
                  <Label htmlFor="lab-code">Sample Code</Label>
                  <Input id="lab-code" required value={sampleCode} onChange={(e) => setSampleCode(e.target.value)} placeholder="LAB-2026-01" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="lab-patient">Patient Name</Label>
                  <Input id="lab-patient" required value={labPatient} onChange={(e) => setLabPatient(e.target.value)} placeholder="Patient name" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="lab-phone">WhatsApp Phone</Label>
                  <Input id="lab-phone" value={labPhone} onChange={(e) => setLabPhone(e.target.value)} placeholder="98XXXXXXXX" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="lab-panel">Test Panel</Label>
                  <Input id="lab-panel" required value={testPanel} onChange={(e) => setTestPanel(e.target.value)} placeholder="CBC + Lipid Profile" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="lab-doc">Referring Doctor</Label>
                  <Input id="lab-doc" required value={referringDoctor} onChange={(e) => setReferringDoctor(e.target.value)} placeholder="Dr. Deshmukh" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="lab-bill">Bill Amount (₹)</Label>
                  <Input id="lab-bill" type="number" step="0.01" min="0" required value={billAmount} onChange={(e) => setBillAmount(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="lab-pct">Referral (%)</Label>
                  <Input id="lab-pct" type="number" step="0.01" min="0" max="50" value={referralPct} onChange={(e) => setReferralPct(e.target.value)} />
                </div>
                <div className="flex flex-col justify-end">
                  <Button type="submit" disabled={isPending}>{isPending ? "Saving..." : `Save (${formatINR(estReferral)} comm.)`}</Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Referral & Report Register</CardTitle></CardHeader>
            <CardContent className="p-0">
              {filteredLab.length === 0 ? (
                <EmptyState icon={FlaskConical} title="No lab referrals yet" description="Add a referral manually above or push reports via the Lab Watcher API." />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Sample</TableHead>
                      <TableHead>Patient & Panel</TableHead>
                      <TableHead>Referring Doctor</TableHead>
                      <TableHead className="text-right">Bill</TableHead>
                      <TableHead className="text-right">Commission</TableHead>
                      <TableHead>Source / Report</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Share</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredLab.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell className="font-mono text-xs font-semibold">{r.sampleCode}</TableCell>
                        <TableCell>
                          <div className="font-medium">{r.patientName}</div>
                          <div className="text-xs text-slate-500">{r.testPanel}</div>
                        </TableCell>
                        <TableCell className="text-sm">{r.referringDoctor}</TableCell>
                        <TableCell className="text-right font-mono">{formatINR(r.billAmount)}</TableCell>
                        <TableCell className="text-right font-mono text-teal-800">{formatINR(r.referralAmount)} ({r.referralPct}%)</TableCell>
                        <TableCell className="text-xs">
                          <Badge variant={r.reportIngestSource === "WATCHER" ? "pqc" : "secondary"}>{r.reportIngestSource}</Badge>
                          {r.reportFileName && <div className="mt-0.5 truncate max-w-[140px] text-slate-500">{r.reportFileName}</div>}
                        </TableCell>
                        <TableCell>
                          <Badge variant={r.status === "REPORT_READY" || r.status === "SHARED" ? "success" : "warning"}>{r.status}</Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          {r.status === "SHARED" ? (
                            <span className="text-xs text-slate-500">Sent</span>
                          ) : r.status === "REPORT_READY" ? (
                            <div className="inline-flex items-center gap-1.5">
                              <Button size="sm" variant="outline" disabled={isPending} onClick={() => shareLabWhatsapp(r)}>
                                <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" /> WhatsApp
                              </Button>
                              <Button size="sm" variant="ghost" disabled={isPending} onClick={() => markShared(r)}>
                                Mark Sent
                              </Button>
                            </div>
                          ) : (
                            <span className="text-xs text-amber-800">Awaiting Report</span>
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

      <ConfirmDialog
        open={!!dischargeTarget}
        title="Discharge Patient?"
        description={`Confirm discharge for ${dischargeTarget?.patientName} (${dischargeTarget?.admissionNumber}).`}
        confirmLabel="Confirm Discharge"
        busy={isPending}
        onCancel={() => setDischargeTarget(null)}
        onConfirm={() => {
          if (!dischargeTarget) return;
          startTransition(async () => {
            try {
              await updateIpdStatusAction({ id: dischargeTarget.id, discharge: true });
              toast.success(`${dischargeTarget.admissionNumber} discharged.`);
              setDischargeTarget(null);
              router.refresh();
            } catch (err) {
              toast.error(err instanceof Error ? err.message : "Could not discharge patient.");
            }
          });
        }}
      />
    </div>
  );
}
