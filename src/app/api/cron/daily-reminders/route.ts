import { NextResponse, type NextRequest } from "next/server";
import type mysql from "mysql2/promise";
import { and, eq, gte, inArray } from "drizzle-orm";
import { db, pool } from "@/db";
import { modRecoveryOutbox, tenantModules, tenants } from "@/db/schema";
import { authorizeCronRequest } from "@/core/security/cron-auth";
import { getRecoveryWorkspaceData } from "@/modules/whatsapp_recovery/queries";
import { dispatchReminderRecord } from "@/modules/whatsapp_recovery/service";
import { parseRecoveryConfig } from "@/modules/whatsapp_recovery/config";
import { logger } from "@/lib/logger";

const LOCK_NAME = "obaf_daily_reminders";

function startOfTodayIstUtc(): Date {
  // Compute midnight Asia/Kolkata (+05:30) as a UTC Date so dedupe matches local business day
  const nowIst = new Date(Date.now() + 5.5 * 3_600_000);
  nowIst.setUTCHours(0, 0, 0, 0);
  return new Date(nowIst.getTime() - 5.5 * 3_600_000);
}

/**
 * Stateless POST-only HTTP Cron endpoint (Hostinger hPanel Cron or Docker cron).
 * Acquires the MySQL/MariaDB advisory lock on a single pinned connection so
 * `RELEASE_LOCK` always executes on the exact session that acquired it.
 */
export async function POST(request: NextRequest) {
  const auth = await authorizeCronRequest(request, "daily-reminders");
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const lockConn = await pool.getConnection();
  let lockAcquired = false;
  try {
    const [lockRows] = await lockConn.query<mysql.RowDataPacket[]>(
      "SELECT GET_LOCK(?, 5) AS acquired",
      [LOCK_NAME],
    );
    lockAcquired = Number(lockRows[0]?.acquired ?? 0) === 1;
    if (!lockAcquired) {
      return NextResponse.json({ ok: true, skipped: "Another reminder run is active." });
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

    const dayStartUtc = startOfTodayIstUtc();

    let queued = 0;
    let skippedDuplicates = 0;
    let failed = 0;

    for (const r of rows) {
      const cfg = parseRecoveryConfig(r.configJson);
      if (!cfg.autoQueueCronReminders) continue;
      // Process ALL open invoices (no silent 250-row truncation)
      const { overdue } = await getRecoveryWorkspaceData(r.tenantId, db, { openInvoiceLimit: null });

      // Prefetch today's already-reminded/failed invoice IDs in chunked IN batches (prevents infinite FAILED retry loops)
      const eligible = overdue.filter((item) => item.daysOverdue >= cfg.minOverdueDays && Boolean(item.phone));
      if (eligible.length === 0) continue;

      const alreadyReminded = new Set<string>();
      const CHUNK = 400;
      for (let i = 0; i < eligible.length; i += CHUNK) {
        const chunkIds = eligible.slice(i, i + CHUNK).map((item) => item.invoiceId);
        const remindedRows = await db
          .select({ refId: modRecoveryOutbox.refId })
          .from(modRecoveryOutbox)
          .where(
            and(
              eq(modRecoveryOutbox.tenantId, r.tenantId),
              inArray(modRecoveryOutbox.refId, chunkIds),
              inArray(modRecoveryOutbox.status, ["QUEUED", "SENT", "DELIVERED", "FAILED"]),
              gte(modRecoveryOutbox.createdAt, dayStartUtc),
            ),
          );
        for (const row of remindedRows) alreadyReminded.add(row.refId);
      }

      for (const item of eligible) {
        if (alreadyReminded.has(item.invoiceId)) {
          skippedDuplicates++;
          continue;
        }

        try {
          await dispatchReminderRecord({
            tenantId: r.tenantId,
            partyId: item.partyId,
            partyName: item.partyName,
            phone: item.phone!,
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
    if (lockAcquired) {
      await lockConn.query("SELECT RELEASE_LOCK(?)", [LOCK_NAME]).catch(() => {});
    }
    lockConn.release();
  }
}
