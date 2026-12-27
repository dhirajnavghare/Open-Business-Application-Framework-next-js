import { and, eq } from "drizzle-orm";
import type { DbOrTx } from "@/db";
import { tenantModules } from "@/db/schema";
import type { ModuleKey } from "@/core/config/modules";
import { ensureAllModuleHooksRegistered } from "./bootstrap";

export type HookEventMap = {
  "invoice.finalized": {
    tenantId: string;
    invoiceId: string;
    invoiceNumber: string;
    partyId: string;
    grandTotal: string;
    lines: Array<{
      itemId: string | null;
      batchId: string | null;
      godownId: string | null;
      qty: string;
      description: string;
    }>;
    actorUserId: string | null;
  };
  "payment.recorded": {
    tenantId: string;
    paymentId: string;
    paymentNumber: string;
    invoiceId: string;
    partyId: string;
    amount: string;
    actorUserId: string | null;
  };
  "pod.verified": {
    tenantId: string;
    lrId: string;
    lrNumber: string;
    consignorId: string;
    consigneeId: string;
    totalFreight: string;
    description: string;
    actorUserId: string | null;
  };
  "booking.confirmed": {
    tenantId: string;
    bookingId: string;
    bookingNumber: string;
    unitId: string;
    partyId: string;
    amount: string;
    actorUserId: string | null;
  };
  "document.dispatched": {
    tenantId: string;
    docType: string;
    docId: string;
    refNumber: string;
    partyId: string | null;
    actorUserId: string | null;
  };
};

export type HookEventName = keyof HookEventMap;

type HookHandler<E extends HookEventName> = {
  id: string;
  moduleKey: ModuleKey;
  handler: (payload: HookEventMap[E], tx: DbOrTx) => Promise<void>;
};

// Use globalThis singleton so Next.js HMR / multiple module imports share one registry.
type GlobalWithHooks = typeof globalThis & {
  __obafHookRegistry?: Map<HookEventName, Array<HookHandler<HookEventName>>>;
};

const g = globalThis as GlobalWithHooks;
const registry: Map<HookEventName, Array<HookHandler<HookEventName>>> =
  g.__obafHookRegistry ?? new Map();
g.__obafHookRegistry = registry;

export function registerHook<E extends HookEventName>(
  event: E,
  moduleKey: ModuleKey,
  id: string,
  handler: (payload: HookEventMap[E], tx: DbOrTx) => Promise<void>,
): void {
  const list = registry.get(event) ?? [];
  const filtered = list.filter((entry) => entry.id !== id);
  filtered.push({
    id,
    moduleKey,
    handler: handler as (payload: HookEventMap[HookEventName], tx: DbOrTx) => Promise<void>,
  });
  registry.set(event, filtered);
}

/**
 * Emits a typed domain event strictly inside the caller's InnoDB transaction.
 * Automatically skips any registered listener whose module is disabled (or expired)
 * for `payload.tenantId`.
 */
export async function emitHook<E extends HookEventName>(
  event: E,
  payload: HookEventMap[E],
  tx: DbOrTx,
): Promise<{ executed: string[]; skipped: string[] }> {
  ensureAllModuleHooksRegistered();
  const handlers = registry.get(event) ?? [];
  if (handlers.length === 0) {
    return { executed: [], skipped: [] };
  }

  const activeRows = await tx
    .select({
      moduleKey: tenantModules.moduleKey,
      expiresAt: tenantModules.expiresAt,
    })
    .from(tenantModules)
    .where(and(eq(tenantModules.tenantId, payload.tenantId), eq(tenantModules.enabled, true)));

  const now = Date.now();
  const enabledSet = new Set<string>();
  for (const row of activeRows) {
    if (row.expiresAt && new Date(row.expiresAt).getTime() < now) continue;
    enabledSet.add(row.moduleKey);
  }

  const executed: string[] = [];
  const skipped: string[] = [];

  for (const entry of handlers) {
    if (!enabledSet.has(entry.moduleKey)) {
      skipped.push(entry.id);
      continue;
    }
    await entry.handler(payload as HookEventMap[HookEventName], tx);
    executed.push(entry.id);
  }

  return { executed, skipped };
}
