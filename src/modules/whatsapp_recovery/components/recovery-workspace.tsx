"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2, ExternalLink, MessageCircleMore, Send } from "lucide-react";
import { markOutboxSentAction, queueWhatsAppReminderAction } from "@/modules/whatsapp_recovery/actions";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/card";
import { Label, Select } from "@/components/ui/fields";
import { EmptyState, SearchInput } from "@/components/ui/ux";
import { addMoney, compareMoney, formatINR } from "@/lib/decimal";
import { formatDateTime } from "@/lib/utils";

type RecoveryProps = {
  defaultLanguage: "en" | "mr" | "hi";
  overdue: Array<{
    invoiceId: string;
    invoiceNumber: string;
    partyId: string;
    partyName: string;
    phone: string;
    amountDue: string;
    daysOverdue: number;
    agingBucket: "DUE_SOON" | "0_7" | "8_15" | "16_30" | "30_PLUS";
  }>;
  outbox: Array<{
    id: string;
    refNumber: string;
    phone: string;
    language: string;
    agingBucket: string;
    amountDue: string;
    messageText: string;
    waMeLink: string | null;
    provider: string;
    status: string;
    createdAt: Date | string;
  }>;
};

const BUCKET_LABEL: Record<string, string> = {
  DUE_SOON: "Due Soon",
  "0_7": "0–7 Days Late",
  "8_15": "8–15 Days Late",
  "16_30": "16–30 Days Late",
  "30_PLUS": "30+ Days Late",
};

const OUTBOX_STATUS_META: Record<string, { label: string; variant: "success" | "danger" | "warning" }> = {
  SENT: { label: "Sent", variant: "success" },
  DELIVERED: { label: "Delivered", variant: "success" },
  FAILED: { label: "Failed", variant: "danger" },
  QUEUED: { label: "Ready to Send", variant: "warning" },
};

