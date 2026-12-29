import { NextResponse, type NextRequest } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { and, asc, count, eq, gte, inArray, lt, sql } from "drizzle-orm";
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
const MAX_EXPORT_INVOICES = 10_000;
const CHUNK_SIZE = 400;

/**
 * Authenticated GST compliance export (`GSTR-1` B2B/B2CS/Exempt/HSN + pre-flight checks).
 * - Requires `finalize` permission on `billing` (owner, admin, accountant, platform_admin).
 * - Filters by `COALESCE(finalized_at, issue_date)` so month-end drafts appear in their filing period.
 * - Fails closed if GSTIN decryption fails (never silently downgrades B2B to B2CS).
 * - Queries all non-DRAFT/non-CANCELLED rows with chunked `inArray` (no silent 1,000-row truncation).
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

    const rawParam = request.nextUrl.searchParams.get("month");
    const rawMonth = rawParam === null ? todayIsoIst().slice(0, 7) : rawParam.trim();
    if (!MONTH_RE.test(rawMonth)) {
      return NextResponse.json({ error: "Invalid month parameter. Expected YYYY-MM." }, { status: 400 });
    }
    const format = request.nextUrl.searchParams.get("format") === "csv" ? "csv" : "json";

    const [y, m] = rawMonth.split("-").map(Number);
    const nextYear = m === 12 ? y! + 1 : y!;
    const nextMonth = m === 12 ? 1 : m! + 1;
    const startUtc = new Date(`${rawMonth}-01T00:00:00+05:30`);
    const endUtc = new Date(`${nextYear}-${String(nextMonth).padStart(2, "0")}-01T00:00:00+05:30`);
    const effectiveDateExpr = sql`COALESCE(${modBillingInvoices.finalizedAt}, ${modBillingInvoices.issueDate})`;

    const [profile] = await db
      .select({
        gstinEncrypted: tenantProfiles.gstinEncrypted,
        stateCode: tenantProfiles.stateCode,
      })
      .from(tenantProfiles)
      .where(eq(tenantProfiles.tenantId, ctx.tenantId))
      .limit(1);

    const [skippedRow] = await db
      .select({ value: count() })
      .from(modBillingInvoices)
      .where(
        and(
          eq(modBillingInvoices.tenantId, ctx.tenantId),
          inArray(modBillingInvoices.status, ["DRAFT", "CANCELLED"]),
          gte(effectiveDateExpr, startUtc),
          lt(effectiveDateExpr, endUtc),
        ),
      );

    const invRows = await db
      .select()
      .from(modBillingInvoices)
      .where(
        and(
          eq(modBillingInvoices.tenantId, ctx.tenantId),
          inArray(modBillingInvoices.status, ["FINALIZED", "PARTIAL", "PAID"]),
          gte(effectiveDateExpr, startUtc),
          lt(effectiveDateExpr, endUtc),
        ),
      )
      .orderBy(asc(effectiveDateExpr), asc(modBillingInvoices.invoiceNumber))
      .limit(MAX_EXPORT_INVOICES + 1);

    if (invRows.length > MAX_EXPORT_INVOICES) {
      return NextResponse.json(
        { error: `Export exceeds ${MAX_EXPORT_INVOICES} invoices for ${rawMonth}. Contact support for batch export.` },
        { status: 422 },
      );
    }

    const invIds = invRows.map((i) => i.id);
    const partyIds = Array.from(new Set(invRows.map((i) => i.partyId)));

    const lineRows: Array<typeof modBillingInvoiceLines.$inferSelect> = [];
    for (let i = 0; i < invIds.length; i += CHUNK_SIZE) {
      const chunk = invIds.slice(i, i + CHUNK_SIZE);
      const rows = await db
        .select()
        .from(modBillingInvoiceLines)
        .where(
          and(
            eq(modBillingInvoiceLines.tenantId, ctx.tenantId),
            inArray(modBillingInvoiceLines.invoiceId, chunk),
          ),
        )
        .orderBy(asc(modBillingInvoiceLines.sortOrder));
      lineRows.push(...rows);
    }

    const partyRows: Array<{
      id: string;
      name: string;
      stateCode: string | null;
      gstinEncrypted: string | null;
    }> = [];
    for (let i = 0; i < partyIds.length; i += CHUNK_SIZE) {
      const chunk = partyIds.slice(i, i + CHUNK_SIZE);
      const rows = await db
        .select({
          id: coreParties.id,
          name: coreParties.name,
          stateCode: coreParties.stateCode,
          gstinEncrypted: coreParties.gstinEncrypted,
        })
        .from(coreParties)
        .where(and(eq(coreParties.tenantId, ctx.tenantId), inArray(coreParties.id, chunk)));
      partyRows.push(...rows);
    }

    const partyMap = new Map(partyRows.map((p) => [p.id, p]));
    const linesByInv = new Map<string, typeof lineRows>();
    for (const l of lineRows) {
      const list = linesByInv.get(l.invoiceId) ?? [];
      list.push(l);
      linesByInv.set(l.invoiceId, list);
    }

    // Fail closed if GSTIN decryption fails — never silently misclassify B2B as B2CS
    const decryptedSupplierGstin = profile?.gstinEncrypted
      ? await decryptFieldForTenant(profile.gstinEncrypted, {
          tenantId: ctx.tenantId,
          tableName: "tenant_profiles",
          recordId: ctx.tenantId,
          columnName: "gstin_encrypted",
        })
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
      });
      decryptedPartyGstins.set(p.id, val);
    }

    const report = buildGstr1Report({
      period: rawMonth,
      supplierGstin: decryptedSupplierGstin,
      supplierStateCode: profile?.stateCode ?? null,
      initialSkippedCount: Number(skippedRow?.value ?? 0),
      invoices: invRows.map((inv) => {
        const party = partyMap.get(inv.partyId);
        return {
          invoiceNumber: inv.invoiceNumber,
          invoiceType: inv.invoiceType,
          taxMode: inv.taxMode,
          status: inv.status,
          issueDateIso: todayIsoIst(inv.finalizedAt ?? inv.issueDate),
          partyName: party?.name ?? "Customer",
          partyGstin: decryptedPartyGstins.get(inv.partyId) ?? null,
          // Prefer immutable invoice snapshot over live party stateCode
          partyStateCode: inv.placeOfSupplyStateCode ?? party?.stateCode ?? null,
          subtotal: inv.subtotal,
          discountTotal: inv.discountTotal,
          roundOff: inv.roundOff,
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
        excludedPattiOrNonGst: report.summary.excludedPattiOrNonGst,
        warningsCount: report.warnings.length,
      },
    });

    const commonHeaders = {
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store, private",
      "X-OBAF-GSTR1-Included": String(report.summary.includedInvoices),
      "X-OBAF-GSTR1-Warnings": String(report.warnings.length),
    };

    if (format === "csv") {
      return new NextResponse(gstr1ToCsv(report), {
        headers: {
          ...commonHeaders,
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="gstr1-${rawMonth}.csv"`,
        },
      });
    }

    return new NextResponse(JSON.stringify(report, null, 2), {
      headers: {
        ...commonHeaders,
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="gstr1-${rawMonth}.json"`,
      },
    });
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof ObafGuardError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    logger.error({ err }, "GSTR-1 export failed");
    return NextResponse.json({ error: "Failed to build GSTR-1 export (check encrypted GSTIN integrity)." }, { status: 500 });
  }
}
