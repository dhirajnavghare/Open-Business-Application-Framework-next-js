import { and, eq, gte, inArray, isNotNull, lte } from "drizzle-orm";
import { db } from "@/db";
import {
  modBillingInvoices,
  modInventoryBatches,
  modLogisticsLrs,
  modUnitsBookings,
} from "@/db/schema";
import type { ModuleKey } from "@/core/config/modules";
import { addMoney, compareMoney, subMoney } from "@/lib/decimal";
import { todayIsoIst } from "@/lib/date-utils";

export type AgingBucketKey = "DUE_SOON" | "0_7" | "8_15" | "16_30" | "30_PLUS";

export type AgingBucket = {
  key: AgingBucketKey;
  label: string;
  count: number;
  amount: string;
};

export type AttentionItem = {
  id: string;
  tone: "danger" | "warning" | "info";
  title: string;
  detail: string;
  href: string;
  actionLabel: string;
};

export type WorkspacePulse = {
  billed30d: string;
  collected30d: string;
  outstandingTotal: string;
  collectionRatePct: number;
  overdueCount: number;
  buckets: AgingBucket[];
  alerts: AttentionItem[];
};

function istDayNumber(isoDate: string): number {
  const [y, m, d] = isoDate.split("-").map(Number);
  return Math.floor(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1) / 86_400_000);
}

/**
 * Pure deterministic aging-bucket calculator using IST calendar dates and exact BigInt math.
 */
export function computeReceivablesPulse(
  invoices: Array<{
    grandTotal: string;
    paidAmount: string;
    status: string;
    issueDate: Date | string;
    dueDate: Date | string | null;
  }>,
  now = new Date(),
): Omit<WorkspacePulse, "alerts"> {
  const todayIso = todayIsoIst(now);
  const todayDay = istDayNumber(todayIso);
  const thirtyDaysAgoDay = todayDay - 30;

  let billed30d = "0.00";
  let collected30d = "0.00";
  let outstandingTotal = "0.00";
  let overdueCount = 0;

  const bucketData: Record<AgingBucketKey, { count: number; amount: string }> = {
    DUE_SOON: { count: 0, amount: "0.00" },
    "0_7": { count: 0, amount: "0.00" },
    "8_15": { count: 0, amount: "0.00" },
    "16_30": { count: 0, amount: "0.00" },
    "30_PLUS": { count: 0, amount: "0.00" },
  };

  for (const inv of invoices) {
    if (inv.status === "DRAFT" || inv.status === "CANCELLED") continue;
    const issueDay = istDayNumber(todayIsoIst(new Date(inv.issueDate)));
    if (issueDay >= thirtyDaysAgoDay) {
      billed30d = addMoney(billed30d, inv.grandTotal);
      collected30d = addMoney(collected30d, inv.paidAmount);
    }

    const bal = subMoney(inv.grandTotal, inv.paidAmount);
    if (compareMoney(bal, "0.00") <= 0) continue;

    outstandingTotal = addMoney(outstandingTotal, bal);
    const dueIso = inv.dueDate ? todayIsoIst(new Date(inv.dueDate)) : todayIso;
    const daysOverdue = todayDay - istDayNumber(dueIso);

    let key: AgingBucketKey = "DUE_SOON";
    if (daysOverdue > 30) key = "30_PLUS";
    else if (daysOverdue > 15) key = "16_30";
    else if (daysOverdue > 7) key = "8_15";
    else if (daysOverdue > 0) key = "0_7";

    if (daysOverdue > 0) overdueCount++;
    bucketData[key].count++;
    bucketData[key].amount = addMoney(bucketData[key].amount, bal);
  }

  const billedNum = Number(billed30d);
  const collectedNum = Number(collected30d);
  const collectionRatePct =
    billedNum > 0 ? Math.min(100, Math.round((collectedNum / billedNum) * 100)) : 0;

  return {
    billed30d,
    collected30d,
    outstandingTotal,
    collectionRatePct,
    overdueCount,
    buckets: [
      { key: "DUE_SOON", label: "Not due yet", ...bucketData.DUE_SOON },
      { key: "0_7", label: "1–7 days late", ...bucketData["0_7"] },
      { key: "8_15", label: "8–15 days late", ...bucketData["8_15"] },
      { key: "16_30", label: "16–30 days late", ...bucketData["16_30"] },
      { key: "30_PLUS", label: "30+ days late", ...bucketData["30_PLUS"] },
    ],
  };
}

/**
 * Loads deterministic, tenant-scoped workspace pulse and actionable alerts.
 * Every query is strictly bounded and gated by enabled modules.
 */
