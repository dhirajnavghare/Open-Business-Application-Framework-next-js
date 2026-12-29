"use server";

import nodeCrypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { updateTag } from "next/cache";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  coreWebhooks,
  tenantCustomFields,
  tenantDomains,
  tenantModules,
  tenantProfiles,
  tenantQuotas,
  tenants,
} from "@/db/schema";
import { normalizeAndValidateDomain } from "@/core/config/hostname";
import { tenantConfigTag } from "@/core/config/tenant-blueprint";
import {
  encryptFieldForTenant,
  signCheckpointWithPlatform,
} from "@/core/crypto";
import { appendAuditLog } from "@/core/audit/chain";
import { requirePlatformAdminAction } from "@/core/security/guard";
import { validateOutboundWebhookUrl } from "@/core/security/ssrf";
import { dispatchTenantWebhooks } from "@/core/webhooks/dispatcher";
import { isDuplicateKeyError } from "@/lib/db-errors";

const uuidSchema = z.string().uuid();

// ---------- 1. Custom Fields Management ----------

const createCustomFieldSchema = z
  .object({
    tenantId: z.string().uuid(),
    entityType: z.enum(["party", "catalog_item", "invoice", "lr", "unit"]),
    fieldKey: z
      .string()
      .min(2)
      .max(64)
      .regex(/^[a-z][a-z0-9_]*$/, "Use lowercase letters, numbers, and underscores (start with a letter)."),
    label: z.string().min(2).max(120),
    fieldType: z.enum(["text", "number", "date", "select", "boolean"]),
    required: z.boolean().default(false),
    optionsCsv: z.string().max(1000).optional().default(""),
  })
  .strict();

export async function createCustomFieldAction(raw: unknown) {
  const admin = await requirePlatformAdminAction("custom-field-create");
  const input = createCustomFieldSchema.parse(raw);

  const options =
    input.fieldType === "select"
      ? input.optionsCsv
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 50)
      : null;

  if (input.fieldType === "select" && (!options || options.length === 0)) {
    throw new Error("Dropdown custom fields require at least one option (comma-separated).");
  }

  const id = nodeCrypto.randomUUID();
  try {
    await db.transaction(async (tx) => {
      await tx.insert(tenantCustomFields).values({
        id,
        tenantId: input.tenantId,
        entityType: input.entityType,
        fieldKey: input.fieldKey,
        label: input.label.trim(),
        fieldType: input.fieldType,
        required: input.required,
        optionsJson: options,
        sortOrder: 0,
        active: true,
      });
      await appendAuditLog(
        {
          tenantId: input.tenantId,
          actorUserId: admin.userId,
          actorRole: "platform_admin",
          action: "custom_field.created",
          resourceType: "tenant_custom_field",
          resourceId: id,
          ipAddress: admin.ipAddress,
          userAgent: admin.userAgent,
          payload: { entityType: input.entityType, fieldKey: input.fieldKey, fieldType: input.fieldType },
        },
        tx,
      );
    });
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw new Error(`Custom field "${input.fieldKey}" already exists for ${input.entityType}.`);
    }
    throw err;
  }

  revalidatePath(`/platform-admin/tenants/${input.tenantId}`);
  return { ok: true, id };
}

export async function deleteCustomFieldAction(raw: unknown) {
  const admin = await requirePlatformAdminAction("custom-field-delete");
  const { tenantId, id } = z.object({ tenantId: uuidSchema, id: uuidSchema }).strict().parse(raw);

  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: tenantCustomFields.id })
      .from(tenantCustomFields)
      .where(and(eq(tenantCustomFields.id, id), eq(tenantCustomFields.tenantId, tenantId)))
      .limit(1)
      .for("update");
    if (!existing) throw new Error("Custom field not found in this workspace.");

    await tx
      .delete(tenantCustomFields)
      .where(and(eq(tenantCustomFields.id, id), eq(tenantCustomFields.tenantId, tenantId)));
    await appendAuditLog(
      {
        tenantId,
        actorUserId: admin.userId,
        actorRole: "platform_admin",
        action: "custom_field.deleted",
        resourceType: "tenant_custom_field",
        resourceId: id,
        ipAddress: admin.ipAddress,
        userAgent: admin.userAgent,
      },
      tx,
    );
  });

  revalidatePath(`/platform-admin/tenants/${tenantId}`);
  return { ok: true };
}

// ---------- 2. Outbound Webhooks Management (SSRF-checked + DEK-encrypted secret) ----------

const createWebhookSchema = z
  .object({
    tenantId: z.string().uuid(),
    name: z.string().min(2).max(120),
    url: z.string().url().max(300),
    secret: z.string().min(12).max(200),
    events: z.array(z.string().min(1).max(64)).min(1).max(20),
  })
  .strict();

