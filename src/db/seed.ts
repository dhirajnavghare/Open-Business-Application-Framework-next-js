import "dotenv/config";
import nodeCrypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, pool } from "./index";
import {
  account,
  coreCatalogItems,
  coreParties,
  corePlatformState,
  industryPresets,
  member,
  modInventoryBatches,
  modInventoryGodowns,
  modLogisticsLrs,
  modLogisticsVehicles,
  modUnitsGroups,
  modUnitsItems,
  organization,
  tenantCustomFields,
  tenantModules,
  tenantProfiles,
  tenantQuotas,
  tenants,
  user as userTable,
} from "./schema";
import { INDUSTRY_PRESETS } from "@/core/config/presets";
import { MODULE_KEYS, MODULE_MANIFESTS } from "@/core/config/modules";
import {
  encryptFieldForTenant,
  ensurePlatformCryptoMetadata,
  ensureTenantDek,
  getActiveCryptoProvider,
  runCryptoSelfTest,
} from "@/core/crypto";
import { appendAuditLog, createAuditCheckpoint } from "@/core/audit/chain";
import { maskSensitive } from "@/lib/utils";

/**
 * Idempotent OBAF seed script:
 * - Verifies boot crypto self-test
 * - Registers platform master PQC key metadata
 * - Upserts all 41 Industry Presets
 * - Seeds Platform Admin user (`SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`)
 * - Seeds 4 live demo tenants:
 *   1. `acme-billing` (billing_only)
 *   2. `vidarbha-cnf` (cnf_godown_portal)
 *   3. `nagpur-ptl` (ptl_parcel_manifest)
 *   4. `dharampeth-spaces` (abhyasika_pg_ops)
 */
async function ensureUser(email: string, name: string, password: string, role: string): Promise<string> {
  const cleanEmail = email.toLowerCase();
  const [existing] = await db
    .select({ id: userTable.id })
    .from(userTable)
    .where(eq(userTable.email, cleanEmail))
    .limit(1);
  if (existing) return existing.id;

  const id = nodeCrypto.randomUUID();
  const hash = await getActiveCryptoProvider().argon2idHash(password);
  await db.insert(userTable).values({
    id,
    name,
    email: cleanEmail,
    emailVerified: true,
    role,
  });
  await db.insert(account).values({
    id: nodeCrypto.randomUUID(),
    accountId: id,
    providerId: "credential",
    userId: id,
    password: hash,
  });
  return id;
}

