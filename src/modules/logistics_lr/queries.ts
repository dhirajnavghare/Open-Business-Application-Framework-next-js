import { and, desc, eq } from "drizzle-orm";
import { db, type DbOrTx } from "@/db";
import {
  coreParties,
  modLogisticsLrs,
  modLogisticsManifests,
  modLogisticsPods,
  modLogisticsTripExpenses,
  modLogisticsVehicles,
} from "@/db/schema";

export async function getLogisticsWorkspaceData(tenantId: string, conn: DbOrTx = db) {
  const lrs = await conn
    .select()
    .from(modLogisticsLrs)
    .where(eq(modLogisticsLrs.tenantId, tenantId))
    .orderBy(desc(modLogisticsLrs.createdAt))
    .limit(60);

  const parties = await conn
    .select({ id: coreParties.id, name: coreParties.name, city: coreParties.city })
    .from(coreParties)
    .where(and(eq(coreParties.tenantId, tenantId), eq(coreParties.active, true)))
    .orderBy(coreParties.name);

  const partyMap = new Map(parties.map((p) => [p.id, p.name]));

  const vehicles = await conn
    .select()
    .from(modLogisticsVehicles)
    .where(eq(modLogisticsVehicles.tenantId, tenantId))
    .orderBy(modLogisticsVehicles.regNumber);

  const manifests = await conn
    .select()
    .from(modLogisticsManifests)
    .where(eq(modLogisticsManifests.tenantId, tenantId))
    .orderBy(desc(modLogisticsManifests.createdAt))
    .limit(30);

  const expenses = await conn
    .select()
    .from(modLogisticsTripExpenses)
    .where(eq(modLogisticsTripExpenses.tenantId, tenantId))
    .orderBy(desc(modLogisticsTripExpenses.expenseDate))
    .limit(40);

  const pods = await conn
    .select()
    .from(modLogisticsPods)
    .where(eq(modLogisticsPods.tenantId, tenantId))
    .orderBy(desc(modLogisticsPods.deliveredAt))
    .limit(40);

  return {
    lrs: lrs.map((lr) => ({
      ...lr,
      consignorName: partyMap.get(lr.consignorId) ?? "Consignor",
      consigneeName: partyMap.get(lr.consigneeId) ?? "Consignee",
    })),
    parties,
    vehicles,
    manifests,
    expenses,
    pods,
  };
}
