"use server";

import { requireActionContext } from "@/core/security/guard";

export async function pingPortalSessionAction() {
  const ctx = await requireActionContext({
    moduleKey: "client_portal",
    permission: "read",
    allowPortal: true,
    rateLimitBucket: "portal:ping",
  });
  return { ok: true, tenantId: ctx.tenantId, role: ctx.tenantRole };
}
