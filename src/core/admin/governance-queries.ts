import { asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  coreWebhookDeliveries,
  coreWebhooks,
  tenantCustomFields,
  tenantDomains,
  tenantQuotas,
} from "@/db/schema";

/**
 * Server-only governance data query (intentionally NOT inside a `"use server"` file
 * so it cannot be invoked directly as an unauthenticated Server Action).
 */
export async function listTenantGovernanceData(tenantId: string) {
  const [customFields, webhooks, deliveries, domains, quotaRows] = await Promise.all([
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
  ]);

  return {
    customFields,
    webhooks,
    deliveries,
    domains,
    quotas: quotaRows[0] ?? {
      maxUsers: 25,
      maxBranches: 5,
      maxMonthlyInvoices: 2000,
      maxStorageMb: 1024,
    },
  };
}
