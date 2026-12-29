import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { modJewelKarigarTxns, modJewelSchemes } from "@/db/schema";
import { requireModule } from "@/core/security/guard";
import { formatDateShort } from "@/lib/utils";
import { JewelleryWorkspace } from "@/modules/verticals/components/jewellery-workspace";

export default async function JewelleryPage() {
  const { ctx, blueprint } = await requireModule("jewellery_ledger");
  const cfg = (blueprint.moduleConfigs.jewellery_ledger ?? {}) as Record<string, unknown>;
  const [txns, schemes, balanceRows] = await Promise.all([
    db.select().from(modJewelKarigarTxns).where(eq(modJewelKarigarTxns.tenantId, ctx.tenantId)).orderBy(desc(modJewelKarigarTxns.createdAt)).limit(100),
    db.select().from(modJewelSchemes).where(eq(modJewelSchemes.tenantId, ctx.tenantId)).orderBy(desc(modJewelSchemes.createdAt)).limit(100),
    // Aggregate ALL tenant rows in SQL so live Karigar balances are never truncated by display limit(100)
    db
      .select({
        karigarKey: sql<string>`LOWER(TRIM(${modJewelKarigarTxns.karigarName}))`,
        karigarName: sql<string>`MIN(TRIM(${modJewelKarigarTxns.karigarName}))`,
        metal: modJewelKarigarTxns.metal,
        netFineG: sql<string>`COALESCE(SUM(CASE WHEN ${modJewelKarigarTxns.txnType} = 'ISSUE' THEN ${modJewelKarigarTxns.fineWeightG} ELSE -${modJewelKarigarTxns.fineWeightG} END), '0.0000')`,
      })
      .from(modJewelKarigarTxns)
      .where(eq(modJewelKarigarTxns.tenantId, ctx.tenantId))
      .groupBy(sql`LOWER(TRIM(${modJewelKarigarTxns.karigarName}))`, modJewelKarigarTxns.metal),
  ]);

  return (
    <JewelleryWorkspace
      defaultGoldPurityPct={Number(cfg.defaultGoldPurityPct ?? 91.6)}
      serverBalances={balanceRows.map((b) => ({
        karigarName: b.karigarName,
        metal: b.metal,
        netFineG: String(b.netFineG ?? "0.0000"),
      }))}
      txns={txns.map((t) => ({
        id: t.id,
        karigarName: t.karigarName,
        metal: t.metal,
        txnType: t.txnType,
        grossWeightG: t.grossWeightG,
        purityPct: t.purityPct,
        fineWeightG: t.fineWeightG,
        makingCharge: t.makingCharge,
        notes: t.notes,
        createdAt: formatDateShort(t.createdAt),
      }))}
      schemes={schemes.map((s) => ({
        id: s.id,
        passbookNo: s.passbookNo,
        customerName: s.customerName,
        customerPhone: s.customerPhone,
        monthlyAmount: s.monthlyAmount,
        tenureMonths: s.tenureMonths,
        paidMonths: s.paidMonths,
        totalCollected: s.totalCollected,
        status: s.status,
      }))}
    />
  );
}
