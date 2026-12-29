import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { modGateEntries } from "@/db/schema";
import { requireModule } from "@/core/security/guard";
import { formatDateTime } from "@/lib/utils";
import { GateWorkspace } from "@/modules/verticals/components/gate-workspace";

export default async function GatePage() {
  const { ctx, blueprint } = await requireModule("warehouse_gate");
  const cfg = (blueprint.moduleConfigs.warehouse_gate ?? {}) as Record<string, unknown>;
  const rows = await db
    .select()
    .from(modGateEntries)
    .where(eq(modGateEntries.tenantId, ctx.tenantId))
    .orderBy(desc(modGateEntries.gateInAt))
    .limit(100);

  return (
    <GateWorkspace
      defaultFreeHours={Number(cfg.defaultFreeHours ?? 4)}
      defaultDetentionRate={Number(cfg.defaultDetentionRate ?? 250)}
      entries={rows.map((r) => ({
        id: r.id,
        passNumber: r.passNumber,
        vehicleNumber: r.vehicleNumber,
        transporterName: r.transporterName,
        driverPhone: r.driverPhone,
        purpose: r.purpose,
        dockNumber: r.dockNumber,
        freeHours: r.freeHours,
        detentionRatePerHr: r.detentionRatePerHr,
        gateInAt: formatDateTime(r.gateInAt),
        gateOutAt: r.gateOutAt ? formatDateTime(r.gateOutAt) : null,
        tatMinutes: r.tatMinutes,
        detentionAmount: r.detentionAmount,
        status: r.status,
        notes: r.notes,
      }))}
    />
  );
}
