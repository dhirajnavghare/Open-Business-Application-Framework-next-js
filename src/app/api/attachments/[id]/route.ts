import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { coreAttachments, member, tenants } from "@/db/schema";
import { auth } from "@/lib/auth";
import { getStorageAdapter } from "@/core/storage";
import { verifyDownloadToken } from "@/core/security/upload-validation";
import { hasRolePermission, resolveActiveTenantId } from "@/core/security/guard";
import { checkRateLimit } from "@/core/security/rate-limiter";
import { appendAuditLog } from "@/core/audit/chain";
import { logger } from "@/lib/logger";

const uuidSchema = z.string().uuid();

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid attachment ID." }, { status: 400 });
  }

  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const tenantId = await resolveActiveTenantId(session, request.headers);
  if (!tenantId) {
    return NextResponse.json({ error: "Access denied." }, { status: 403 });
  }

  const [liveTenant] = await db
    .select({ status: tenants.status })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);
  if (!liveTenant || liveTenant.status !== "ACTIVE") {
    return NextResponse.json({ error: "Workspace is inactive." }, { status: 403 });
  }

  // Always enforce live membership & block portal_client even when a signed token is supplied
  const globalRole = String((session.user as { role?: string }).role ?? "user");
  if (globalRole !== "platform_admin") {
    const [m] = await db
      .select({ role: member.role })
      .from(member)
      .where(and(eq(member.organizationId, tenantId), eq(member.userId, session.user.id)))
      .limit(1);
    if (!m || m.role === "portal_client") {
      return NextResponse.json({ error: "Access denied." }, { status: 403 });
    }
  }

  const rl = await checkRateLimit({
    bucketKey: `attachments:get:${tenantId}:${session.user.id}`,
    limit: 120,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: "Too many download requests. Please wait a minute." }, { status: 429 });
  }

  // Fail closed: require a valid, user-bound HMAC download token
  const token = request.nextUrl.searchParams.get("token");
  if (!token || !verifyDownloadToken(id, tenantId, token, session.user.id)) {
    return NextResponse.json({ error: "Valid signed download token required." }, { status: 403 });
  }

  const [att] = await db
    .select()
    .from(coreAttachments)
    .where(and(eq(coreAttachments.id, id), eq(coreAttachments.tenantId, tenantId)))
    .limit(1);
  if (!att) {
    return NextResponse.json({ error: "Attachment not found." }, { status: 404 });
  }

  const storage = getStorageAdapter();
  const data = await storage.get(att.storageKey);
  const safeName = att.originalName.replace(/[^a-zA-Z0-9._-]/g, "_");

  return new NextResponse(new Uint8Array(data), {
    status: 200,
    headers: {
      "Content-Type": att.mimeType,
      "Content-Disposition": `attachment; filename="${safeName}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store, private",
    },
  });
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid attachment ID." }, { status: 400 });
  }

  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }
  const tenantId = await resolveActiveTenantId(session, request.headers);
  if (!tenantId) {
    return NextResponse.json({ error: "Access denied." }, { status: 403 });
  }

  const [liveTenant] = await db
    .select({ status: tenants.status })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);
  if (!liveTenant || liveTenant.status !== "ACTIVE") {
    return NextResponse.json({ error: "Workspace is inactive." }, { status: 403 });
  }

  const globalRole = String((session.user as { role?: string }).role ?? "user");
  const isPlatformAdmin = globalRole === "platform_admin";
  let role = isPlatformAdmin ? "platform_admin" : "member";
  if (!isPlatformAdmin) {
    const [m] = await db
      .select({ role: member.role })
      .from(member)
      .where(and(eq(member.organizationId, tenantId), eq(member.userId, session.user.id)))
      .limit(1);
    if (!m || m.role === "portal_client") {
      return NextResponse.json({ error: "Access denied." }, { status: 403 });
    }
    role = m.role;
  }

  const rl = await checkRateLimit({
    bucketKey: `attachments:del:${tenantId}:${session.user.id}`,
    limit: 60,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: "Too many delete requests. Please wait a minute." }, { status: 429 });
  }

  const [att] = await db
    .select()
    .from(coreAttachments)
    .where(and(eq(coreAttachments.id, id), eq(coreAttachments.tenantId, tenantId)))
    .limit(1);
  if (!att) {
    return NextResponse.json({ error: "Attachment not found." }, { status: 404 });
  }

  const isUploader = att.uploadedBy === session.user.id;
  if (!hasRolePermission(role, "delete") && !isUploader) {
    return NextResponse.json({ error: "You do not have permission to delete this file." }, { status: 403 });
  }

  await db.transaction(async (tx) => {
    await tx
      .delete(coreAttachments)
      .where(and(eq(coreAttachments.id, att.id), eq(coreAttachments.tenantId, tenantId)));
    await appendAuditLog(
      {
        tenantId,
        actorUserId: session.user.id,
        actorRole: role,
        action: "attachment.deleted",
        resourceType: "core_attachment",
        resourceId: att.id,
        payload: { originalName: att.originalName },
      },
      tx,
    );
  });

  await getStorageAdapter()
    .delete(att.storageKey)
    .catch((err) => {
      logger.error({ err, tenantId, attachmentId: att.id, storageKey: att.storageKey }, "Failed to remove deleted attachment from storage");
    });
  return NextResponse.json({ ok: true });
}
