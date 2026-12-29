import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { modMillRuns } from "@/db/schema";
import { hasRolePermission, requireModule } from "@/core/security/guard";
import { formatDateShort } from "@/lib/utils";
import { MillWorkspace } from "@/modules/verticals/components/mill-workspace";

export default async function MillPage() {
  const { ctx, blueprint } = await requireModule("agro_mill");
  const cfg = (blueprint.moduleConfigs.agro_mill ?? {}) as Record<string, unknown>;
  const rows = await db
    .select()
    .from(modMillRuns)
    .where(eq(modMillRuns.tenantId, ctx.tenantId))
    .orderBy(desc(modMillRuns.createdAt))
    .limit(100);

  return (
    <MillWorkspace
      minTargetYieldPct={Number(cfg.minTargetYieldPct ?? 70)}
      tokenPrefix={typeof cfg.integrationTokenPrefix === "string" ? cfg.integrationTokenPrefix : null}
      canManageKey={hasRolePermission(ctx.tenantRole, "admin")}
      runs={rows.map((r) => ({
        id: r.id,
        runNumber: r.runNumber,
        commodity: r.commodity,
        weighbridgeTicket: r.weighbridgeTicket,
        source: r.source,
        inputWeightKg: r.inputWeightKg,
        outputWeightKg: r.outputWeightKg,
        byproductWeightKg: r.byproductWeightKg,
        lossWeightKg: r.lossWeightKg,
        yieldPct: r.yieldPct,
        notes: r.notes,
        createdAt: formatDateShort(r.createdAt),
      }))}
    />
  );
}
