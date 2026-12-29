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
import { maskSensitive, safeRedirectPath, slugify } from "@/lib/utils";

const uuidSchema = z.string().uuid();

const provisionTenantSchema = z
  .object({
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
    ownerPassword: z.string().min(12).max(128),
    modules: z.array(z.string()).max(20).optional(),
  })
  .strict();

export async function provisionTenantAction(rawInput: unknown) {
  const admin = await requirePlatformAdminAction("provision-tenant");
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

  // Prevent silently attaching an existing unrelated account as owner without consent
  const existingOwner = await db
    .select({ id: userTable.id })
    .from(userTable)
    .where(eq(userTable.email, input.ownerEmail.toLowerCase()))
    .limit(1);
  if (existingOwner.length > 0) {
    throw new Error(
      `User "${input.ownerEmail}" already exists. Provide a unique owner email or invite them explicitly.`,
    );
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
  if (selectedKeys.size === 0) {
    throw new Error("At least one valid module must be selected.");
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

    await ensureTenantDek(tenantId, tx);

    const gstinEnc = input.gstin
      ? await encryptFieldForTenant(
          input.gstin.toUpperCase(),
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
      gstinMasked: input.gstin ? maskSensitive(input.gstin.toUpperCase(), 4) : null,
      panEncrypted: null,
      bankDetailsEncrypted: null,
      city: input.city || null,
      state: input.state || null,
      stateCode: input.stateCode || null,
      phone: input.phone || null,
      email: input.ownerEmail.toLowerCase(),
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

    const ownerId = nodeCrypto.randomUUID();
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

const toggleModuleSchema = z
  .object({
    tenantId: z.string().uuid(),
    moduleKey: z.string().min(1).max(64),
    enabled: z.boolean(),
  })
  .strict();

export async function toggleTenantModuleAction(rawInput: unknown) {
  const admin = await requirePlatformAdminAction("toggle-module");
  const input = toggleModuleSchema.parse(rawInput);
  if (!isValidModuleKey(input.moduleKey)) {
    throw new Error(`Invalid module key: ${input.moduleKey}`);
  }
  const targetKey: ModuleKey = input.moduleKey;
  const changed: ModuleKey[] = [];

  await db.transaction(async (tx) => {
    // Lock tenant row & read modules strictly inside transaction to prevent TOCTOU races
    const [tenant] = await tx
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.id, input.tenantId))
      .limit(1)
      .for("update");
    if (!tenant) throw new Error("Tenant not found.");

    const rows = await tx
      .select()
      .from(tenantModules)
      .where(eq(tenantModules.tenantId, input.tenantId))
      .for("update");

    const currentEnabled = new Set<ModuleKey>();
    for (const r of rows) {
      if (r.enabled && isValidModuleKey(r.moduleKey)) currentEnabled.add(r.moduleKey);
    }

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

  updateTag(tenantConfigTag(input.tenantId));
  return { ok: true, changed };
}

const updateModuleConfigInputSchema = z
  .object({
    tenantId: z.string().uuid(),
    moduleKey: z.string().min(1).max(64),
    config: z.record(z.string(), z.unknown()),
  })
  .strict();

export async function updateModuleConfigAction(rawInput: unknown) {
  const admin = await requirePlatformAdminAction("module-config");
  const input = updateModuleConfigInputSchema.parse(rawInput);
  if (!isValidModuleKey(input.moduleKey)) {
    throw new Error(`Invalid module key: ${input.moduleKey}`);
  }
  const manifest = MODULE_MANIFESTS[input.moduleKey];
  const sanitizedIncoming = { ...input.config };
  delete sanitizedIncoming.integrationTokenHash;
  delete sanitizedIncoming.integrationTokenPrefix;
  const parsedConfig = manifest.configSchema.parse(sanitizedIncoming);
  const safeAuditConfig = { ...parsedConfig };

  await db.transaction(async (tx) => {
    // Lock tenant row & module row inside tx so concurrent rotateDeviceKeyAction never clobbers keys
    const [tenant] = await tx
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.id, input.tenantId))
      .limit(1)
      .for("update");
    if (!tenant) throw new Error("Tenant not found.");

    const [existing] = await tx
      .select()
      .from(tenantModules)
      .where(
        and(
          eq(tenantModules.tenantId, input.tenantId),
          eq(tenantModules.moduleKey, input.moduleKey),
        ),
      )
      .limit(1)
      .for("update");

    const existingCfg = (existing?.configJson ?? {}) as Record<string, unknown>;
    const configToPersist: Record<string, unknown> = {
      ...parsedConfig,
      ...(typeof existingCfg.integrationTokenHash === "string"
        ? { integrationTokenHash: existingCfg.integrationTokenHash }
        : {}),
      ...(typeof existingCfg.integrationTokenPrefix === "string"
        ? { integrationTokenPrefix: existingCfg.integrationTokenPrefix }
        : {}),
    };

    if (existing) {
      await tx
        .update(tenantModules)
        .set({ configJson: configToPersist, updatedBy: admin.userId, updatedAt: new Date() })
        .where(eq(tenantModules.id, existing.id));
    } else {
      await tx.insert(tenantModules).values({
        id: nodeCrypto.randomUUID(),
        tenantId: input.tenantId,
        moduleKey: input.moduleKey,
        enabled: false,
        configJson: configToPersist,
        updatedBy: admin.userId,
      });
    }

    await appendAuditLog(
      {
        tenantId: input.tenantId,
        actorUserId: admin.userId,
        actorRole: "platform_admin",
        action: "module.config_updated",
        resourceType: "tenant_module",
        resourceId: input.moduleKey,
        ipAddress: admin.ipAddress,
        userAgent: admin.userAgent,
        payload: { moduleKey: input.moduleKey, config: safeAuditConfig },
      },
      tx,
    );
  });

  updateTag(tenantConfigTag(input.tenantId));
  return { ok: true, config: safeAuditConfig };
}

const updateTerminologySchema = z
  .object({
    tenantId: z.string().uuid(),
    primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    taxMode: z.enum(["GST", "NON_GST", "COMPOSITION"]),
    defaultLandingPath: z.string().min(1).max(120),
    terminology: z.record(z.string().max(48), z.string().max(80)),
  })
  .strict();

export async function updateTenantBrandingAction(rawInput: unknown) {
  const admin = await requirePlatformAdminAction("branding");
  const input = updateTerminologySchema.parse(rawInput);
  const safeLanding = safeRedirectPath(input.defaultLandingPath, "/dashboard");

  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ tenantId: tenantProfiles.tenantId })
      .from(tenantProfiles)
      .where(eq(tenantProfiles.tenantId, input.tenantId))
      .limit(1)
      .for("update");
    if (!existing) throw new Error("Tenant profile not found.");

    await tx
      .update(tenantProfiles)
      .set({
        primaryColor: input.primaryColor,
        accentColor: input.accentColor,
        taxMode: input.taxMode,
        defaultLandingPath: safeLanding,
        terminologyJson: input.terminology,
        updatedAt: new Date(),
      })
      .where(eq(tenantProfiles.tenantId, input.tenantId));

    await appendAuditLog(
      {
        tenantId: input.tenantId,
        actorUserId: admin.userId,
        actorRole: "platform_admin",
        action: "tenant.branding_updated",
        resourceType: "tenant_profile",
        resourceId: input.tenantId,
        ipAddress: admin.ipAddress,
        userAgent: admin.userAgent,
        payload: { taxMode: input.taxMode, primaryColor: input.primaryColor, defaultLandingPath: safeLanding },
      },
      tx,
    );
  });

  updateTag(tenantConfigTag(input.tenantId));
  return { ok: true };
}

