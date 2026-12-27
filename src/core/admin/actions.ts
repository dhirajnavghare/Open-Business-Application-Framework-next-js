"use server";

import nodeCrypto from "node:crypto";
import { updateTag } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  account,
  member,
  organization,
  session as sessionTable,
  tenantCustomFields,
  tenantModules,
  tenantProfiles,
  tenantQuotas,
  tenants,
  user as userTable,
} from "@/db/schema";
import {
  findDependentModules,
  isValidModuleKey,
  MODULE_KEYS,
  MODULE_MANIFESTS,
  resolveEnableDependencies,
  type ModuleKey,
} from "@/core/config/modules";
import { getPresetByKey } from "@/core/config/presets";
import { tenantConfigTag } from "@/core/config/tenant-blueprint";
import {
  encryptFieldForTenant,
  ensurePlatformCryptoMetadata,
  ensureTenantDek,
  getActiveCryptoProvider,
  rotateTenantDek,
} from "@/core/crypto";
import { appendAuditLog, createAuditCheckpoint, verifyAuditChain } from "@/core/audit/chain";
import { getRequestSession, requirePlatformAdminAction } from "@/core/security/guard";
import { maskSensitive, slugify } from "@/lib/utils";

const provisionTenantSchema = z.object({
  name: z.string().min(2).max(160),
  slug: z.string().min(2).max(64),
  legalName: z.string().min(2).max(200),
  presetKey: z.string().min(1).max(64),
  taxMode: z.enum(["GST", "NON_GST", "COMPOSITION"]).default("GST"),
  gstin: z.string().max(20).optional().default(""),
  city: z.string().max(100).optional().default(""),
  state: z.string().max(100).optional().default("Maharashtra"),
  stateCode: z.string().max(4).optional().default("27"),
  phone: z.string().max(32).optional().default(""),
  upiVpa: z.string().max(120).optional().default(""),
  ownerName: z.string().min(2).max(120),
  ownerEmail: z.string().email().max(190),
  ownerPassword: z.string().min(8).max(128),
  modules: z.array(z.string()).optional(),
});

export async function provisionTenantAction(rawInput: unknown) {
  const admin = await requirePlatformAdminAction();
  const input = provisionTenantSchema.parse(rawInput);
  const preset = getPresetByKey(input.presetKey);
  if (!preset) {
    throw new Error(`Unknown industry preset: ${input.presetKey}`);
  }

  const cleanSlug = slugify(input.slug);
  if (!cleanSlug) throw new Error("Invalid tenant slug.");

  const existing = await db
    .select({ id: tenants.id })
    .from(tenants)
    .where(eq(tenants.slug, cleanSlug))
    .limit(1);
  if (existing.length > 0) {
    throw new Error(`Tenant slug "${cleanSlug}" already exists.`);
  }

  const selectedKeys = new Set<ModuleKey>();
  const sourceMods = input.modules && input.modules.length > 0 ? input.modules : preset.modules;
  for (const m of sourceMods) {
    if (isValidModuleKey(m)) {
      selectedKeys.add(m);
      for (const dep of resolveEnableDependencies(m, selectedKeys)) {
        selectedKeys.add(dep);
      }
    }
  }

  const tenantId = nodeCrypto.randomUUID();
  const provider = getActiveCryptoProvider();
  const passwordHash = await provider.argon2idHash(input.ownerPassword);

  await ensurePlatformCryptoMetadata();

  await db.transaction(async (tx) => {
    await tx.insert(organization).values({
      id: tenantId,
      name: input.name,
      slug: cleanSlug,
      metadata: JSON.stringify({ presetKey: preset.key }),
    });

    await tx.insert(tenants).values({
      id: tenantId,
      slug: cleanSlug,
      name: input.name,
      status: "ACTIVE",
      presetKey: preset.key,
    });

    // Generate & wrap per-tenant DEK using hybrid X25519 + ML-KEM-768
    await ensureTenantDek(tenantId, tx);

    const gstinEnc = input.gstin
      ? await encryptFieldForTenant(
          input.gstin,
          {
            tenantId,
            tableName: "tenant_profiles",
            recordId: tenantId,
            columnName: "gstin_encrypted",
          },
          tx,
        )
      : null;

    await tx.insert(tenantProfiles).values({
      tenantId,
      legalName: input.legalName,
      tradeName: input.name,
      gstinEncrypted: gstinEnc,
      gstinMasked: input.gstin ? maskSensitive(input.gstin, 4) : null,
      panEncrypted: null,
      bankDetailsEncrypted: null,
      city: input.city || null,
      state: input.state || null,
      stateCode: input.stateCode || null,
      phone: input.phone || null,
      email: input.ownerEmail,
      upiVpa: input.upiVpa || null,
      primaryColor: preset.primaryColor,
      accentColor: preset.accentColor,
      defaultLandingPath:
        selectedKeys.size === 1
          ? MODULE_MANIFESTS[Array.from(selectedKeys)[0]!].defaultLandingPath
          : preset.defaultLandingPath,
      taxMode: input.taxMode,
      locale: "en",
      terminologyJson: preset.terminology,
      printSettingsJson: {
        defaultInvoiceTemplate: preset.defaultPrintTemplate,
        showQrVerification: true,
        showUpiQr: true,
      },
    });

    await tx.insert(tenantQuotas).values({
      tenantId,
      maxUsers: 25,
      maxBranches: 5,
      maxMonthlyInvoices: 2500,
      maxStorageMb: 1024,
    });

    for (const key of MODULE_KEYS) {
      const enabled = selectedKeys.has(key);
      const mergedConfig = {
        ...MODULE_MANIFESTS[key].defaultConfig,
        ...(preset.defaultPolicies[key] ?? {}),
      };
      await tx.insert(tenantModules).values({
        id: nodeCrypto.randomUUID(),
        tenantId,
        moduleKey: key,
        enabled,
        configJson: mergedConfig,
        updatedBy: admin.userId,
      });
    }

    for (let i = 0; i < preset.customFields.length; i++) {
      const cf = preset.customFields[i]!;
      await tx.insert(tenantCustomFields).values({
        id: nodeCrypto.randomUUID(),
        tenantId,
        entityType: cf.entityType,
        fieldKey: cf.fieldKey,
        label: cf.label,
        fieldType: cf.fieldType,
        required: cf.required ?? false,
        optionsJson: cf.options ?? null,
        sortOrder: i,
        active: true,
      });
    }

    // Create or reuse owner user & bind tenant membership
    const [existingUser] = await tx
      .select({ id: userTable.id })
      .from(userTable)
      .where(eq(userTable.email, input.ownerEmail.toLowerCase()))
      .limit(1);

    let ownerId = existingUser?.id;
    if (!ownerId) {
      ownerId = nodeCrypto.randomUUID();
      await tx.insert(userTable).values({
        id: ownerId,
        name: input.ownerName,
        email: input.ownerEmail.toLowerCase(),
        emailVerified: true,
        role: "user",
      });
      await tx.insert(account).values({
        id: nodeCrypto.randomUUID(),
        accountId: ownerId,
        providerId: "credential",
        userId: ownerId,
        password: passwordHash,
      });
    }

    await tx.insert(member).values({
      id: nodeCrypto.randomUUID(),
      organizationId: tenantId,
      userId: ownerId,
      role: "owner",
    });

    await appendAuditLog(
      {
        tenantId,
        actorUserId: admin.userId,
        actorRole: "platform_admin",
        action: "tenant.provisioned",
        resourceType: "tenant",
        resourceId: tenantId,
        ipAddress: admin.ipAddress,
        userAgent: admin.userAgent,
        payload: {
          slug: cleanSlug,
          presetKey: preset.key,
          enabledModules: Array.from(selectedKeys),
        },
      },
      tx,
    );
  });

  updateTag(tenantConfigTag(tenantId));
  return { ok: true, tenantId, slug: cleanSlug };
}