async function ensureDemoTenant(opts: {
  slug: string;
  name: string;
  legalName: string;
  presetKey: string;
  gstin: string;
  city: string;
  phone: string;
  upiVpa: string;
  ownerEmail: string;
  ownerName: string;
  ownerPassword: string;
  platformAdminId: string;
}): Promise<string> {
  const [existing] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.slug, opts.slug)).limit(1);
  if (existing) return existing.id;

  const preset = INDUSTRY_PRESETS.find((p) => p.key === opts.presetKey)!;
  const tenantId = nodeCrypto.randomUUID();
  const ownerId = await ensureUser(opts.ownerEmail, opts.ownerName, opts.ownerPassword, "user");

  await db.insert(organization).values({
    id: tenantId,
    name: opts.name,
    slug: opts.slug,
    metadata: JSON.stringify({ presetKey: preset.key }),
  });
  await db.insert(tenants).values({
    id: tenantId,
    slug: opts.slug,
    name: opts.name,
    status: "ACTIVE",
    presetKey: preset.key,
  });

  await ensureTenantDek(tenantId);

  const gstinEnc = opts.gstin
    ? await encryptFieldForTenant(opts.gstin, {
        tenantId,
        tableName: "tenant_profiles",
        recordId: tenantId,
        columnName: "gstin_encrypted",
      })
    : null;

  await db.insert(tenantProfiles).values({
    tenantId,
    legalName: opts.legalName,
    tradeName: opts.name,
    gstinEncrypted: gstinEnc,
    gstinMasked: opts.gstin ? maskSensitive(opts.gstin, 4) : null,
    addressLine: "Central Avenue Commercial Complex",
    city: opts.city,
    state: "Maharashtra",
    stateCode: "27",
    pincode: "440018",
    phone: opts.phone,
    email: opts.ownerEmail,
    upiVpa: opts.upiVpa,
    primaryColor: preset.primaryColor,
    accentColor: preset.accentColor,
    defaultLandingPath: preset.defaultLandingPath,
    taxMode: preset.taxMode,
    locale: "en",
    terminologyJson: preset.terminology,
    printSettingsJson: {
      defaultInvoiceTemplate: preset.defaultPrintTemplate,
      showQrVerification: true,
      showUpiQr: true,
    },
  });

  await db.insert(tenantQuotas).values({
    tenantId,
    maxUsers: 50,
    maxBranches: 10,
    maxMonthlyInvoices: 5000,
    maxStorageMb: 2048,
  });

  for (const key of MODULE_KEYS) {
    await db.insert(tenantModules).values({
      id: nodeCrypto.randomUUID(),
      tenantId,
      moduleKey: key,
      enabled: preset.modules.includes(key),
      configJson: {
        ...MODULE_MANIFESTS[key].defaultConfig,
        ...(preset.defaultPolicies[key] ?? {}),
      },
      updatedBy: opts.platformAdminId,
    });
  }

  for (let i = 0; i < preset.customFields.length; i++) {
    const cf = preset.customFields[i]!;
    await db.insert(tenantCustomFields).values({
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

  await db.insert(member).values({
    id: nodeCrypto.randomUUID(),
    organizationId: tenantId,
    userId: ownerId,
    role: "owner",
  });

  // Also add platform admin as member of demo tenant for quick switching
  const existingAdminMember = await db
    .select({ id: member.id })
    .from(member)
    .where(and(eq(member.organizationId, tenantId), eq(member.userId, opts.platformAdminId)))
    .limit(1);
  if (existingAdminMember.length === 0) {
    await db.insert(member).values({
      id: nodeCrypto.randomUUID(),
      organizationId: tenantId,
      userId: opts.platformAdminId,
      role: "admin",
    });
  }

  await appendAuditLog({
    tenantId,
    actorUserId: opts.platformAdminId,
    actorRole: "platform_admin",
    action: "tenant.seeded",
    resourceType: "tenant",
    resourceId: tenantId,
    payload: { slug: opts.slug, presetKey: preset.key },
  });

  return tenantId;
}

async function main() {
  if (
    process.env.NODE_ENV === "production" &&
    process.env.ALLOW_PROD_SEED !== "true"
  ) {
    throw new Error(
      "Refusing to run demo seed script in NODE_ENV=production without ALLOW_PROD_SEED=true.",
    );
  }
  console.log("[db:seed] Running PQC boot self-test...");
  const selfTest = await runCryptoSelfTest();
  console.log(`[db:seed] PQC OK (${selfTest.provider}, ${selfTest.durationMs}ms)`);

  await ensurePlatformCryptoMetadata();

  await db
    .insert(corePlatformState)
    .values({
      id: "singleton",
      schemaVersion: "1.0.0",
      cryptoProvider: selfTest.provider,
      bootSelfTestAt: new Date(),
      bootSelfTestStatus: "PASS",
    })
    .onDuplicateKeyUpdate({
      set: {
        cryptoProvider: selfTest.provider,
        bootSelfTestAt: new Date(),
        bootSelfTestStatus: "PASS",
      },
    });

  // Seed all built-in Industry Presets (keep template fields synchronized across upgrades)
  for (const p of INDUSTRY_PRESETS) {
    await db
      .insert(industryPresets)
      .values({
        id: nodeCrypto.randomUUID(),
        key: p.key,
        name: p.name,
        category: p.category,
        description: p.description,
        modulesJson: p.modules,
        terminologyJson: p.terminology,
        defaultPoliciesJson: p.defaultPolicies as Record<string, Record<string, unknown>>,
        customFieldsJson: p.customFields,
        defaultPrintTemplate: p.defaultPrintTemplate,
        defaultLandingPath: p.defaultLandingPath,
        taxMode: p.taxMode,
        primaryColor: p.primaryColor,
        accentColor: p.accentColor,
      })
      .onDuplicateKeyUpdate({
        set: {
          name: p.name,
          category: p.category,
          description: p.description,
          modulesJson: p.modules,
          terminologyJson: p.terminology,
          defaultPoliciesJson: p.defaultPolicies as Record<string, Record<string, unknown>>,
          customFieldsJson: p.customFields,
          defaultPrintTemplate: p.defaultPrintTemplate,
          defaultLandingPath: p.defaultLandingPath,
          taxMode: p.taxMode,
          primaryColor: p.primaryColor,
          accentColor: p.accentColor,
        },
      });
  }
  console.log(`[db:seed] Upserted ${INDUSTRY_PRESETS.length} industry presets.`);

  const isProdSeed = process.env.NODE_ENV === "production";
  const adminEmail = process.env.SEED_ADMIN_EMAIL?.trim() || (isProdSeed ? "" : "admin@obaf.local");
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || (isProdSeed ? "" : "ChangeMe!OBAF2026");
  if (isProdSeed && (!adminEmail || adminPassword.length < 12)) {
    throw new Error(
      "SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD (>= 12 chars) must be explicitly set when seeding production.",
    );
  }
  const adminId = await ensureUser(adminEmail, "OBAF Platform Admin", adminPassword, "platform_admin");

  // Demo Tenant 1: acme-billing (billing_only)
  const t1 = await ensureDemoTenant({
    slug: "acme-billing",
    name: "Acme Billing",
    legalName: "Acme GST Billing Pvt. Ltd.",
    presetKey: "billing_only",
    gstin: "27AAECA1234F1Z5",
    city: "Nagpur",
    phone: "+919822011111",
    upiVpa: "acmebilling@upi",
    ownerEmail: "owner@acme-billing.local",
    ownerName: "Acme Owner",
    ownerPassword: "DemoUser!2026",
    platformAdminId: adminId,
  });

  // Demo Tenant 2: vidarbha-cnf (cnf_godown_portal)
  const t2 = await ensureDemoTenant({
    slug: "vidarbha-cnf",
    name: "Vidarbha C&F",
    legalName: "Vidarbha Pharma C&F Agencies",
    presetKey: "cnf_godown_portal",
    gstin: "27AABCV5678G1Z9",
    city: "Nagpur",
    phone: "+919822022222",
    upiVpa: "vidarbhacnf@upi",
    ownerEmail: "owner@vidarbha-cnf.local",
    ownerName: "Vidarbha C&F Manager",
    ownerPassword: "DemoUser!2026",
    platformAdminId: adminId,
  });

  // Demo Tenant 3: nagpur-ptl (ptl_parcel_manifest)
  const t3 = await ensureDemoTenant({
    slug: "nagpur-ptl",
    name: "Nagpur PTL",
    legalName: "Nagpur Express PTL Carriers",
    presetKey: "ptl_parcel_manifest",
    gstin: "27AACCN9012H1Z1",
    city: "Nagpur",
    phone: "+919822033333",
    upiVpa: "nagpurptl@upi",
    ownerEmail: "owner@nagpur-ptl.local",
    ownerName: "Nagpur PTL Hub Lead",
    ownerPassword: "DemoUser!2026",
    platformAdminId: adminId,
  });

  // Demo Tenant 4: dharampeth-spaces (abhyasika_pg_ops)
  const t4 = await ensureDemoTenant({
    slug: "dharampeth-spaces",
    name: "Dharampeth Spaces",
    legalName: "Dharampeth Abhyasika & PG",
    presetKey: "abhyasika_pg_ops",
    gstin: "",
    city: "Nagpur",
    phone: "+919822044444",
    upiVpa: "dharampeth@upi",
    ownerEmail: "owner@dharampeth-spaces.local",
    ownerName: "Spaces Warden",
    ownerPassword: "DemoUser!2026",
    platformAdminId: adminId,
  });

  // Seed sample records inside Vidarbha C&F if empty
  const existingPartiesT2 = await db.select({ id: coreParties.id }).from(coreParties).where(eq(coreParties.tenantId, t2)).limit(1);
  if (existingPartiesT2.length === 0) {
    const pId = nodeCrypto.randomUUID();
    await db.insert(coreParties).values({
      id: pId,
      tenantId: t2,
      partyType: "PRINCIPAL",
      name: "Cipla Regional Depot",
      city: "Mumbai",
      state: "Maharashtra",
      stateCode: "27",
      phone: "+919822099999",
      gstinMasked: "••••••••F1Z2",
      customFieldsJson: {},
      active: true,
    });
    const itemId = nodeCrypto.randomUUID();
    await db.insert(coreCatalogItems).values({
      id: itemId,
      tenantId: t2,
      sku: "PHARMA-PARA-500",
      name: "Paracetamol 500mg Box (10x10)",
      unit: "BOX",
      hsnSac: "3004",
      taxRate: "12.00",
      salePrice: "180.00",
      purchasePrice: "130.00",
      mrp: "210.00",
      trackBatches: true,
      customFieldsJson: {},
      active: true,
    });
    const godownId = nodeCrypto.randomUUID();
    await db.insert(modInventoryGodowns).values({
      id: godownId,
      tenantId: t2,
      code: "GDN-HINGNA-1",
      name: "MIDC Hingna Main Godown",
      city: "Nagpur",
      capacityPallets: 400,
      active: true,
    });
    await db.insert(modInventoryBatches).values({
      id: nodeCrypto.randomUUID(),
      tenantId: t2,
      itemId,
      godownId,
      partyId: pId,
      batchNumber: "NGP-B26-01",
      expiryDate: new Date(Date.now() + 45 * 86_400_000),
      qtyAvailable: "250.0000",
      qtyReserved: "0.0000",
      unitCost: "130.00",
      mrp: "210.00",
      customFieldsJson: {},
    });
  }

  // Seed sample vehicle & LR inside Nagpur PTL
  const existingLrs = await db.select({ id: modLogisticsLrs.id }).from(modLogisticsLrs).where(eq(modLogisticsLrs.tenantId, t3)).limit(1);
  if (existingLrs.length === 0) {
    const c1 = nodeCrypto.randomUUID();
    const c2 = nodeCrypto.randomUUID();
    await db.insert(coreParties).values([
      { id: c1, tenantId: t3, partyType: "CONSIGNOR", name: "Orange City Textiles", city: "Nagpur", phone: "+919822100001", customFieldsJson: {}, active: true },
      { id: c2, tenantId: t3, partyType: "CONSIGNEE", name: "Deccan Garments Hub", city: "Pune", phone: "+919822100002", customFieldsJson: {}, active: true },
    ]);
    await db.insert(modLogisticsVehicles).values({
      id: nodeCrypto.randomUUID(),
      tenantId: t3,
      regNumber: "MH-31-CB-4401",
      vehicleType: "14ft Canter",
      capacityTon: "3.5000",
      driverName: "Ramesh Patil",
      driverPhone: "+919822111222",
      active: true,
    });
    await db.insert(modLogisticsLrs).values({
      id: nodeCrypto.randomUUID(),
      tenantId: t3,
      lrNumber: "LR/2026-27/0001",
      consignorId: c1,
      consigneeId: c2,
      originCity: "Nagpur",
      destinationCity: "Pune",
      paymentType: "TO_PAY",
      descriptionOfGoods: "Cotton Bales & Garment Cartons",
      packagesCount: 12,
      actualWeightKg: "320.0000",
      chargedWeightKg: "350.0000",
      freightAmount: "3100.00",
      hamaliAmount: "150.00",
      docketCharge: "50.00",
      totalFreight: "3300.00",
      status: "BOOKED",
      customFieldsJson: {},
      createdBy: adminId,
    });
  }

  // Seed 60-seat Abhyasika grid inside Dharampeth Spaces
  const existingGroups = await db.select({ id: modUnitsGroups.id }).from(modUnitsGroups).where(eq(modUnitsGroups.tenantId, t4)).limit(1);
  if (existingGroups.length === 0) {
    const groupId = nodeCrypto.randomUUID();
    await db.insert(modUnitsGroups).values({
      id: groupId,
      tenantId: t4,
      name: "Hall A — 60-Seat Abhyasika",
      groupType: "STUDY_ROOM",
      layoutWidth: 800,
      layoutHeight: 500,
      active: true,
    });
    const seats = [];
    for (let i = 0; i < 60; i++) {
      seats.push({
        id: nodeCrypto.randomUUID(),
        tenantId: t4,
        groupId,
        code: `S-${String(i + 1).padStart(2, "0")}`,
        label: `Seat ${i + 1}`,
        unitType: "SEAT",
        areaSqft: "0.0000",
        monthlyRent: "900.00",
        basePrice: "0.00",
        status: "AVAILABLE",
        svgX: (i % 10) * 76 + 10,
        svgY: Math.floor(i / 10) * 60 + 10,
        svgW: 68,
        svgH: 50,
        metadataJson: {},
        active: true,
      });
    }
    await db.insert(modUnitsItems).values(seats);
    await db.insert(coreParties).values({
      id: nodeCrypto.randomUUID(),
      tenantId: t4,
      partyType: "STUDENT",
      name: "Aarav Deshmukh",
      city: "Nagpur",
      phone: "+919822555666",
      customFieldsJson: { exam_target: "MPSC" },
      active: true,
    });
  }

  // Create initial signed checkpoints across all 4 demo tenants
  for (const tid of [t1, t2, t3, t4]) {
    await createAuditCheckpoint(tid);
  }

  console.log("[db:seed] Seeded 4 demo tenants:");
  console.log("  - acme-billing       (owner@acme-billing.local / DemoUser!2026)");
  console.log("  - vidarbha-cnf       (owner@vidarbha-cnf.local / DemoUser!2026)");
  console.log("  - nagpur-ptl         (owner@nagpur-ptl.local / DemoUser!2026)");
  console.log("  - dharampeth-spaces  (owner@dharampeth-spaces.local / DemoUser!2026)");
  console.log(`  - Platform Admin     (${adminEmail})`);
}

main()
  .catch((err) => {
    console.error("[db:seed] Failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
