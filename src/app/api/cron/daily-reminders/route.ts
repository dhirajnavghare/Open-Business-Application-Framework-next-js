import { NextResponse, type NextRequest } from "next/server";
import { and, eq, gte } from "drizzle-orm";
import { db } from "@/db";
import { modRecoveryOutbox, tenantModules, tenants } from "@/db/schema";
import { authorizeCronRequest } from "@/core/security/cron-auth";
import { getRecoveryWorkspaceData } from "@/modules/whatsapp_recovery/queries";
import { dispatchReminderRecord } from "@/modules/whatsapp_recovery/actions";
import { parseRecoveryConfig } from "@/modules/whatsapp_recovery/config";

/**
 * Stateless POST-only HTTP Cron endpoint (Hostinger hPanel Cron or Docker cron).
 * Deduplicates per (tenantId, invoiceId) per UTC day so retries never spam duplicate WhatsApp messages.
 */
export async function POST(request: NextRequest) {
  const auth = await authorizeCronRequest(request, "daily-reminders");
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const rows = await db
    .select({
      tenantId: tenantModules.tenantId,
      slug: tenants.slug,
      configJson: tenantModules.configJson,
    })
    .from(tenantModules)
    .innerJoin(tenants, eq(tenantModules.tenantId, tenants.id))
    .where(
      and(
        eq(tenantModules.moduleKey, "whatsapp_recovery"),
        eq(tenantModules.enabled, true),
        eq(tenants.status, "ACTIVE"),
      ),
    );

  const dayStartUtc = new Date();
  dayStartUtc.setUTCHours(0, 0, 0, 0);

  let queued = 0;
  let skippedDuplicates = 0;

  for (const r of rows) {
    const cfg = parseRecoveryConfig(r.configJson);
    if (!cfg.autoQueueCronReminders) continue;
    const { overdue } = await getRecoveryWorkspaceData(r.tenantId);

    for (const item of overdue) {
      if (item.daysOverdue < cfg.minOverdueDays || !item.phone) continue;

      const existingToday = await db
        .select({ id: modRecoveryOutbox.id })
        .from(modRecoveryOutbox)
        .where(
          and(
            eq(modRecoveryOutbox.tenantId, r.tenantId),
            eq(modRecoveryOutbox.refId, item.invoiceId),
            gte(modRecoveryOutbox.createdAt, dayStartUtc),
          ),
        )
        .limit(1);

      if (existingToday.length > 0) {
        skippedDuplicates++;
        continue;
      }

      await dispatchReminderRecord({
        tenantId: r.tenantId,
        partyId: item.partyId,
        partyName: item.partyName,
        phone: item.phone,
        refModule: "billing",
        refId: item.invoiceId,
        refNumber: item.invoiceNumber,
        amountDue: item.amountDue,
        daysOverdue: item.daysOverdue,
        language: cfg.defaultLanguage,
        includeUpiQrLink: cfg.includeUpiQrLink,
        actorUserId: "system-cron",
      });
      queued++;
    }
  }

  return NextResponse.json({
    ok: true,
    tenantsChecked: rows.length,
    queued,
    skippedDuplicates,
  });
}
