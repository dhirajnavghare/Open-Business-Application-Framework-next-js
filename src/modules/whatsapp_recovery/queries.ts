import { and, asc, desc, eq, ne } from "drizzle-orm";
import { db, type DbOrTx } from "@/db";
import {
  coreParties,
  modBillingInvoices,
  modRecoveryOutbox,
  modRecoveryTemplates,
  tenantModules,
} from "@/db/schema";
import { compareMoney, subMoney } from "@/lib/decimal";
import { todayIsoIst } from "@/lib/date-utils";
import { classifyAgingBucket } from "./config";

function diffIstDays(fromIsoDate: Date | string, todayIst: string): number {
  const targetIst = todayIsoIst(new Date(fromIsoDate));
  return Math.round(
    (new Date(`${todayIst}T00:00:00Z`).getTime() - new Date(`${targetIst}T00:00:00Z`).getTime()) /
      86_400_000,
  );
}

export async function getRecoveryWorkspaceData(
  tenantId: string,
  conn: DbOrTx = db,
  options?: { openInvoiceLimit?: number | null },
) {
  const [billingMod] = await conn
    .select({ enabled: tenantModules.enabled })
    .from(tenantModules)
    .where(and(eq(tenantModules.tenantId, tenantId), eq(tenantModules.moduleKey, "billing")))
    .limit(1);

  const overdue: Array<{
    invoiceId: string;
    invoiceNumber: string;
    partyId: string;
    partyName: string;
    phone: string;
    amountDue: string;
    daysOverdue: number; // Negative values indicate due in future
    agingBucket: "DUE_SOON" | "0_7" | "8_15" | "16_30" | "30_PLUS";
  }> = [];

  if (billingMod?.enabled) {
    const baseQuery = conn
      .select({
        id: modBillingInvoices.id,
        invoiceNumber: modBillingInvoices.invoiceNumber,
        partyId: modBillingInvoices.partyId,
        partyName: coreParties.name,
        phone: coreParties.phone,
        grandTotal: modBillingInvoices.grandTotal,
        paidAmount: modBillingInvoices.paidAmount,
        dueDate: modBillingInvoices.dueDate,
        issueDate: modBillingInvoices.issueDate,
      })
      .from(modBillingInvoices)
      .innerJoin(
        coreParties,
        and(eq(modBillingInvoices.partyId, coreParties.id), eq(coreParties.tenantId, tenantId)),
      )
      .where(
        and(
          eq(modBillingInvoices.tenantId, tenantId),
          ne(modBillingInvoices.status, "PAID"),
          ne(modBillingInvoices.status, "CANCELLED"),
          ne(modBillingInvoices.status, "DRAFT"),
        ),
      )
      .orderBy(asc(modBillingInvoices.dueDate), asc(modBillingInvoices.id));

    const openInvoices =
      options?.openInvoiceLimit === null
        ? await baseQuery
        : await baseQuery.limit(options?.openInvoiceLimit ?? 500);

    const todayIst = todayIsoIst();
    for (const inv of openInvoices) {
      const due = subMoney(inv.grandTotal, inv.paidAmount);
      if (compareMoney(due, "0.00") <= 0) continue;
      const baseDate = inv.dueDate ?? inv.issueDate;
      const daysOverdue = diffIstDays(baseDate, todayIst);
      overdue.push({
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        partyId: inv.partyId,
        partyName: inv.partyName,
        phone: inv.phone ?? "",
        amountDue: due,
        daysOverdue,
        agingBucket: classifyAgingBucket(daysOverdue),
      });
    }
  }

  const outbox = await conn
    .select()
    .from(modRecoveryOutbox)
    .where(eq(modRecoveryOutbox.tenantId, tenantId))
    .orderBy(desc(modRecoveryOutbox.createdAt))
    .limit(50);

  const templates = await conn
    .select()
    .from(modRecoveryTemplates)
    .where(eq(modRecoveryTemplates.tenantId, tenantId));

  return { overdue, outbox, templates };
}