export async function createTenantWebhookAction(raw: unknown) {
  const admin = await requirePlatformAdminAction("webhook-create");
  const input = createWebhookSchema.parse(raw);

  const ssrf = await validateOutboundWebhookUrl(input.url);
  if (!ssrf.ok) {
    throw new Error(`Webhook URL blocked for safety: ${ssrf.reason}`);
  }

  const id = nodeCrypto.randomUUID();
  await db.transaction(async (tx) => {
    const secretEncrypted = await encryptFieldForTenant(
      input.secret,
      { tenantId: input.tenantId, tableName: "core_webhooks", recordId: id, columnName: "secret_encrypted" },
      tx,
    );
    if (!secretEncrypted) {
      throw new Error("Failed to encrypt webhook signing secret.");
    }
    await tx.insert(coreWebhooks).values({
      id,
      tenantId: input.tenantId,
      name: input.name.trim(),
      url: input.url.trim(),
      eventsJson: input.events,
      secretEncrypted,
      active: true,
    });
    await appendAuditLog(
      {
        tenantId: input.tenantId,
        actorUserId: admin.userId,
        actorRole: "platform_admin",
        action: "webhook.created",
        resourceType: "core_webhook",
        resourceId: id,
        ipAddress: admin.ipAddress,
        userAgent: admin.userAgent,
        payload: { name: input.name.trim(), url: input.url.trim(), events: input.events },
      },
      tx,
    );
  });

  revalidatePath(`/platform-admin/tenants/${input.tenantId}`);
  return { ok: true, id };
}

export async function toggleTenantWebhookAction(raw: unknown) {
  const admin = await requirePlatformAdminAction("webhook-toggle");
  const { tenantId, id, active } = z
    .object({ tenantId: uuidSchema, id: uuidSchema, active: z.boolean() })
    .strict()
    .parse(raw);

  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: coreWebhooks.id })
      .from(coreWebhooks)
      .where(and(eq(coreWebhooks.id, id), eq(coreWebhooks.tenantId, tenantId)))
      .limit(1)
      .for("update");
    if (!existing) throw new Error("Webhook not found in this workspace.");

    await tx
      .update(coreWebhooks)
      .set({ active })
      .where(and(eq(coreWebhooks.id, id), eq(coreWebhooks.tenantId, tenantId)));

    await appendAuditLog(
      {
        tenantId,
        actorUserId: admin.userId,
        actorRole: "platform_admin",
        action: active ? "webhook.enabled" : "webhook.disabled",
        resourceType: "core_webhook",
        resourceId: id,
        ipAddress: admin.ipAddress,
        userAgent: admin.userAgent,
      },
      tx,
    );
  });

  revalidatePath(`/platform-admin/tenants/${tenantId}`);
  return { ok: true };
}

export async function deleteTenantWebhookAction(raw: unknown) {
  const admin = await requirePlatformAdminAction("webhook-delete");
  const { tenantId, id } = z.object({ tenantId: uuidSchema, id: uuidSchema }).strict().parse(raw);

  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: coreWebhooks.id })
      .from(coreWebhooks)
      .where(and(eq(coreWebhooks.id, id), eq(coreWebhooks.tenantId, tenantId)))
      .limit(1)
      .for("update");
    if (!existing) throw new Error("Webhook not found in this workspace.");

    await tx
      .delete(coreWebhooks)
      .where(and(eq(coreWebhooks.id, id), eq(coreWebhooks.tenantId, tenantId)));

    await appendAuditLog(
      {
        tenantId,
        actorUserId: admin.userId,
        actorRole: "platform_admin",
        action: "webhook.deleted",
        resourceType: "core_webhook",
        resourceId: id,
        ipAddress: admin.ipAddress,
        userAgent: admin.userAgent,
      },
      tx,
    );
  });

  revalidatePath(`/platform-admin/tenants/${tenantId}`);
  return { ok: true };
}

export async function testTenantWebhookAction(rawTenantId: string) {
  const admin = await requirePlatformAdminAction("webhook-test");
  const tenantId = uuidSchema.parse(rawTenantId);

  const summary = await dispatchTenantWebhooks({
    tenantId,
    eventType: "webhook.test",
    payload: {
      triggeredBy: admin.userEmail,
      message: "OBAF quantum-safe webhook verification ping",
    },
  });

  revalidatePath(`/platform-admin/tenants/${tenantId}`);
  return { ok: true, ...summary };
}

// ---------- 3. Custom Domains Management ----------

