import { and, eq, inArray } from "drizzle-orm";
import { modRecoveryOutbox } from "@/db/schema";
import { registerHook } from "@/core/hooks/registry";
import { modBillingInvoices } from "@/db/schema";
import { compareMoney } from "@/lib/decimal";

/**
 * Registers the `payment.recorded` listener declared in MODULE_MANIFESTS.whatsapp_recovery.
 * Automatically cancels any still-QUEUED reminder for an invoice once it is fully PAID,
 * preventing staff from sending payment demands for already-settled bills.
 */
export function initWhatsAppRecoveryHooks() {
  registerHook("payment.recorded", "whatsapp_recovery", "recovery:cancel-queued-on-paid", async (payload, tx) => {
    const [inv] = await tx
      .select({ status: modBillingInvoices.status, grandTotal: modBillingInvoices.grandTotal, paidAmount: modBillingInvoices.paidAmount })
      .from(modBillingInvoices)
      .where(and(eq(modBillingInvoices.id, payload.invoiceId), eq(modBillingInvoices.tenantId, payload.tenantId)))
      .limit(1);

    const settled =
      inv?.status === "PAID" ||
      (inv ? compareMoney(inv.paidAmount, inv.grandTotal) >= 0 : false);
    if (!settled) return;

    await tx
      .update(modRecoveryOutbox)
      .set({ status: "CANCELLED", error: "Auto-cancelled: invoice paid" })
      .where(
        and(
          eq(modRecoveryOutbox.tenantId, payload.tenantId),
          eq(modRecoveryOutbox.refId, payload.invoiceId),
          inArray(modRecoveryOutbox.status, ["QUEUED"]),
        ),
      );
  });
}
