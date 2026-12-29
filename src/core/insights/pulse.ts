import { and, asc, count, eq, gte, inArray, isNotNull, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  modBillingInvoices,
  modBillingPayments,
  modInventoryBatches,
  modLogisticsLrs,
  modUnitsBookings,
  tenantModules,
} from "@/db/schema";
import type { ModuleKey } from "@/core/config/modules";
import { addMoney, compareMoney, parseScaled, subMoney } from "@/lib/decimal";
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
 * Accepts optional `collected30dOverride` when payments are queried by `paymentDate`.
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
  collected30dOverride?: string,
): Omit<WorkspacePulse, "alerts"> {
  const todayIso = todayIsoIst(now);
  const todayDay = istDayNumber(todayIso);
  const thirtyDaysAgoDay = todayDay - 30;

  let billed30d = "0.00";
  let collected30d = collected30dOverride ?? "0.00";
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
    if (issueDay >= thirtyDaysAgoDay && issueDay <= todayDay) {
      billed30d = addMoney(billed30d, inv.grandTotal);
      if (collected30dOverride === undefined) {
        collected30d = addMoney(collected30d, inv.paidAmount);
      }
    }

    const bal = subMoney(inv.grandTotal, inv.paidAmount);
    if (compareMoney(bal, "0.00") <= 0) continue;

    outstandingTotal = addMoney(outstandingTotal, bal);
    const dueIso = todayIsoIst(new Date(inv.dueDate ?? inv.issueDate));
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

  const billedPaise = parseScaled(billed30d, 2);
  const collectedPaise = parseScaled(collected30d, 2);
  const collectionRatePct =
    billedPaise > 0n
      ? Number(((collectedPaise * 100n + billedPaise / 2n) / billedPaise > 100n
          ? 100n
          : (collectedPaise * 100n + billedPaise / 2n) / billedPaise))
      : 0;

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
 * Uses SQL aggregates + exact BigInt aging across ALL open invoices (zero silent 500-row truncation).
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

  const now = new Date();
  const todayIso = todayIsoIst(now);
  const start30dUtc = new Date(
    new Date(`${todayIso}T00:00:00+05:30`).getTime() - 30 * 86_400_000,
  );
  const endTodayUtc = new Date(
    new Date(`${todayIso}T00:00:00+05:30`).getTime() + 86_400_000,
  );

  // Resolve tenant inventory expiryAlertDays (default 60)
  let expiryAlertDays = 60;
  if (hasInventory) {
    const [invMod] = await db
      .select({ configJson: tenantModules.configJson })
      .from(tenantModules)
      .where(and(eq(tenantModules.tenantId, tenantId), eq(tenantModules.moduleKey, "inventory")))
      .limit(1);
    const cfg = (invMod?.configJson ?? {}) as { expiryAlertDays?: unknown };
    if (typeof cfg.expiryAlertDays === "number" && Number.isFinite(cfg.expiryAlertDays)) {
      expiryAlertDays = Math.max(1, Math.min(365, Math.floor(cfg.expiryAlertDays)));
    }
  }
  const expiryCutoffUtc = new Date(endTodayUtc.getTime() + expiryAlertDays * 86_400_000);

  const [
    billed30dRow,
    collected30dRow,
    draftCountRow,
    openInvoices,
    expiringCountRow,
    pendingLrCountRow,
    heldUnitsCountRow,
  ] = await Promise.all([
    hasBilling
      ? db
          .select({ total: sql<string>`COALESCE(SUM(${modBillingInvoices.grandTotal}), '0.00')` })
          .from(modBillingInvoices)
          .where(
            and(
              eq(modBillingInvoices.tenantId, tenantId),
              ne(modBillingInvoices.status, "DRAFT"),
              ne(modBillingInvoices.status, "CANCELLED"),
              gte(modBillingInvoices.issueDate, start30dUtc),
              lt(modBillingInvoices.issueDate, endTodayUtc),
            ),
          )
          .then((r) => r[0])
      : Promise.resolve({ total: "0.00" }),
    hasBilling
      ? db
          .select({ total: sql<string>`COALESCE(SUM(${modBillingPayments.amount}), '0.00')` })
          .from(modBillingPayments)
          .where(
            and(
              eq(modBillingPayments.tenantId, tenantId),
              gte(modBillingPayments.paymentDate, start30dUtc),
              lt(modBillingPayments.paymentDate, endTodayUtc),
            ),
          )
          .then((r) => r[0])
      : Promise.resolve({ total: "0.00" }),
    hasBilling
      ? db
          .select({ value: count() })
          .from(modBillingInvoices)
          .where(and(eq(modBillingInvoices.tenantId, tenantId), eq(modBillingInvoices.status, "DRAFT")))
          .then((r) => r[0])
      : Promise.resolve({ value: 0 }),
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
          .where(
            and(
              eq(modBillingInvoices.tenantId, tenantId),
              inArray(modBillingInvoices.status, ["FINALIZED", "PARTIAL"]),
            ),
          )
          .orderBy(asc(modBillingInvoices.dueDate), asc(modBillingInvoices.id))
      : Promise.resolve([]),
    hasInventory
      ? db
          .select({ value: count() })
          .from(modInventoryBatches)
          .where(
            and(
              eq(modInventoryBatches.tenantId, tenantId),
              isNotNull(modInventoryBatches.expiryDate),
              lte(modInventoryBatches.expiryDate, expiryCutoffUtc),
              sql`(${modInventoryBatches.qtyAvailable} - ${modInventoryBatches.qtyReserved}) >= 0.0001`,
            ),
          )
          .then((r) => r[0])
      : Promise.resolve({ value: 0 }),
    hasLogistics
      ? db
          .select({ value: count() })
          .from(modLogisticsLrs)
          .where(
            and(
              eq(modLogisticsLrs.tenantId, tenantId),
              inArray(modLogisticsLrs.status, ["BOOKED", "LOADED", "IN_TRANSIT", "DELIVERED"]),
            ),
          )
          .then((r) => r[0])
      : Promise.resolve({ value: 0 }),
    hasUnits
      ? db
          .select({ value: count() })
          .from(modUnitsBookings)
          .where(
            and(
              eq(modUnitsBookings.tenantId, tenantId),
              eq(modUnitsBookings.status, "HELD"),
              or(isNull(modUnitsBookings.holdExpiresAt), gte(modUnitsBookings.holdExpiresAt, now)),
            ),
          )
          .then((r) => r[0])
      : Promise.resolve({ value: 0 }),
  ]);

  const billed30d = String(billed30dRow?.total ?? "0.00");
  const collected30d = String(collected30dRow?.total ?? "0.00");
  const basePulse = computeReceivablesPulse(openInvoices, now, collected30d);

  const billedPaise = parseScaled(billed30d, 2);
  const collectedPaise = parseScaled(collected30d, 2);
  const collectionRatePct =
    billedPaise > 0n
      ? Number(
          (collectedPaise * 100n + billedPaise / 2n) / billedPaise > 100n
            ? 100n
            : (collectedPaise * 100n + billedPaise / 2n) / billedPaise,
        )
      : 0;

  const draftCount = Number(draftCountRow?.value ?? 0);
  const expiringCount = Number(expiringCountRow?.value ?? 0);
  const pendingLrCount = Number(pendingLrCountRow?.value ?? 0);
  const heldUnitsCount = Number(heldUnitsCountRow?.value ?? 0);

  if (basePulse.overdueCount > 0) {
    alerts.push({
      id: "overdue-bills",
      tone: "danger",
      title: `${basePulse.overdueCount} overdue bill${basePulse.overdueCount === 1 ? "" : "s"} awaiting payment`,
      detail: "Send polite reminders in English, Marathi, or Hindi with one-tap payment links.",
      href: enabledModules.includes("whatsapp_recovery") ? "/recovery" : "/billing",
      actionLabel: enabledModules.includes("whatsapp_recovery") ? "Open Recovery" : "Open Billing",
    });
  }
  if (expiringCount > 0) {
    alerts.push({
      id: "expiring-stock",
      tone: "warning",
      title: `${expiringCount} batch${expiringCount === 1 ? "" : "es"} expiring within ${expiryAlertDays} days`,
      detail: "Oldest-expiry batches dispatch first (FEFO) when finalizing bills.",
      href: "/inventory",
      actionLabel: "Review Stock",
    });
  }
  if (pendingLrCount > 0) {
    alerts.push({
      id: "pending-pods",
      tone: "info",
      title: `${pendingLrCount} LR${pendingLrCount === 1 ? "" : "s"} awaiting delivery proof`,
      detail: "Confirm POD once received to unlock TBB freight invoice drafts.",
      href: "/logistics",
      actionLabel: "Open Dispatch",
    });
  }
  if (heldUnitsCount > 0) {
    alerts.push({
      id: "held-units",
      tone: "warning",
      title: `${heldUnitsCount} active unit hold${heldUnitsCount === 1 ? "" : "s"} waiting for confirmation`,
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
    ...basePulse,
    billed30d,
    collected30d,
    collectionRatePct,
    alerts,
  };
}
