import nodeCrypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { coreAttachments, member, tenantQuotas, tenants } from "@/db/schema";
import { auth } from "@/lib/auth";
import { getStorageAdapter } from "@/core/storage";
import {
  detectAndValidateMime,
  generateStorageKey,
  signDownloadToken,
} from "@/core/security/upload-validation";
import { hasRolePermission, resolveActiveTenantId } from "@/core/security/guard";
import { getTrustedClientIp } from "@/core/security/client-ip";
import { checkRateLimit } from "@/core/security/rate-limiter";
import { readBytesWithLimit } from "@/core/security/request-body";
import { appendAuditLog } from "@/core/audit/chain";
import { sha3Hex } from "@/core/crypto";
import { logger } from "@/lib/logger";

const MAX_MULTIPART_BYTES = 9 * 1024 * 1024; // 8 MB file + multipart framing overhead

const ALLOWED_ENTITY_TYPES = [
  "invoice",
  "lr",
  "party",
  "item",
  "batch",
  "manifest",
  "pod",
  "booking",
  "unit",
  "gate_entry",
  "rmc_chalan",
  "ipd_admission",
  "lab_referral",
  "event_booking",
  "solar_project",
  "mill_run",
  "gold_scheme",
  "broker_trip",
  "jar_account",
  "tenant_profile",
] as const;

const entityQuerySchema = z.object({
  entityType: z.enum(ALLOWED_ENTITY_TYPES),
  entityId: z.string().min(1).max(64),
});

async function resolveRouteAuth(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user) {
    return { ok: false as const, response: NextResponse.json({ error: "Authentication required." }, { status: 401 }) };
  }
  const tenantId = await resolveActiveTenantId(session, request.headers);
  if (!tenantId) {
    return { ok: false as const, response: NextResponse.json({ error: "No active workspace selected." }, { status: 403 }) };
  }
  const [liveTenant] = await db
    .select({ status: tenants.status })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);
  if (!liveTenant || liveTenant.status !== "ACTIVE") {
    return { ok: false as const, response: NextResponse.json({ error: "Workspace is inactive." }, { status: 403 }) };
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
    if (!m) {
      return { ok: false as const, response: NextResponse.json({ error: "Access denied." }, { status: 403 }) };
    }
    role = m.role;
  }
  // External portal clients must never access internal tenant attachment listings or uploads
  if (role === "portal_client") {
    return { ok: false as const, response: NextResponse.json({ error: "Portal users cannot access internal attachments." }, { status: 403 }) };
  }
  return { ok: true as const, user: session.user, tenantId, role };
}

export async function GET(request: NextRequest) {
  const authRes = await resolveRouteAuth(request);
  if (!authRes.ok) return authRes.response;

  const rl = await checkRateLimit({
    bucketKey: `attachments:list:${authRes.tenantId}:${authRes.user.id}`,
    limit: 120,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: "Too many requests. Please wait a minute." }, { status: 429 });
  }

  const parsed = entityQuerySchema.safeParse({
    entityType: request.nextUrl.searchParams.get("entityType"),
    entityId: request.nextUrl.searchParams.get("entityId"),
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid entityType or entityId." }, { status: 400 });
  }

  const rows = await db
    .select({
      id: coreAttachments.id,
      entityType: coreAttachments.entityType,
      entityId: coreAttachments.entityId,
      originalName: coreAttachments.originalName,
      mimeType: coreAttachments.mimeType,
      sizeBytes: coreAttachments.sizeBytes,
      sha3256: coreAttachments.sha3256,
      createdAt: coreAttachments.createdAt,
    })
    .from(coreAttachments)
    .where(
      and(
        eq(coreAttachments.tenantId, authRes.tenantId),
        eq(coreAttachments.entityType, parsed.data.entityType),
        eq(coreAttachments.entityId, parsed.data.entityId),
      ),
    )
    .orderBy(desc(coreAttachments.createdAt))
    .limit(50);

  return NextResponse.json(
    {
      attachments: rows.map((r) => ({
        ...r,
        downloadUrl: `/api/attachments/${r.id}?token=${encodeURIComponent(
          signDownloadToken(r.id, authRes.tenantId, 300, authRes.user.id),
        )}`,
      })),
    },
    { headers: { "Cache-Control": "no-store, private" } },
  );
}