export function RecoveryWorkspace({ defaultLanguage, overdue, outbox }: RecoveryProps) {
  const router = useRouter();
  const [lang, setLang] = useState<"en" | "mr" | "hi">(defaultLanguage);
  const [bucketFilter, setBucketFilter] = useState<string>("ALL");
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const buckets = {
    DUE_SOON: overdue.filter((x) => x.agingBucket === "DUE_SOON").reduce((a, b) => addMoney(a, b.amountDue), "0.00"),
    "0_7": overdue.filter((x) => x.agingBucket === "0_7").reduce((a, b) => addMoney(a, b.amountDue), "0.00"),
    "8_15": overdue.filter((x) => x.agingBucket === "8_15").reduce((a, b) => addMoney(a, b.amountDue), "0.00"),
    "16_30": overdue.filter((x) => x.agingBucket === "16_30").reduce((a, b) => addMoney(a, b.amountDue), "0.00"),
    "30_PLUS": overdue.filter((x) => x.agingBucket === "30_PLUS").reduce((a, b) => addMoney(a, b.amountDue), "0.00"),
  };

  const filteredOverdue = useMemo(() => {
    const q = search.trim().toLowerCase();
    return overdue.filter((item) => {
      if (bucketFilter !== "ALL" && item.agingBucket !== bucketFilter) return false;
      if (!q) return true;
      return (
        item.invoiceNumber.toLowerCase().includes(q) ||
        item.partyName.toLowerCase().includes(q) ||
        item.phone.includes(q)
      );
    });
  }, [overdue, bucketFilter, search]);

  const handleSend = async (item: RecoveryProps["overdue"][number]) => {
    if (!item.phone?.trim()) {
      toast.error(`Please add a phone number for "${item.partyName}" first.`);
      return;
    }
    setBusy(true);
    try {
      const res = await queueWhatsAppReminderAction({ invoiceId: item.invoiceId, language: lang });
      toast.success(res.status === "SENT" ? "Reminder sent!" : "Message prepared! Click wa.me below to send.");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not prepare reminder.");
    } finally {
      setBusy(false);
    }
  };

  const handleMarkSent = async (id: string) => {
    setBusy(true);
    try {
      await markOutboxSentAction(id);
      toast.success("Marked as sent.");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update status.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Payment Reminders (WhatsApp)</h1>
          <p className="mt-1 text-sm text-slate-600">
            Send polite reminders in English, Marathi, or Hindi with a quick UPI payment link.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Label htmlFor="recovery-lang" className="whitespace-nowrap">Message Language:</Label>
          <Select id="recovery-lang" value={lang} onChange={(e) => setLang(e.target.value as "en" | "mr" | "hi")} className="w-44">
            <option value="en">English</option>
            <option value="mr">मराठी (Marathi)</option>
            <option value="hi">हिंदी (Hindi)</option>
          </Select>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" aria-label="Filter pending bills by overdue age">
        {([
          ["DUE_SOON", "Due Soon"],
          ["0_7", "0–7 Days"],
          ["8_15", "8–15 Days"],
          ["16_30", "16–30 Days"],
          ["30_PLUS", "30+ Days"],
        ] as const).map(([key, label]) => {
          const active = bucketFilter === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setBucketFilter((prev) => (prev === key ? "ALL" : key))}
              aria-pressed={active}
              className={`rounded-xl border p-4 text-left transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--obaf-primary)] ${
                active
                  ? "border-[var(--obaf-primary)] bg-teal-50 ring-1 ring-[var(--obaf-primary)]"
                  : key === "30_PLUS" && compareMoney(buckets[key], "0.00") > 0
                    ? "border-red-300 bg-red-50/50 hover:border-red-400"
                    : "border-slate-200 bg-white hover:border-slate-300"
              }`}
            >
              <div className="text-xs font-medium text-slate-600">{label}</div>
              <div className="mt-1 text-xl font-bold text-slate-900">{formatINR(buckets[key])}</div>
              <div className="mt-1 text-[11px] font-medium text-teal-800">{active ? "Showing (tap to reset)" : "Tap to filter"}</div>
            </button>
          );
        })}
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Pending Payments</CardTitle>
            <CardDescription>Click a button on the right to prepare a polite WhatsApp message.</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput value={search} onChange={setSearch} placeholder="Search bill or party..." label="Search pending payments" className="sm:w-64" />
            {bucketFilter !== "ALL" && (
              <Button size="sm" variant="ghost" onClick={() => setBucketFilter("ALL")}>Show all</Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {filteredOverdue.length === 0 ? (
            <EmptyState
              icon={CheckCircle2}
              title={overdue.length === 0 ? "All caught up!" : "No bills in this filter"}
              description={overdue.length === 0 ? "Every finalized bill has been paid in full." : "Tap Show all or clear your search to see other pending bills."}
              actionLabel={bucketFilter !== "ALL" || search ? "Show All" : undefined}
              onAction={() => {
                setBucketFilter("ALL");
                setSearch("");
              }}
            />
          ) : (
            <Table>
              <TableHeader><TableRow><TableHead>Bill No.</TableHead><TableHead>Party</TableHead><TableHead>Phone</TableHead><TableHead>Due Status</TableHead><TableHead>Amount Due</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
              <TableBody>
                {filteredOverdue.map((item) => (
                  <TableRow key={item.invoiceId}>
                    <TableCell className="font-mono text-xs">{item.invoiceNumber}</TableCell>
                    <TableCell className="font-medium">{item.partyName}</TableCell>
                    <TableCell className="font-mono text-xs">{item.phone || <span className="font-sans text-amber-800">Add phone first</span>}</TableCell>
                    <TableCell>
                      <Badge variant={item.agingBucket === "30_PLUS" ? "danger" : item.agingBucket === "DUE_SOON" ? "info" : "warning"}>
                        {BUCKET_LABEL[item.agingBucket] ?? item.agingBucket} ({item.daysOverdue < 0 ? `due in ${Math.abs(item.daysOverdue)}d` : `${item.daysOverdue}d`})
                      </Badge>
                    </TableCell>
                    <TableCell className="font-semibold">{formatINR(item.amountDue)}</TableCell>
                    <TableCell className="text-right">
                      <Button size="sm" disabled={busy || !item.phone?.trim()} onClick={() => handleSend(item)}>
                        <Send className="h-3.5 w-3.5" aria-hidden="true" /> Prepare ({lang.toUpperCase()})
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MessageCircleMore className="h-5 w-5 text-teal-700" aria-hidden="true" /> Message Outbox
          </CardTitle>
          <CardDescription>Click any message row to read the full text before opening WhatsApp.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {outbox.length === 0 ? (
            <EmptyState icon={MessageCircleMore} title="No messages yet" description="Prepared WhatsApp reminders will appear here so you can check and send them." />
          ) : (
            <Table>
              <TableHeader><TableRow><TableHead>Bill</TableHead><TableHead>Lang</TableHead><TableHead>Status</TableHead><TableHead>Message Preview</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
              <TableBody>
                {outbox.map((o) => {
                  const st = OUTBOX_STATUS_META[o.status] ?? { label: o.status, variant: "warning" as const };
                  const expanded = expandedId === o.id;
                  return (
                    <TableRow key={o.id}>
                      <TableCell>
                        <div className="font-mono text-xs font-semibold">{o.refNumber}</div>
                        <div className="text-xs text-slate-500">{formatDateTime(o.createdAt)}</div>
                      </TableCell>
                      <TableCell><Badge variant="secondary">{o.language.toUpperCase()}</Badge></TableCell>
                      <TableCell><Badge variant={st.variant}>{st.label}</Badge></TableCell>
                      <TableCell className="max-w-sm">
                        <button
                          type="button"
                          aria-expanded={expanded}
                          onClick={() => setExpandedId(expanded ? null : o.id)}
                          className="text-left text-xs leading-relaxed text-slate-700 hover:text-slate-950 cursor-pointer"
                        >
                          <div className={expanded ? "whitespace-pre-wrap" : "line-clamp-1"}>{o.messageText}</div>
                          <span className="text-[11px] font-medium text-teal-700">{expanded ? "Hide full text" : "Read full message"}</span>
                        </button>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          {o.waMeLink && (
                            <a href={o.waMeLink} target="_blank" rel="noreferrer" className="inline-flex min-h-9 sm:min-h-8 items-center gap-1 rounded-md border border-emerald-400 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-900 hover:bg-emerald-100">
                              Open WhatsApp <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            </a>
                          )}
                          {o.status === "QUEUED" && (
                            <Button size="sm" variant="outline" disabled={busy} onClick={() => handleMarkSent(o.id)}>
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Mark Sent
                            </Button>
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
    </div>
  );
}