export async function rotateTenantDekAction(rawTenantId: string) {
  const admin = await requirePlatformAdminAction("rotate-dek");
  const tenantId = uuidSchema.parse(rawTenantId);
  const result = await db.transaction(async (tx) => {
    const r = await rotateTenantDek(tenantId, tx);
    await appendAuditLog(
      {
        tenantId,
        actorUserId: admin.userId,
        actorRole: "platform_admin",
        action: "crypto.dek_rotated",
        resourceType: "tenant_crypto_key",
        resourceId: r.newKid,
        ipAddress: admin.ipAddress,
        userAgent: admin.userAgent,
        payload: r,
      },
      tx,
    );
    return r;
  });
  return { ok: true, ...result };
}

export async function createTenantCheckpointAction(rawTenantId: string) {
  const admin = await requirePlatformAdminAction("audit-checkpoint");
  const tenantId = uuidSchema.parse(rawTenantId);
  const res = await createAuditCheckpoint(tenantId);
  if (res.created) {
    await appendAuditLog({
      tenantId,
      actorUserId: admin.userId,
      actorRole: "platform_admin",
      action: "audit.checkpoint_created",
      resourceType: "core_audit_checkpoint",
      resourceId: res.checkpointId ?? null,
      ipAddress: admin.ipAddress,
      userAgent: admin.userAgent,
      payload: { checkpointNo: res.checkpointNo, entryCount: res.entryCount },
    });
  }
  return res;
}

export async function verifyTenantAuditChainAction(rawTenantId: string) {
  await requirePlatformAdminAction("verify-audit");
  const tenantId = uuidSchema.parse(rawTenantId);
  return verifyAuditChain(tenantId);
}

export async function switchActiveTenantAction(rawTenantId: string) {
  const admin = await requirePlatformAdminAction("switch-tenant");
  const tenantId = uuidSchema.parse(rawTenantId);
  const [tenant] = await db
    .select({ id: tenants.id, status: tenants.status })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);
  if (!tenant || tenant.status !== "ACTIVE") {
    throw new Error("Target tenant is missing or inactive.");
  }

  const { session } = await getRequestSession();
  if (!session?.session?.id) {
    throw new Error("Session unavailable.");
  }
  await db
    .update(sessionTable)
    .set({ activeOrganizationId: tenantId })
    .where(eq(sessionTable.id, session.session.id));

  await appendAuditLog({
    tenantId,
    actorUserId: admin.userId,
    actorRole: "platform_admin",
    action: "tenant.admin_switched",
    resourceType: "tenant",
    resourceId: tenantId,
    ipAddress: admin.ipAddress,
    userAgent: admin.userAgent,
  });
  return { ok: true };
}
