import { asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  coreParties,
  coreWebhookDeliveries,
  coreWebhooks,
  modPortalAccessLinks,
  tenantCustomFields,
  tenantDomains,
  tenantQuotas,
  user as userTable,
} from "@/db/schema";

/**
 * Server-only governance data query (intentionally NOT inside a `"use server"` file
 * so it cannot be invoked directly as an unauthenticated Server Action).
 */
export async function listTenantGovernanceData(tenantId: string) {
  const [customFields, webhooks, deliveries, domains, quotaRows, parties, portalLinks] = await Promise.all([
    db
      .select()
      .from(tenantCustomFields)
      .where(eq(tenantCustomFields.tenantId, tenantId))
      .orderBy(asc(tenantCustomFields.entityType), asc(tenantCustomFields.fieldKey)),
    db
      .select({
        id: coreWebhooks.id,
        name: coreWebhooks.name,
        url: coreWebhooks.url,
        eventsJson: coreWebhooks.eventsJson,
        active: coreWebhooks.active,
        createdAt: coreWebhooks.createdAt,
      })
      .from(coreWebhooks)
      .where(eq(coreWebhooks.tenantId, tenantId))
      .orderBy(desc(coreWebhooks.createdAt)),
    db
      .select({
        id: coreWebhookDeliveries.id,
        webhookId: coreWebhookDeliveries.webhookId,
        eventType: coreWebhookDeliveries.eventType,
        status: coreWebhookDeliveries.status,
        statusCode: coreWebhookDeliveries.statusCode,
        error: coreWebhookDeliveries.error,
        createdAt: coreWebhookDeliveries.createdAt,
      })
      .from(coreWebhookDeliveries)
      .where(eq(coreWebhookDeliveries.tenantId, tenantId))
      .orderBy(desc(coreWebhookDeliveries.createdAt))
      .limit(20),
    db
      .select()
      .from(tenantDomains)
      .where(eq(tenantDomains.tenantId, tenantId))
      .orderBy(asc(tenantDomains.domain)),
    db.select().from(tenantQuotas).where(eq(tenantQuotas.tenantId, tenantId)).limit(1),
    db
      .select({ id: coreParties.id, name: coreParties.name })
      .from(coreParties)
      .where(eq(coreParties.tenantId, tenantId))
      .orderBy(asc(coreParties.name))
      .limit(200),
    db
      .select({
        id: modPortalAccessLinks.id,
        displayName: modPortalAccessLinks.displayName,
        partyId: modPortalAccessLinks.partyId,
        canViewBilling: modPortalAccessLinks.canViewBilling,
        canViewInventory: modPortalAccessLinks.canViewInventory,
        canViewUnits: modPortalAccessLinks.canViewUnits,
        canViewLogistics: modPortalAccessLinks.canViewLogistics,
        active: modPortalAccessLinks.active,
        userId: modPortalAccessLinks.userId,
        userEmail: userTable.email,
      })
      .from(modPortalAccessLinks)
      .leftJoin(userTable, eq(modPortalAccessLinks.userId, userTable.id))
      .where(eq(modPortalAccessLinks.tenantId, tenantId))
      .orderBy(asc(modPortalAccessLinks.displayName))
      .limit(100),
  ]);

  const partyNameMap = new Map(parties.map((p) => [p.id, p.name]));

  return {
    customFields,
    webhooks,
    deliveries,
    domains,
    parties,
    portalLinks: portalLinks.map((pl) => ({
      id: pl.id,
      displayName: pl.displayName,
      email: pl.userEmail ?? "—",
      partyName: partyNameMap.get(pl.partyId) ?? "Party",
      canViewBilling: pl.canViewBilling,
      canViewInventory: pl.canViewInventory,
      canViewUnits: pl.canViewUnits,
      canViewLogistics: pl.canViewLogistics,
      active: pl.active,
    })),
    quotas: quotaRows[0] ?? {
      maxUsers: 25,
      maxBranches: 5,
      maxMonthlyInvoices: 2000,
      maxStorageMb: 1024,
    },
  };
}
