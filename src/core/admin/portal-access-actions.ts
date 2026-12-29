"use server";

import nodeCrypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, count, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  account,
  coreParties,
  member,
  modPortalAccessLinks,
  organization,
  session as sessionTable,
  tenantModules,
  tenantQuotas,
  tenants,
  user as userTable,
} from "@/db/schema";
import { getActiveCryptoProvider } from "@/core/crypto";
import { appendAuditLog } from "@/core/audit/chain";
import { requirePlatformAdminAction } from "@/core/security/guard";
import { isDuplicateKeyError } from "@/lib/db-errors";

const createPortalSchema = z
  .object({
    tenantId: z.string().uuid(),
    partyId: z.string().uuid(),
    displayName: z.string().min(2).max(140),
    email: z.string().email().max(190),
    password: z.string().min(12).max(128),
    canViewBilling: z.boolean().default(true),
    canViewInventory: z.boolean().default(true),
    canViewUnits: z.boolean().default(true),
    canViewLogistics: z.boolean().default(true),
  })
  .strict();

/**
 * Provisions a scoped `portal_client` login strictly tied to one `core_parties` row.
 * Platform Admin only; logs every grant/toggle/revocation in the SHA3-256 audit chain.
 */
function maskEmailForAudit(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "***";
  return `${local.slice(0, 1)}***@${domain}`;
}

export async function createPortalAccessAction(raw: unknown) {
  const admin = await requirePlatformAdminAction("portal-access:create");
  const input = createPortalSchema.parse(raw);
  const cleanEmail = input.email.trim().toLowerCase();

  // Compute Argon2id outside DB transaction so we never hold a tenants row lock during CPU-heavy hashing
  const passwordHash = await getActiveCryptoProvider().argon2idHash(input.password);

  try {
    const res = await db.transaction(async (tx) => {
      const [tenant] = await tx
        .select({ id: tenants.id, name: tenants.name, slug: tenants.slug })
        .from(tenants)
        .where(eq(tenants.id, input.tenantId))
        .limit(1)
        .for("update");
      if (!tenant) throw new Error("Tenant not found.");

      const [portalMod] = await tx
        .select({ enabled: tenantModules.enabled })
        .from(tenantModules)
        .where(and(eq(tenantModules.tenantId, input.tenantId), eq(tenantModules.moduleKey, "client_portal")))
        .limit(1);
      if (!portalMod?.enabled) {
        throw new Error("Enable the Client Portal module before creating portal client logins.");
      }

      const [quota] = await tx
        .select({ maxUsers: tenantQuotas.maxUsers })
        .from(tenantQuotas)
        .where(eq(tenantQuotas.tenantId, input.tenantId))
        .limit(1);
      const [memberCountRow] = await tx
        .select({ value: count() })
        .from(member)
        .where(eq(member.organizationId, input.tenantId));
      const maxUsers = quota?.maxUsers ?? 25;
      if ((memberCountRow?.value ?? 0) >= maxUsers) {
        throw new Error(`User quota reached (${maxUsers}). Increase tenant maxUsers before adding portal users.`);
      }

      const [party] = await tx
        .select({ id: coreParties.id, name: coreParties.name })
        .from(coreParties)
        .where(and(eq(coreParties.id, input.partyId), eq(coreParties.tenantId, input.tenantId)))
        .limit(1);
      if (!party) throw new Error("Party not found in this tenant.");

      // Ensure matching Better Auth organization row exists
      const [orgRow] = await tx
        .select({ id: organization.id })
        .from(organization)
        .where(eq(organization.id, input.tenantId))
        .limit(1);
      if (!orgRow) {
        await tx.insert(organization).values({
          id: tenant.id,
          name: tenant.name,
          slug: tenant.slug,
        });
      }

      const [existingUser] = await tx
        .select({ id: userTable.id, role: userTable.role })
        .from(userTable)
        .where(eq(userTable.email, cleanEmail))
        .limit(1);
      if (existingUser) {
        throw new Error(`An account with email "${cleanEmail}" already exists.`);
      }

      const userId = nodeCrypto.randomUUID();
      await tx.insert(userTable).values({
        id: userId,
        name: input.displayName.trim(),
        email: cleanEmail,
        emailVerified: true,
        role: "user",
      });
      await tx.insert(account).values({
        id: nodeCrypto.randomUUID(),
        accountId: userId,
        providerId: "credential",
        userId,
        password: passwordHash,
      });
      await tx.insert(member).values({
        id: nodeCrypto.randomUUID(),
        organizationId: input.tenantId,
        userId,
        role: "portal_client",
      });

      const linkId = nodeCrypto.randomUUID();
      await tx.insert(modPortalAccessLinks).values({
        id: linkId,
        tenantId: input.tenantId,
        userId,
        partyId: input.partyId,
        displayName: input.displayName.trim(),
        canViewBilling: input.canViewBilling,
        canViewInventory: input.canViewInventory,
        canViewUnits: input.canViewUnits,
        canViewLogistics: input.canViewLogistics,
        active: true,
      });

      await appendAuditLog(
        {
          tenantId: input.tenantId,
          actorUserId: admin.userId,
          actorRole: "platform_admin",
          action: "portal.access_created",
          resourceType: "mod_portal_access_link",
          resourceId: linkId,
          ipAddress: admin.ipAddress,
          userAgent: admin.userAgent,
          payload: {
            userId,
            emailMasked: maskEmailForAudit(cleanEmail),
            partyId: input.partyId,
            partyName: party.name,
            canViewBilling: input.canViewBilling,
            canViewInventory: input.canViewInventory,
            canViewUnits: input.canViewUnits,
            canViewLogistics: input.canViewLogistics,
          },
        },
        tx,
      );

      return { ok: true, id: linkId, email: cleanEmail };
    });

    revalidatePath(`/platform-admin/tenants/${input.tenantId}`);
    return res;
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw new Error(`A portal account for "${cleanEmail}" already exists.`);
    }
    throw err;
  }
}

