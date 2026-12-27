import { NextResponse, type NextRequest } from "next/server";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { modRecoveryOutbox, tenantModules, tenants } from "@/db/schema";
import { authorizeCronRequest } from "@/core/security/cron-auth";
import { getRecoveryWorkspaceData } from "@/modules/whatsapp_recovery/queries";
import { dispatchReminderRecord } from "@/modules/whatsapp_recovery/service";
import { parseRecoveryConfig } from "@/modules/whatsapp_recovery/config";
import { logger } from "@/lib/logger";

function startOfTodayIstUtc(): Date {
  // Compute midnight Asia/Kolkata (+05:30) as a UTC Date so dedupe matches local business day
  const nowIst = new Date(Date.now() + 5.5 * 3_600_000);
  nowIst.setUTCHours(0, 0, 0, 0);
  return new Date(nowIst.getTime() - 5.5 * 3_600_000);
}

/**
 * Stateless POST-only HTTP Cron endpoint (Hostinger hPanel Cron or Docker cron).
 * Uses an advisory lock to prevent concurrent cron retries from sending duplicate messages,
 * isolates per-invoice failures, and deduplicates per Asia/Kolkata business day.
 */
export async function POST(request: NextRequest) {
  const auth = await authorizeCronRequest(request, "daily-reminders");
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const lockRes = await db.execute(sql`SELECT GET_LOCK('obaf_daily_reminders', 5) AS acquired`);
  const lockRows = (lockRes[0] as unknown as Array<{ acquired?: number | bigint | null }>) ?? [];
  if (Number(lockRows[0]?.acquired ?? 0) !== 1) {
    return NextResponse.json({ ok: true, skipped: "Another reminder run is active." });
  }

  try {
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

    const dayStartUtc = startOfTodayIstUtc();

    let queued = 0;
    let skippedDuplicates = 0;
    let failed = 0;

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
              inArray(modRecoveryOutbox.status, ["QUEUED", "SENT", "DELIVERED"]),
              gte(modRecoveryOutbox.createdAt, dayStartUtc),
            ),
          )
          .limit(1);

        if (existingToday.length > 0) {
          skippedDuplicates++;
          continue;
        }

        try {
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
        } catch (err) {
          failed++;
          logger.error(
            { err, tenantId: r.tenantId, invoiceId: item.invoiceId },
            "daily-reminders failed for invoice",
          );
        }
      }
    }

    return NextResponse.json({
      ok: true,
      tenantsChecked: rows.length,
      queued,
      skippedDuplicates,
      failed,
    });
  } finally {
    await db.execute(sql`SELECT RELEASE_LOCK('obaf_daily_reminders')`).catch(() => {});
  }
}