export async function getWorkspacePulseData(
  tenantId: string,
  enabledModules: ModuleKey[],
): Promise<WorkspacePulse> {
  const alerts: AttentionItem[] = [];
  const hasBilling = enabledModules.includes("billing");
  const hasInventory = enabledModules.includes("inventory");
  const hasLogistics = enabledModules.includes("logistics_lr");
  const hasUnits = enabledModules.includes("booking_units");

  const [invRows, expiringBatches, pendingLrs, heldBookings] = await Promise.all([
    hasBilling
      ? db
          .select({
            status: modBillingInvoices.status,
            grandTotal: modBillingInvoices.grandTotal,
            paidAmount: modBillingInvoices.paidAmount,
            issueDate: modBillingInvoices.issueDate,
            dueDate: modBillingInvoices.dueDate,
          })
          .from(modBillingInvoices)
          .where(eq(modBillingInvoices.tenantId, tenantId))
          .limit(500)
      : Promise.resolve([]),
    hasInventory
      ? db
          .select({ id: modInventoryBatches.id })
          .from(modInventoryBatches)
          .where(
            and(
              eq(modInventoryBatches.tenantId, tenantId),
              isNotNull(modInventoryBatches.expiryDate),
              lte(modInventoryBatches.expiryDate, new Date(Date.now() + 30 * 86_400_000)),
              gte(modInventoryBatches.qtyAvailable, "0.0001"),
            ),
          )
          .limit(100)
      : Promise.resolve([]),
    hasLogistics
      ? db
          .select({ id: modLogisticsLrs.id })
          .from(modLogisticsLrs)
          .where(
            and(
              eq(modLogisticsLrs.tenantId, tenantId),
              inArray(modLogisticsLrs.status, ["BOOKED", "IN_TRANSIT"]),
            ),
          )
          .limit(100)
      : Promise.resolve([]),
    hasUnits
      ? db
          .select({ id: modUnitsBookings.id })
          .from(modUnitsBookings)
          .where(
            and(
              eq(modUnitsBookings.tenantId, tenantId),
              eq(modUnitsBookings.status, "HELD"),
            ),
          )
          .limit(100)
      : Promise.resolve([]),
  ]);

  const receivables = computeReceivablesPulse(invRows);
  const draftCount = invRows.filter((i) => i.status === "DRAFT").length;

  if (receivables.overdueCount > 0) {
    alerts.push({
      id: "overdue-bills",
      tone: "danger",
      title: `${receivables.overdueCount} overdue bill${receivables.overdueCount === 1 ? "" : "s"} awaiting payment`,
      detail: "Send polite reminders in English, Marathi, or Hindi with one-tap payment links.",
      href: enabledModules.includes("whatsapp_recovery") ? "/recovery" : "/billing",
      actionLabel: enabledModules.includes("whatsapp_recovery") ? "Open Recovery" : "Open Billing",
    });
  }
  if (expiringBatches.length > 0) {
    alerts.push({
      id: "expiring-stock",
      tone: "warning",
      title: `${expiringBatches.length}${expiringBatches.length >= 100 ? "+" : ""} batch${expiringBatches.length === 1 ? "" : "es"} expiring within 30 days`,
      detail: "Oldest-expiry batches dispatch first (FEFO) when finalizing bills.",
      href: "/inventory",
      actionLabel: "Review Stock",
    });
  }
  if (pendingLrs.length > 0) {
    alerts.push({
      id: "pending-pods",
      tone: "info",
      title: `${pendingLrs.length}${pendingLrs.length >= 100 ? "+" : ""} LR${pendingLrs.length === 1 ? "" : "s"} awaiting delivery proof`,
      detail: "Confirm POD once received to unlock TBB freight invoice drafts.",
      href: "/logistics",
      actionLabel: "Open Dispatch",
    });
  }
  if (heldBookings.length > 0) {
    alerts.push({
      id: "held-units",
      tone: "warning",
      title: `${heldBookings.length}${heldBookings.length >= 100 ? "+" : ""} unit hold${heldBookings.length === 1 ? "" : "s"} waiting for confirmation`,
      detail: "Confirm valid holds or release them so seats, rooms, or plots reopen.",
      href: "/units",
      actionLabel: "Open Map",
    });
  }
  if (draftCount > 0) {
    alerts.push({
      id: "draft-bills",
      tone: "info",
      title: `${draftCount} draft bill${draftCount === 1 ? "" : "s"} ready to finalize`,
      detail: "Finalize drafts to issue QR authenticity seals and deduct linked stock.",
      href: "/billing",
      actionLabel: "Review Drafts",
    });
  }

  return {
    ...receivables,
    alerts,
  };
}