const togglePortalSchema = z
  .object({
    tenantId: z.string().uuid(),
    id: z.string().uuid(),
    active: z.boolean(),
  })
  .strict();

export async function togglePortalAccessAction(raw: unknown) {
  const admin = await requirePlatformAdminAction("portal-access:toggle");
  const input = togglePortalSchema.parse(raw);

  await db.transaction(async (tx) => {
    await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, input.tenantId)).limit(1).for("update");
    const [existing] = await tx
      .select({
        id: modPortalAccessLinks.id,
        userId: modPortalAccessLinks.userId,
        displayName: modPortalAccessLinks.displayName,
      })
      .from(modPortalAccessLinks)
      .where(and(eq(modPortalAccessLinks.id, input.id), eq(modPortalAccessLinks.tenantId, input.tenantId)))
      .limit(1);
    if (!existing) throw new Error("Portal access link not found.");

    await tx
      .update(modPortalAccessLinks)
      .set({ active: input.active })
      .where(and(eq(modPortalAccessLinks.id, input.id), eq(modPortalAccessLinks.tenantId, input.tenantId)));

    // Immediately terminate active Better Auth sessions & block sign-in when paused
    if (!input.active) {
      await tx.delete(sessionTable).where(eq(sessionTable.userId, existing.userId));
      await tx.update(userTable).set({ banned: true }).where(eq(userTable.id, existing.userId));
    } else {
      await tx.update(userTable).set({ banned: false }).where(eq(userTable.id, existing.userId));
    }

    await appendAuditLog(
      {
        tenantId: input.tenantId,
        actorUserId: admin.userId,
        actorRole: "platform_admin",
        action: input.active ? "portal.access_resumed" : "portal.access_paused",
        resourceType: "mod_portal_access_link",
        resourceId: input.id,
        ipAddress: admin.ipAddress,
        userAgent: admin.userAgent,
        payload: { displayName: existing.displayName, active: input.active },
      },
      tx,
    );
  });

  revalidatePath(`/platform-admin/tenants/${input.tenantId}`);
  return { ok: true };
}

const revokePortalSchema = z
  .object({
    tenantId: z.string().uuid(),
    id: z.string().uuid(),
  })
  .strict();

export async function revokePortalAccessAction(raw: unknown) {
  const admin = await requirePlatformAdminAction("portal-access:revoke");
  const input = revokePortalSchema.parse(raw);

  await db.transaction(async (tx) => {
    await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, input.tenantId)).limit(1).for("update");
    const [existing] = await tx
      .select({
        id: modPortalAccessLinks.id,
        userId: modPortalAccessLinks.userId,
        displayName: modPortalAccessLinks.displayName,
      })
      .from(modPortalAccessLinks)
      .where(and(eq(modPortalAccessLinks.id, input.id), eq(modPortalAccessLinks.tenantId, input.tenantId)))
      .limit(1);
    if (!existing) throw new Error("Portal access link not found.");

    await tx
      .delete(modPortalAccessLinks)
      .where(and(eq(modPortalAccessLinks.id, input.id), eq(modPortalAccessLinks.tenantId, input.tenantId)));

    await tx
      .delete(member)
      .where(
        and(
          eq(member.organizationId, input.tenantId),
          eq(member.userId, existing.userId),
          eq(member.role, "portal_client"),
        ),
      );
    // Kill live Better Auth sessions and ban the revoked portal login immediately
    await tx.delete(sessionTable).where(eq(sessionTable.userId, existing.userId));
    await tx
      .update(userTable)
      .set({ banned: true, banReason: "Portal access revoked" })
      .where(eq(userTable.id, existing.userId));

    await appendAuditLog(
      {
        tenantId: input.tenantId,
        actorUserId: admin.userId,
        actorRole: "platform_admin",
        action: "portal.access_revoked",
        resourceType: "mod_portal_access_link",
        resourceId: input.id,
        ipAddress: admin.ipAddress,
        userAgent: admin.userAgent,
        payload: { displayName: existing.displayName },
      },
      tx,
    );
  });

  revalidatePath(`/platform-admin/tenants/${input.tenantId}`);
  return { ok: true };
}
