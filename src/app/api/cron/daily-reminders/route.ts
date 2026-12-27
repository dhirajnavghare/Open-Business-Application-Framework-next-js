import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { tenantModules, tenants } from "@/db/schema";
import { getCronSecret } from "@/lib/env";
import { timingSafeEqualStr } from "@/core/crypto/signatures";
import { getRecoveryWorkspaceData } from "@/modules/whatsapp_recovery/queries";
import { dispatchReminderRecord } from "@/modules/whatsapp_recovery/actions";
import { parseRecoveryConfig } from "@/modules/whatsapp_recovery/config";

function authorizeCron(req: NextRequest): boolean {
  const expected = getCronSecret();
  const authHeader = req.headers.get("authorization") ?? "";
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const querySecret = req.nextUrl.searchParams.get("secret") ?? "";
  const provided = bearer || querySecret;
  if (!provided) return false;
  return timingSafeEqualStr(provided, expected);
}

/**
 * Stateless HTTP Cron endpoint for Hostinger hPanel Cron or Docker cron.
 * Queues multilingual WhatsApp reminders for overdue invoices on tenants with recovery active.
 */
export async function POST(request: NextRequest) {
  if (!authorizeCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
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

  let queued = 0;
  for (const r of rows) {
    const cfg = parseRecoveryConfig(r.configJson);
    if (!cfg.autoQueueCronReminders) continue;
    const { overdue } = await getRecoveryWorkspaceData(r.tenantId);
    for (const item of overdue) {
      if (item.daysOverdue < cfg.minOverdueDays || !item.phone) continue;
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
        actorUserId: "system-cron",
      });
      queued++;
    }
  }

  return NextResponse.json({ ok: true, tenantsChecked: rows.length, queued });
}

export async function GET(request: NextRequest) {
  return POST(request);
}