const toggleModuleSchema = z.object({
  tenantId: z.string().uuid(),
  moduleKey: z.string(),
  enabled: z.boolean(),
});

export async function toggleTenantModuleAction(rawInput: unknown) {
  const admin = await requirePlatformAdminAction();
  const input = toggleModuleSchema.parse(rawInput);
  if (!isValidModuleKey(input.moduleKey)) {
    throw new Error(`Invalid module key: ${input.moduleKey}`);
  }
  const targetKey: ModuleKey = input.moduleKey;

  const rows = await db
    .select()
    .from(tenantModules)
    .where(eq(tenantModules.tenantId, input.tenantId));

  const currentEnabled = new Set<ModuleKey>();
  for (const r of rows) {
    if (r.enabled && isValidModuleKey(r.moduleKey)) currentEnabled.add(r.moduleKey);
  }

  const changed: ModuleKey[] = [];

  await db.transaction(async (tx) => {
    if (input.enabled) {
      const toEnable = resolveEnableDependencies(targetKey, currentEnabled);
      if (!toEnable.includes(targetKey)) toEnable.push(targetKey);
      for (const k of toEnable) {
        const existingRow = rows.find((r) => r.moduleKey === k);
        if (existingRow) {
          await tx
            .update(tenantModules)
            .set({ enabled: true, updatedBy: admin.userId, updatedAt: new Date() })
            .where(eq(tenantModules.id, existingRow.id));
        } else {
          await tx.insert(tenantModules).values({
            id: nodeCrypto.randomUUID(),
            tenantId: input.tenantId,
            moduleKey: k,
            enabled: true,
            configJson: MODULE_MANIFESTS[k].defaultConfig,
            updatedBy: admin.userId,
          });
        }
        changed.push(k);
      }
    } else {
      const dependents = findDependentModules(targetKey, currentEnabled);
      if (dependents.length > 0) {
        throw new Error(
          `Cannot disable "${targetKey}" while dependent module(s) remain active: ${dependents.join(", ")}`,
        );
      }
      const existingRow = rows.find((r) => r.moduleKey === targetKey);
      if (existingRow) {
        await tx
          .update(tenantModules)
          .set({ enabled: false, updatedBy: admin.userId, updatedAt: new Date() })
          .where(eq(tenantModules.id, existingRow.id));
      }
      changed.push(targetKey);
    }

    await appendAuditLog(
      {
        tenantId: input.tenantId,
        actorUserId: admin.userId,
        actorRole: "platform_admin",
        action: input.enabled ? "module.enabled" : "module.disabled",
        resourceType: "tenant_module",
        resourceId: targetKey,
        ipAddress: admin.ipAddress,
        userAgent: admin.userAgent,
        payload: { targetKey, enabled: input.enabled, changedModules: changed },
      },
      tx,
    );
  });

  // Immediate read-your-own-writes invalidation for `'use cache'` blueprint helper
  updateTag(tenantConfigTag(input.tenantId));
  return { ok: true, changed };
}

