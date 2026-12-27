"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ExternalLink, MessageCircleMore, Send, CheckCircle2 } from "lucide-react";
import { markOutboxSentAction, queueWhatsAppReminderAction } from "@/modules/whatsapp_recovery/actions";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/card";
import { Select } from "@/components/ui/fields";
import { formatINR } from "@/lib/decimal";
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

export function RecoveryWorkspace({ defaultLanguage, overdue, outbox }: RecoveryProps) {
  const router = useRouter();
  const [lang, setLang] = useState<"en" | "mr" | "hi">(defaultLanguage);
  const [busy, setBusy] = useState(false);

  const buckets = {
    DUE_SOON: overdue.filter((x) => x.agingBucket === "DUE_SOON").reduce((a, b) => a + Number(b.amountDue), 0),
    "0_7": overdue.filter((x) => x.agingBucket === "0_7").reduce((a, b) => a + Number(b.amountDue), 0),
    "8_15": overdue.filter((x) => x.agingBucket === "8_15").reduce((a, b) => a + Number(b.amountDue), 0),
    "16_30": overdue.filter((x) => x.agingBucket === "16_30").reduce((a, b) => a + Number(b.amountDue), 0),
    "30_PLUS": overdue.filter((x) => x.agingBucket === "30_PLUS").reduce((a, b) => a + Number(b.amountDue), 0),
  };

  const handleSend = async (item: RecoveryProps["overdue"][number]) => {
    setBusy(true);
    try {
      const res = await queueWhatsAppReminderAction({
        partyId: item.partyId,
        partyName: item.partyName,
        phone: item.phone || "+919822000000",
        refId: item.invoiceId,
        refNumber: item.invoiceNumber,
        amountDue: item.amountDue,
        daysOverdue: item.daysOverdue,
        language: lang,
      });
      toast.success(`Queued (${res.provider}: ${res.status})`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to queue reminder");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">WhatsApp Recovery & Aging</h1>
          <p className="text-sm text-slate-500">
            Multilingual EN / मराठी / हिंदी reminders with UPI deep links, <code className="font-mono">wa.me</code> fallback & Meta Cloud API adapter.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-slate-600">Template Language:</span>
          <Select value={lang} onChange={(e) => setLang(e.target.value as "en" | "mr" | "hi")} className="h-8 w-40">
            <option value="en">English</option>
            <option value="mr">मराठी (Marathi)</option>
            <option value="hi">हिंदी (Hindi)</option>
          </Select>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {([
          ["DUE_SOON", "Due Soon"],
          ["0_7", "0–7 Days"],
          ["8_15", "8–15 Days"],
          ["16_30", "16–30 Days"],
          ["30_PLUS", "30+ Days"],
        ] as const).map(([key, label]) => (
          <Card key={key} className={key === "30_PLUS" && buckets[key] > 0 ? "border-red-300 bg-red-50/40" : ""}>
            <CardHeader className="pb-2">
              <CardDescription>{label}</CardDescription>
              <CardTitle className="text-lg">{formatINR(buckets[key])}</CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Receivables Aging Queue</CardTitle>
          <CardDescription>Trigger reminders manually or automatically via <code className="font-mono">/api/cron/daily-reminders</code>.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader><TableRow><TableHead>Ref</TableHead><TableHead>Party</TableHead><TableHead>Phone</TableHead><TableHead>Bucket</TableHead><TableHead>Amount Due</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
            <TableBody>
              {overdue.map((item) => (
                <TableRow key={item.invoiceId}>
                  <TableCell className="font-mono text-xs">{item.invoiceNumber}</TableCell>
                  <TableCell className="font-medium">{item.partyName}</TableCell>
                  <TableCell className="font-mono text-xs">{item.phone || "—"}</TableCell>
                  <TableCell><Badge variant={item.agingBucket === "30_PLUS" ? "danger" : "warning"}>{item.agingBucket} ({item.daysOverdue}d)</Badge></TableCell>
                  <TableCell className="font-semibold">{formatINR(item.amountDue)}</TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" disabled={busy} onClick={() => handleSend(item)}>
                      <Send className="h-3.5 w-3.5" /> Queue ({lang.toUpperCase()})
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {overdue.length === 0 && (
                <TableRow><TableCell colSpan={6} className="py-8 text-center text-sm text-slate-500">Zero overdue invoices! All receivables settled.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><MessageCircleMore className="h-4 w-4 text-teal-700" /> Outbox Drawer</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader><TableRow><TableHead>Ref</TableHead><TableHead>Lang</TableHead><TableHead>Provider</TableHead><TableHead>Status</TableHead><TableHead>Message Preview</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
            <TableBody>
              {outbox.map((o) => (
                <TableRow key={o.id}>
                  <TableCell>
                    <div className="font-mono text-xs font-semibold">{o.refNumber}</div>
                    <div className="text-[10px] text-slate-400">{formatDateTime(o.createdAt)}</div>
                  </TableCell>
                  <TableCell><Badge variant="secondary">{o.language.toUpperCase()}</Badge></TableCell>
                  <TableCell className="font-mono text-[11px]">{o.provider}</TableCell>
                  <TableCell><Badge variant={o.status === "SENT" || o.status === "DELIVERED" ? "success" : o.status === "FAILED" ? "danger" : "warning"}>{o.status}</Badge></TableCell>
                  <TableCell className="max-w-xs truncate text-xs text-slate-600">{o.messageText}</TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex gap-1.5">
                      {o.waMeLink && (
                        <a href={o.waMeLink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-800">
                          wa.me <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      {o.status === "QUEUED" && (
                        <Button size="sm" variant="outline" onClick={async () => { await markOutboxSentAction(o.id); router.refresh(); }}>
                          <CheckCircle2 className="h-3 w-3" /> Mark Sent
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
