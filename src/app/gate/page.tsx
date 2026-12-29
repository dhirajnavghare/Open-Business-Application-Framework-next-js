import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { modGateEntries } from "@/db/schema";
import { requireModule } from "@/core/security/guard";
import { formatDateTime } from "@/lib/utils";
import { GateWorkspace } from "@/modules/verticals/components/gate-workspace";

export default async function GatePage() {
  const { ctx, blueprint } = await requireModule("warehouse_gate");
  const cfg = (blueprint.moduleConfigs.warehouse_gate ?? {}) as Record<string, unknown>;
  // Always load ALL vehicles still INSIDE plus latest 100 EXITED passes so live trucks never disappear
  const [insideRows, exitedRows] = await Promise.all([
    db
      .select()
      .from(modGateEntries)
      .where(and(eq(modGateEntries.tenantId, ctx.tenantId), eq(modGateEntries.status, "INSIDE")))
      .orderBy(desc(modGateEntries.gateInAt)),
    db
      .select()
      .from(modGateEntries)
      .where(and(eq(modGateEntries.tenantId, ctx.tenantId), eq(modGateEntries.status, "EXITED")))
      .orderBy(desc(modGateEntries.gateInAt))
      .limit(100),
  ]);
  const rows = [...insideRows, ...exitedRows];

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