export async function updateModuleConfigAction(rawInput: {
  tenantId: string;
  moduleKey: string;
  config: Record<string, unknown>;
}) {
  const admin = await requirePlatformAdminAction();
  if (!isValidModuleKey(rawInput.moduleKey)) {
    throw new Error(`Invalid module key: ${rawInput.moduleKey}`);
  }
  const manifest = MODULE_MANIFESTS[rawInput.moduleKey];
  const parsedConfig = manifest.configSchema.parse(rawInput.config);

  const [existing] = await db
    .select()
    .from(tenantModules)
    .where(
      and(
        eq(tenantModules.tenantId, rawInput.tenantId),
        eq(tenantModules.moduleKey, rawInput.moduleKey),
      ),
    )
    .limit(1);

  if (existing) {
    await db
      .update(tenantModules)
      .set({
        configJson: parsedConfig,
        updatedBy: admin.userId,
        updatedAt: new Date(),
      })
      .where(eq(tenantModules.id, existing.id));
  } else {
    await db.insert(tenantModules).values({
      id: nodeCrypto.randomUUID(),
      tenantId: rawInput.tenantId,
      moduleKey: rawInput.moduleKey,
      enabled: false,
      configJson: parsedConfig,
      updatedBy: admin.userId,
    });
  }

  await appendAuditLog({
    tenantId: rawInput.tenantId,
    actorUserId: admin.userId,
    actorRole: "platform_admin",
    action: "module.config_updated",
    resourceType: "tenant_module",
    resourceId: rawInput.moduleKey,
    ipAddress: admin.ipAddress,
    userAgent: admin.userAgent,
    payload: { moduleKey: rawInput.moduleKey, config: parsedConfig },
  });

  updateTag(tenantConfigTag(rawInput.tenantId));
  return { ok: true, config: parsedConfig };
}

const updateTerminologySchema = z.object({
  tenantId: z.string().uuid(),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  taxMode: z.enum(["GST", "NON_GST", "COMPOSITION"]),
  defaultLandingPath: z.string().min(1).max(120),
  terminology: z.record(z.string(), z.string().max(80)),
});

export async function updateTenantBrandingAction(rawInput: unknown) {
  const admin = await requirePlatformAdminAction();
  const input = updateTerminologySchema.parse(rawInput);

  await db
    .update(tenantProfiles)
    .set({
      primaryColor: input.primaryColor,
      accentColor: input.accentColor,
      taxMode: input.taxMode,
      defaultLandingPath: input.defaultLandingPath,
      terminologyJson: input.terminology,
      updatedAt: new Date(),
    })
    .where(eq(tenantProfiles.tenantId, input.tenantId));

  await appendAuditLog({
    tenantId: input.tenantId,
    actorUserId: admin.userId,
    actorRole: "platform_admin",
    action: "tenant.branding_updated",
    resourceType: "tenant_profile",
    resourceId: input.tenantId,
    ipAddress: admin.ipAddress,
    userAgent: admin.userAgent,
    payload: { taxMode: input.taxMode, primaryColor: input.primaryColor },
  });

  updateTag(tenantConfigTag(input.tenantId));
  return { ok: true };
}

export async function rotateTenantDekAction(tenantId: string) {
  const admin = await requirePlatformAdminAction();
  const result = await rotateTenantDek(tenantId);
  await appendAuditLog({
    tenantId,
    actorUserId: admin.userId,
    actorRole: "platform_admin",
    action: "crypto.dek_rotated",
    resourceType: "tenant_crypto_key",
    resourceId: result.newKid,
    ipAddress: admin.ipAddress,
    userAgent: admin.userAgent,
    payload: result,
  });
  return { ok: true, ...result };
}

export async function createTenantCheckpointAction(tenantId: string) {
  await requirePlatformAdminAction();
  return createAuditCheckpoint(tenantId);
}

export async function verifyTenantAuditChainAction(tenantId: string) {
  await requirePlatformAdminAction();
  return verifyAuditChain(tenantId);
}

export async function switchActiveTenantAction(tenantId: string) {
  await requirePlatformAdminAction();
  const { session } = await getRequestSession();
  if (!session?.session?.id) {
    throw new Error("Session unavailable.");
  }
  await db
    .update(sessionTable)
    .set({ activeOrganizationId: tenantId })
    .where(eq(sessionTable.id, session.session.id));
  return { ok: true };
}
