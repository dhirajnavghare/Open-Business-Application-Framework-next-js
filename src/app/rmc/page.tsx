import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { coreParties, modRmcChalans } from "@/db/schema";
import { requireModule } from "@/core/security/guard";
import { formatDateShort, formatDateTime } from "@/lib/utils";
import { RmcWorkspace } from "@/modules/verticals/components/rmc-workspace";

export default async function RmcPage() {
  const { ctx, blueprint } = await requireModule("rmc_supply");
  const cfg = (blueprint.moduleConfigs.rmc_supply ?? {}) as Record<string, unknown>;
  const [rows, parties] = await Promise.all([
    db.select().from(modRmcChalans).where(eq(modRmcChalans.tenantId, ctx.tenantId)).orderBy(desc(modRmcChalans.createdAt)).limit(100),
    db.select({ id: coreParties.id, name: coreParties.name }).from(coreParties).where(eq(coreParties.tenantId, ctx.tenantId)).limit(250),
  ]);
  const partyNames = new Map(parties.map((p) => [p.id, p.name]));

  return (
    <RmcWorkspace
      defaultRatePerCum={Number(cfg.defaultRatePerCum ?? 4500)}
      parties={parties}
      chalans={rows.map((r) => ({
        id: r.id,
        chalanNumber: r.chalanNumber,
        partyName: r.partyId ? (partyNames.get(r.partyId) ?? null) : null,
        siteName: r.siteName,
        mixGrade: r.mixGrade,
        mixerVehicle: r.mixerVehicle,
        qtyCum: r.qtyCum,
        ratePerCum: r.ratePerCum,
        totalAmount: r.totalAmount,
        slumpMm: r.slumpMm,
        status: r.status,
        receivedBy: r.receivedBy,
        receivedAt: r.receivedAt ? formatDateTime(r.receivedAt) : null,
        createdAt: formatDateShort(r.createdAt),
      }))}
    />
  );
}
