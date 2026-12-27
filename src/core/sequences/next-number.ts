import nodeCrypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { DbOrTx } from "@/db";
import { tenantNumberSeries } from "@/db/schema";
import { getIndianFinancialYear } from "@/lib/utils";

const DEFAULT_PREFIXES: Record<string, string> = {
  INVOICE: "INV",
  PATTI: "PAT",
  PAYMENT: "PAY",
  LR: "LR",
  MANIFEST: "MNF",
  GRN: "GRN",
  BOOKING: "BKG",
};

/**
 * Atomic, gap-free sequential document numbering using InnoDB `SELECT ... FOR UPDATE`.
 * Portable across BOTH MariaDB 10.11+ InnoDB and MySQL 8.4 LTS InnoDB.
 */
export async function getNextDocumentNumber(
  tenantId: string,
  seriesKey: string,
  tx: DbOrTx,
  options?: { prefix?: string; padding?: number; financialYear?: string },
): Promise<string> {
  const fy = options?.financialYear ?? getIndianFinancialYear();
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

  const series = rows[0];
  if (!series) {
    const prefix = options?.prefix ?? DEFAULT_PREFIXES[seriesKey] ?? seriesKey.slice(0, 3).toUpperCase();
    const padding = options?.padding ?? 4;
    const id = nodeCrypto.randomUUID();
    await tx.insert(tenantNumberSeries).values({
      id,
      tenantId,
      seriesKey,
      prefix,
      financialYear: fy,
      nextNumber: 2,
      padding,
      suffix: "",
    });
    return `${prefix}/${fy}/${String(1).padStart(padding, "0")}`;
  }

  const currentNo = series.nextNumber;
  await tx
    .update(tenantNumberSeries)
    .set({ nextNumber: currentNo + 1, updatedAt: new Date() })
    .where(eq(tenantNumberSeries.id, series.id));

  const padded = String(currentNo).padStart(series.padding, "0");
  return `${series.prefix}/${series.financialYear}/${padded}${series.suffix}`;
}
