import { NextResponse, type NextRequest } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { and, asc, eq, gte, inArray, lt } from "drizzle-orm";
import { db } from "@/db";
import {
  coreParties,
  modBillingInvoiceLines,
  modBillingInvoices,
  tenantProfiles,
} from "@/db/schema";
import { decryptFieldForTenant } from "@/core/crypto";
import { appendAuditLog } from "@/core/audit/chain";
import { ObafGuardError, requireActionContext } from "@/core/security/guard";
import { todayIsoIst } from "@/lib/date-utils";
import { logger } from "@/lib/logger";
import { buildGstr1Report, gstr1ToCsv } from "@/modules/billing/gstr1";

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Authenticated GST compliance export (`GSTR-1` B2B/B2CS/Exempt/HSN + pre-flight checks).
 * - Requires `finalize` permission on `billing` (owner, admin, accountant, platform_admin).
 * - Never accessible to `portal_client` or read-only staff.
 * - Decrypts tenant/buyer GSTIN strictly server-side and records an audit log entry.
 */
export async function GET(request: NextRequest) {
  try {
    const ctx = await requireActionContext({
      moduleKey: "billing",
      permission: "finalize",
      rateLimitBucket: "export:gstr1",
      rateLimitMax: 20,
      rateLimitWindowMs: 60_000,
    });

    const rawMonth = request.nextUrl.searchParams.get("month") ?? todayIsoIst().slice(0, 7);
    if (!MONTH_RE.test(rawMonth)) {
      return NextResponse.json({ error: "Invalid month parameter. Expected YYYY-MM." }, { status: 400 });
    }
    const format = request.nextUrl.searchParams.get("format") === "csv" ? "csv" : "json";

    const [y, m] = rawMonth.split("-").map(Number);
    const nextYear = m === 12 ? y! + 1 : y!;
    const nextMonth = m === 12 ? 1 : m! + 1;
    const startUtc = new Date(`${rawMonth}-01T00:00:00+05:30`);
    const endUtc = new Date(`${nextYear}-${String(nextMonth).padStart(2, "0")}-01T00:00:00+05:30`);

    const [profile] = await db
      .select({
        gstinEncrypted: tenantProfiles.gstinEncrypted,
        stateCode: tenantProfiles.stateCode,
      })
      .from(tenantProfiles)
      .where(eq(tenantProfiles.tenantId, ctx.tenantId))
      .limit(1);

    const invRows = await db
      .select()
      .from(modBillingInvoices)
      .where(
        and(
          eq(modBillingInvoices.tenantId, ctx.tenantId),
          gte(modBillingInvoices.issueDate, startUtc),
          lt(modBillingInvoices.issueDate, endUtc),
        ),
      )
      .orderBy(asc(modBillingInvoices.issueDate), asc(modBillingInvoices.invoiceNumber))
      .limit(1000);

    const invIds = invRows.map((i) => i.id);
    const partyIds = Array.from(new Set(invRows.map((i) => i.partyId)));

    const [lineRows, partyRows] = await Promise.all([
      invIds.length
        ? db
            .select()
            .from(modBillingInvoiceLines)
            .where(
              and(
                eq(modBillingInvoiceLines.tenantId, ctx.tenantId),
                inArray(modBillingInvoiceLines.invoiceId, invIds),
              ),
            )
            .orderBy(asc(modBillingInvoiceLines.sortOrder))
        : Promise.resolve([]),
      partyIds.length
        ? db
            .select({
              id: coreParties.id,
              name: coreParties.name,
              stateCode: coreParties.stateCode,
              gstinEncrypted: coreParties.gstinEncrypted,
            })
            .from(coreParties)
            .where(and(eq(coreParties.tenantId, ctx.tenantId), inArray(coreParties.id, partyIds)))
        : Promise.resolve([]),
    ]);

    const partyMap = new Map(partyRows.map((p) => [p.id, p]));
    const linesByInv = new Map<string, typeof lineRows>();
    for (const l of lineRows) {
      const list = linesByInv.get(l.invoiceId) ?? [];
      list.push(l);
      linesByInv.set(l.invoiceId, list);
    }

    const decryptedSupplierGstin = profile?.gstinEncrypted
      ? await decryptFieldForTenant(profile.gstinEncrypted, {
          tenantId: ctx.tenantId,
          tableName: "tenant_profiles",
          recordId: ctx.tenantId,
          columnName: "gstin_encrypted",
        }).catch(() => null)
      : null;

    const decryptedPartyGstins = new Map<string, string | null>();
    for (const p of partyRows) {
      if (!p.gstinEncrypted) {
        decryptedPartyGstins.set(p.id, null);
        continue;
      }
      const val = await decryptFieldForTenant(p.gstinEncrypted, {
        tenantId: ctx.tenantId,
        tableName: "core_parties",
        recordId: p.id,
        columnName: "gstin_encrypted",
      }).catch(() => null);
      decryptedPartyGstins.set(p.id, val);
    }

    const report = buildGstr1Report({
      period: rawMonth,
      supplierGstin: decryptedSupplierGstin,
      supplierStateCode: profile?.stateCode ?? null,
      invoices: invRows.map((inv) => {
        const party = partyMap.get(inv.partyId);
        return {
          invoiceNumber: inv.invoiceNumber,
          invoiceType: inv.invoiceType,
          taxMode: inv.taxMode,
          status: inv.status,
          issueDateIso: todayIsoIst(inv.issueDate),
          partyName: party?.name ?? "Customer",
          partyGstin: decryptedPartyGstins.get(inv.partyId) ?? null,
          partyStateCode: party?.stateCode ?? null,
          subtotal: inv.subtotal,
          cgstTotal: inv.cgstTotal,
          sgstTotal: inv.sgstTotal,
          igstTotal: inv.igstTotal,
          grandTotal: inv.grandTotal,
          lines: (linesByInv.get(inv.id) ?? []).map((l) => ({
            description: l.description,
            hsnSac: l.hsnSac,
            qty: l.qty,
            unit: l.unit,
            rate: l.rate,
            taxRate: l.taxRate,
            cgstAmount: l.cgstAmount,
            sgstAmount: l.sgstAmount,
            igstAmount: l.igstAmount,
            lineTotal: l.lineTotal,
          })),
        };
      }),
    });

    await appendAuditLog({
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      actorRole: ctx.tenantRole,
      action: "billing.gstr1_exported",
      resourceType: "gstr1_export",
      resourceId: rawMonth,
      ipAddress: ctx.ipAddress,
      userAgent: ctx.userAgent,
      payload: {
        period: rawMonth,
        format,
        includedInvoices: report.summary.includedInvoices,
        warningsCount: report.warnings.length,
      },
    });

    if (format === "csv") {
      return new NextResponse(gstr1ToCsv(report), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="gstr1-${rawMonth}.csv"`,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "no-store, private",
        },
      });
    }

    return new NextResponse(JSON.stringify(report, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="gstr1-${rawMonth}.json"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store, private",
      },
    });
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof ObafGuardError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    logger.error({ err }, "GSTR-1 export failed");
    return NextResponse.json({ error: "Failed to build GSTR-1 export." }, { status: 500 });
  }
}