export async function POST(request: NextRequest) {
  const authRes = await resolveRouteAuth(request);
  if (!authRes.ok) return authRes.response;

  if (!hasRolePermission(authRes.role, "write")) {
    return NextResponse.json({ error: "You do not have permission to upload files." }, { status: 403 });
  }

  const rl = await checkRateLimit({
    bucketKey: `upload:${authRes.tenantId}:${authRes.user.id}`,
    limit: 30,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return NextResponse.json({ error: "Too many uploads. Please wait a minute." }, { status: 429 });
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("multipart/form-data")) {
    return NextResponse.json({ error: "Expected multipart form data." }, { status: 400 });
  }

  // Enforce hard streaming byte ceiling BEFORE parsing FormData into memory
  const bounded = await readBytesWithLimit(request, MAX_MULTIPART_BYTES);
  if (!bounded.ok) return bounded.response;

  let form: FormData;
  try {
    const parser = new Response(new Uint8Array(bounded.data), {
      headers: { "content-type": contentType },
    });
    form = await parser.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart form data." }, { status: 400 });
  }

  const file = form.get("file");
  const entityParsed = entityQuerySchema.safeParse({
    entityType: String(form.get("entityType") ?? ""),
    entityId: String(form.get("entityId") ?? ""),
  });
  if (!(file instanceof File) || !entityParsed.success) {
    return NextResponse.json({ error: "file, entityType, and entityId are required." }, { status: 400 });
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  const mimeCheck = detectAndValidateMime(bytes, file.type);
  if (!mimeCheck.ok) {
    return NextResponse.json({ error: mimeCheck.reason }, { status: 400 });
  }

  const storageKey = generateStorageKey(authRes.tenantId, mimeCheck.ext);
  const storage = getStorageAdapter();
  const safeOriginalName = file.name.replace(/[\r\n\0/\\]/g, "_").slice(0, 200) || `file.${mimeCheck.ext}`;
  const digest = sha3Hex(bytes);
  const id = nodeCrypto.randomUUID();

  let quotaExceeded = false;
  let stored = false;
  try {
    await db.transaction(async (tx) => {
      // Lock tenant row and verify storage quota BEFORE writing bytes to disk/S3
      await tx.select({ id: tenants.id }).from(tenants).where(eq(tenants.id, authRes.tenantId)).limit(1).for("update");
      const [quota] = await tx
        .select({ maxStorageMb: tenantQuotas.maxStorageMb })
        .from(tenantQuotas)
        .where(eq(tenantQuotas.tenantId, authRes.tenantId))
        .limit(1);
      const [usedRow] = await tx
        .select({ totalBytes: sql<number>`COALESCE(SUM(${coreAttachments.sizeBytes}), 0)` })
        .from(coreAttachments)
        .where(eq(coreAttachments.tenantId, authRes.tenantId));
      const maxBytes = (quota?.maxStorageMb ?? 1024) * 1024 * 1024;
      if (Number(usedRow?.totalBytes ?? 0) + bytes.byteLength > maxBytes) {
        quotaExceeded = true;
        throw new Error("QUOTA_EXCEEDED");
      }

      await storage.put(storageKey, bytes, mimeCheck.mime);
      stored = true;

      await tx.insert(coreAttachments).values({
        id,
        tenantId: authRes.tenantId,
        entityType: entityParsed.data.entityType,
        entityId: entityParsed.data.entityId,
        originalName: safeOriginalName,
        mimeType: mimeCheck.mime,
        sizeBytes: bytes.byteLength,
        storageDriver: storage.driver,
        storageKey,
        sha3256: digest,
        uploadedBy: authRes.user.id,
      });
      await appendAuditLog(
        {
          tenantId: authRes.tenantId,
          actorUserId: authRes.user.id,
          actorRole: authRes.role,
          action: "attachment.uploaded",
          resourceType: "core_attachment",
          resourceId: id,
          ipAddress: getTrustedClientIp(request.headers),
          userAgent: request.headers.get("user-agent") ?? null,
          payload: {
            entityType: entityParsed.data.entityType,
            entityId: entityParsed.data.entityId,
            mimeType: mimeCheck.mime,
            sizeBytes: bytes.byteLength,
            sha3256: digest,
          },
        },
        tx,
      );
    });
  } catch (err) {
    if (stored) {
      await storage.delete(storageKey).catch((delErr) => {
        logger.error({ err: delErr, tenantId: authRes.tenantId, attachmentId: id }, "Failed to clean up aborted attachment upload");
      });
    }
    if (quotaExceeded) {
      return NextResponse.json(
        { error: "Storage limit reached for this workspace. Contact your administrator." },
        { status: 413 },
      );
    }
    throw err;
  }

  const downloadUrl = `/api/attachments/${id}?token=${encodeURIComponent(
    signDownloadToken(id, authRes.tenantId, 300, authRes.user.id),
  )}`;

  return NextResponse.json(
    {
      ok: true,
      id,
      originalName: safeOriginalName,
      mimeType: mimeCheck.mime,
      sizeBytes: bytes.byteLength,
      sha3256: digest,
      downloadUrl,
    },
    { status: 201, headers: { "Cache-Control": "no-store, private" } },
  );
}