export async function addTenantDomainAction(raw: unknown) {
  const admin = await requirePlatformAdminAction("domain-add");
  const { tenantId, domain } = z
    .object({ tenantId: uuidSchema, domain: z.string().min(3).max(253) })
    .strict()
    .parse(raw);

  const check = normalizeAndValidateDomain(domain);
  if (!check.ok) throw new Error(check.reason);

  const [existing] = await db
    .select({ id: tenantDomains.id })
    .from(tenantDomains)
    .where(eq(tenantDomains.domain, check.domain))
    .limit(1);
  if (existing) throw new Error("This domain is already registered.");

  const id = nodeCrypto.randomUUID();
  try {
    await db.transaction(async (tx) => {
      await tx.insert(tenantDomains).values({
        id,
        tenantId,
        domain: check.domain,
        isPrimary: false,
        verifiedAt: null,
      });
      await appendAuditLog(
        {
          tenantId,
          actorUserId: admin.userId,
          actorRole: "platform_admin",
          action: "tenant_domain.added",
          resourceType: "tenant_domain",
          resourceId: id,
          ipAddress: admin.ipAddress,
          userAgent: admin.userAgent,
          payload: { domain: check.domain },
        },
        tx,
      );
    });
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw new Error("This domain is already registered.");
    }
    throw err;
  }

  updateTag(tenantConfigTag(tenantId));
  revalidatePath(`/platform-admin/tenants/${tenantId}`);
  return { ok: true, id, domain: check.domain };
}

export async function deleteTenantDomainAction(raw: unknown) {
  const admin = await requirePlatformAdminAction("domain-delete");
  const { tenantId, id } = z.object({ tenantId: uuidSchema, id: uuidSchema }).strict().parse(raw);

  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: tenantDomains.id, domain: tenantDomains.domain })
      .from(tenantDomains)
      .where(and(eq(tenantDomains.id, id), eq(tenantDomains.tenantId, tenantId)))
      .limit(1)
      .for("update");
    if (!existing) throw new Error("Domain not found in this workspace.");

    await tx
      .delete(tenantDomains)
      .where(and(eq(tenantDomains.id, id), eq(tenantDomains.tenantId, tenantId)));
    await appendAuditLog(
      {
        tenantId,
        actorUserId: admin.userId,
        actorRole: "platform_admin",
        action: "tenant_domain.deleted",
        resourceType: "tenant_domain",
        resourceId: id,
        ipAddress: admin.ipAddress,
        userAgent: admin.userAgent,
        payload: { domain: existing.domain },
      },
      tx,
    );
  });

  updateTag(tenantConfigTag(tenantId));
  revalidatePath(`/platform-admin/tenants/${tenantId}`);
  return { ok: true };
}

export async function verifyTenantDomainAction(raw: unknown) {
  const admin = await requirePlatformAdminAction("domain-verify");
  const { tenantId, id } = z.object({ tenantId: uuidSchema, id: uuidSchema }).strict().parse(raw);

  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: tenantDomains.id, domain: tenantDomains.domain })
      .from(tenantDomains)
      .where(and(eq(tenantDomains.id, id), eq(tenantDomains.tenantId, tenantId)))
      .limit(1)
      .for("update");
    if (!existing) throw new Error("Domain not found in this workspace.");

    await tx
      .update(tenantDomains)
      .set({ verifiedAt: new Date() })
      .where(and(eq(tenantDomains.id, id), eq(tenantDomains.tenantId, tenantId)));
    await appendAuditLog(
      {
        tenantId,
        actorUserId: admin.userId,
        actorRole: "platform_admin",
        action: "tenant_domain.verified",
        resourceType: "tenant_domain",
        resourceId: id,
        ipAddress: admin.ipAddress,
        userAgent: admin.userAgent,
        payload: { domain: existing.domain },
      },
      tx,
    );
  });

  updateTag(tenantConfigTag(tenantId));
  revalidatePath(`/platform-admin/tenants/${tenantId}`);
  return { ok: true };
}

// ---------- 4. Tenant Quotas ----------

const updateQuotasSchema = z
  .object({
    tenantId: z.string().uuid(),
    maxUsers: z.coerce.number().int().min(1).max(10_000),
    maxBranches: z.coerce.number().int().min(1).max(1_000),
    maxMonthlyInvoices: z.coerce.number().int().min(10).max(1_000_000),
    maxStorageMb: z.coerce.number().int().min(10).max(1_000_000),
  })
  .strict();

