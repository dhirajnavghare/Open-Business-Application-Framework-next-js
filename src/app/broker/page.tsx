import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { coreParties, modBrokerLoads, modFleetTrips } from "@/db/schema";
import { hasRolePermission, requireModule } from "@/core/security/guard";
import { formatDateShort } from "@/lib/utils";
import { BrokerWorkspace } from "@/modules/verticals/components/broker-workspace";

export default async function BrokerPage() {
  const { ctx, blueprint } = await requireModule("vertical_dalali");
  const cfg = (blueprint.moduleConfigs.vertical_dalali ?? {}) as Record<string, unknown>;
  const [loads, trips, parties] = await Promise.all([
    db.select().from(modBrokerLoads).where(eq(modBrokerLoads.tenantId, ctx.tenantId)).orderBy(desc(modBrokerLoads.createdAt)).limit(100),
    db.select().from(modFleetTrips).where(eq(modFleetTrips.tenantId, ctx.tenantId)).orderBy(desc(modFleetTrips.createdAt)).limit(100),
    db.select({ id: coreParties.id, name: coreParties.name }).from(coreParties).where(eq(coreParties.tenantId, ctx.tenantId)).limit(250),
  ]);
  const partyNames = new Map(parties.map((p) => [p.id, p.name]));

  return (
    <BrokerWorkspace
      defaultDalaliPct={Number(cfg.defaultDalaliPct ?? 2)}
      canFinalize={hasRolePermission(ctx.tenantRole, "finalize")}
      parties={parties}
      loads={loads.map((l) => ({
        id: l.id,
        slipNumber: l.slipNumber,
        truckNumber: l.truckNumber,
        ownerName: l.ownerPartyId ? (partyNames.get(l.ownerPartyId) ?? null) : null,
        originCity: l.originCity,
        destinationCity: l.destinationCity,
        grossFreight: l.grossFreight,
        advancePaid: l.advancePaid,
        dieselDeduction: l.dieselDeduction,
        dalaliPct: l.dalaliPct,
        dalaliAmount: l.dalaliAmount,
        balancePayable: l.balancePayable,
        status: l.status,
        createdAt: formatDateShort(l.createdAt),
      }))}
      trips={trips.map((t) => ({
        id: t.id,
        tripNumber: t.tripNumber,
        vehicleNumber: t.vehicleNumber,
        routeLabel: t.routeLabel,
        vendorName: t.vendorPartyId ? (partyNames.get(t.vendorPartyId) ?? null) : null,
        revenueAmount: t.revenueAmount,
        vendorHireCost: t.vendorHireCost,
        fuelCost: t.fuelCost,
        tollCost: t.tollCost,
        otherCost: t.otherCost,
        netProfit: t.netProfit,
        reconciled: t.reconciled,
        createdAt: formatDateShort(t.createdAt),
      }))}
    />
  );
}
