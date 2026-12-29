import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { modSolarProjects } from "@/db/schema";
import { requireModule } from "@/core/security/guard";
import { SolarWorkspace } from "@/modules/verticals/components/solar-workspace";

export default async function SolarPage() {
  const { ctx, blueprint } = await requireModule("solar_pipeline");
  const cfg = (blueprint.moduleConfigs.solar_pipeline ?? {}) as Record<string, unknown>;
  const rows = await db
    .select()
    .from(modSolarProjects)
    .where(eq(modSolarProjects.tenantId, ctx.tenantId))
    .orderBy(desc(modSolarProjects.createdAt))
    .limit(100);

  return (
    <SolarWorkspace
      amcCleaningCycleDays={Number(cfg.amcCleaningCycleDays ?? 30)}
      projects={rows.map((p) => ({
        id: p.id,
        projectCode: p.projectCode,
        ownerName: p.ownerName,
        ownerPhone: p.ownerPhone,
        city: p.city,
        capacityKw: p.capacityKw,
        discomConsumerNo: p.discomConsumerNo,
        netMeterRef: p.netMeterRef,
        projectValue: p.projectValue,
        subsidyAmount: p.subsidyAmount,
        stage: p.stage,
        nextCleaningDue: p.nextCleaningDue,
      }))}
    />
  );
}
