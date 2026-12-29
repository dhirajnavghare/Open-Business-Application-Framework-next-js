import nodeCrypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { DbOrTx } from "@/db";
import { tenantNumberSeries, tenants } from "@/db/schema";
import { getIndianFinancialYear } from "@/lib/utils";

const DEFAULT_PREFIXES: Record<string, string> = {
  INVOICE: "INV",
  FREIGHT_INVOICE: "FRT",
  PATTI: "PAT",
  PAYMENT: "PAY",
  LR: "LR",
  MANIFEST: "MNF",
  GRN: "GRN",
  DSP: "DSP",
  BOOKING: "BKG",
};

/**
 * Atomic, gap-free sequential document numbering using canonical parent `tenants` row locking
 * + InnoDB `SELECT ... FOR UPDATE`. Eliminates `INSERT IGNORE` S->X lock-upgrade and first-row
 * gap-lock deadlocks under high concurrency on both MariaDB 10.11+ and MySQL 8.4 LTS.
 */
export async function getNextDocumentNumber(
  tenantId: string,
  seriesKey: string,
  tx: DbOrTx,
  options?: { prefix?: string; padding?: number; financialYear?: string },
): Promise<string> {
  const fy = options?.financialYear ?? getIndianFinancialYear();
  const prefix = options?.prefix ?? DEFAULT_PREFIXES[seriesKey] ?? seriesKey.slice(0, 3).toUpperCase();
  const padding = options?.padding ?? 4;

  // Lock parent tenant row first to serialize first-row creation without S->X deadlocks.
  const [tenantRow] = await tx
    .select({ id: tenants.id })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1)
    .for("update");
  if (!tenantRow) {
    throw new Error(`Tenant ${tenantId} not found for document sequence ${seriesKey}/${fy}`);
  }

  const rows = await tx
    .select()
    .from(tenantNumberSeries)
    .where(
      and(
        eq(tenantNumberSeries.tenantId, tenantId),
        eq(tenantNumberSeries.seriesKey, seriesKey),
        eq(tenantNumberSeries.financialYear, fy),
      ),
    )
    .limit(1)
    .for("update");

  let series = rows[0];
  let currentNo: number;
  if (!series) {
    currentNo = 1;
    const newId = nodeCrypto.randomUUID();
    await tx.insert(tenantNumberSeries).values({
      id: newId,
      tenantId,
      seriesKey,
      prefix,
      financialYear: fy,
      nextNumber: 2,
      padding,
      suffix: "",
    });
    series = {
      id: newId,
      tenantId,
      seriesKey,
      prefix,
      financialYear: fy,
      nextNumber: 2,
      padding,
      suffix: "",
      updatedAt: new Date(),
    };
  } else {
    currentNo = series.nextNumber;
    await tx
      .update(tenantNumberSeries)
      .set({ nextNumber: currentNo + 1, updatedAt: new Date() })
      .where(eq(tenantNumberSeries.id, series.id));
  }

  const padded = String(currentNo).padStart(series.padding, "0");
  return `${series.prefix}/${series.financialYear}/${padded}${series.suffix}`;
}