export async function updateTenantQuotasAction(raw: unknown) {
  const admin = await requirePlatformAdminAction("quotas-update");
  const input = updateQuotasSchema.parse(raw);

  await db.transaction(async (tx) => {
    await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, input.tenantId)).limit(1).for("update");
    const [existing] = await tx
      .select({ tenantId: tenantQuotas.tenantId })
      .from(tenantQuotas)
      .where(eq(tenantQuotas.tenantId, input.tenantId))
      .limit(1)
      .for("update");

    if (existing) {
      await tx
        .update(tenantQuotas)
        .set({
          maxUsers: input.maxUsers,
          maxBranches: input.maxBranches,
          maxMonthlyInvoices: input.maxMonthlyInvoices,
          maxStorageMb: input.maxStorageMb,
          updatedAt: new Date(),
        })
        .where(eq(tenantQuotas.tenantId, input.tenantId));
    } else {
      await tx.insert(tenantQuotas).values({
        tenantId: input.tenantId,
        maxUsers: input.maxUsers,
        maxBranches: input.maxBranches,
        maxMonthlyInvoices: input.maxMonthlyInvoices,
        maxStorageMb: input.maxStorageMb,
      });
    }

    await appendAuditLog(
      {
        tenantId: input.tenantId,
        actorUserId: admin.userId,
        actorRole: "platform_admin",
        action: "tenant_quotas.updated",
        resourceType: "tenant_quota",
        resourceId: input.tenantId,
        ipAddress: admin.ipAddress,
        userAgent: admin.userAgent,
        payload: {
          maxUsers: input.maxUsers,
          maxBranches: input.maxBranches,
          maxMonthlyInvoices: input.maxMonthlyInvoices,
          maxStorageMb: input.maxStorageMb,
        },
      },
      tx,
    );
  });

  revalidatePath(`/platform-admin/tenants/${input.tenantId}`);
  return { ok: true };
}

// ---------- 5. PQC-Signed Tenant Blueprint Export ----------

export async function exportTenantBlueprintAction(rawTenantId: string) {
  const admin = await requirePlatformAdminAction("blueprint-export");
  const tenantId = uuidSchema.parse(rawTenantId);

  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  if (!tenant) throw new Error("Tenant not found.");

  const [profile] = await db.select().from(tenantProfiles).where(eq(tenantProfiles.tenantId, tenantId)).limit(1);
  const modRows = await db.select().from(tenantModules).where(eq(tenantModules.tenantId, tenantId)).orderBy(asc(tenantModules.moduleKey));
  const fieldRows = await db
    .select()
    .from(tenantCustomFields)
    .where(eq(tenantCustomFields.tenantId, tenantId))
    .orderBy(asc(tenantCustomFields.entityType), asc(tenantCustomFields.fieldKey));
  const [quota] = await db.select().from(tenantQuotas).where(eq(tenantQuotas.tenantId, tenantId)).limit(1);

  const blueprintPayload = {
    schemaVersion: "obaf-blueprint-v1",
    exportedAt: new Date().toISOString(),
    tenant: {
      id: tenant.id,
      slug: tenant.slug,
      name: tenant.name,
      presetKey: tenant.presetKey,
      status: tenant.status,
    },
    profile: profile
      ? {
          legalName: profile.legalName,
          tradeName: profile.tradeName,
          taxMode: profile.taxMode,
          primaryColor: profile.primaryColor,
          accentColor: profile.accentColor,
          defaultLandingPath: profile.defaultLandingPath,
          terminology: profile.terminologyJson,
        }
      : null,
    modules: modRows.map((m) => {
      const safeCfg = m.configJson ? { ...(m.configJson as Record<string, unknown>) } : null;
      if (safeCfg) {
        delete safeCfg.integrationTokenHash;
        delete safeCfg.integrationTokenPrefix;
      }
      return {
        moduleKey: m.moduleKey,
        enabled: m.enabled,
        configJson: safeCfg,
      };
    }),
    customFields: fieldRows.map((f) => ({
      entityType: f.entityType,
      fieldKey: f.fieldKey,
      label: f.label,
      fieldType: f.fieldType,
      required: f.required,
      options: f.optionsJson,
    })),
    quotas: quota
      ? {
          maxUsers: quota.maxUsers,
          maxBranches: quota.maxBranches,
          maxMonthlyInvoices: quota.maxMonthlyInvoices,
          maxStorageMb: quota.maxStorageMb,
        }
      : null,
  };

  const { payloadHash, signatureHybrid, anchorSlh } = signCheckpointWithPlatform(blueprintPayload);

  await appendAuditLog({
    tenantId,
    actorUserId: admin.userId,
    actorRole: "platform_admin",
    action: "tenant.blueprint_exported",
    resourceType: "tenant",
    resourceId: tenantId,
    ipAddress: admin.ipAddress,
    userAgent: admin.userAgent,
    payload: { payloadHash },
  });

  return {
    ok: true,
    filename: `obaf-blueprint-${tenant.slug}.json`,
    envelope: {
      format: "obaf-signed-blueprint-v1",
      payloadHash,
      blueprint: blueprintPayload,
      signatureHybrid,
      anchorSlh,
    },
  };
}
