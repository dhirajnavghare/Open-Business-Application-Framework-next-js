import { constants as fsConstants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getEnv } from "@/lib/env";

export type StorageDriver = "local" | "s3";

export interface StorageAdapter {
  driver: StorageDriver;
  put(key: string, data: Buffer, mimeType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
  getSignedDownloadUrl?(key: string, expiresInSeconds: number): Promise<string>;
}

async function assertSafeLocalKey(baseDir: string, key: string): Promise<string> {
  if (!key || key.includes("\0") || key.includes("\\") || path.isAbsolute(key)) {
    throw new Error("Invalid storage key.");
  }
  const segments = key.split("/");
  if (segments.some((s) => !s || s === "." || s === "..")) {
    throw new Error("Path traversal attempt blocked.");
  }
  const resolvedBase = path.resolve(baseDir);
  const resolved = path.resolve(resolvedBase, ...segments);
  if (!resolved.startsWith(resolvedBase + path.sep)) {
    throw new Error("Path traversal attempt blocked.");
  }
  try {
    const baseStat = await fs.lstat(resolvedBase);
    if (baseStat.isSymbolicLink()) {
      throw new Error("Symlink escape blocked.");
    }
    const realBase = await fs.realpath(resolvedBase);
    // Walk upward to the nearest existing ancestor so symlink escapes are blocked even before leaf dirs exist
    let probe = path.dirname(resolved);
    while (true) {
      try {
        const ancestorReal = await fs.realpath(probe);
        if (!ancestorReal.startsWith(realBase + path.sep) && ancestorReal !== realBase) {
          throw new Error("Symlink escape blocked.");
        }
        break;
      } catch (ancestorErr) {
        if ((ancestorErr as NodeJS.ErrnoException).code !== "ENOENT") {
          throw ancestorErr;
        }
        const parent = path.dirname(probe);
        if (parent === probe || probe === resolvedBase) break;
        probe = parent;
      }
    }
    try {
      const stat = await fs.lstat(resolved);
      if (stat.isSymbolicLink()) {
        throw new Error("Symlink escape blocked.");
      }
      const targetReal = await fs.realpath(resolved);
      if (!targetReal.startsWith(realBase + path.sep)) {
        throw new Error("Symlink escape blocked.");
      }
    } catch (targetErr) {
      if ((targetErr as NodeJS.ErrnoException).code !== "ENOENT") {
        throw targetErr;
      }
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
      throw err;
    }
  }
  return resolved;
}

function createLocalAdapter(uploadDir: string): StorageAdapter {
  const baseDir = path.resolve(/*turbopackIgnore: true*/ process.cwd(), uploadDir);
  return {
    driver: "local",
    async put(key, data) {
      const target = await assertSafeLocalKey(baseDir, key);
      await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
      const flags =
        fsConstants.O_WRONLY |
        fsConstants.O_CREAT |
        fsConstants.O_TRUNC |
        (fsConstants.O_NOFOLLOW ?? 0);
      const fh = await fs.open(target, flags, 0o600);
      try {
        await fh.writeFile(data);
      } finally {
        await fh.close();
      }
    },
    async get(key) {
      const target = await assertSafeLocalKey(baseDir, key);
      return fs.readFile(target);
    },
    async delete(key) {
      const target = await assertSafeLocalKey(baseDir, key);
      await fs.rm(target, { force: true });
    },
  };
}

function createS3Adapter(): StorageAdapter {
  const env = getEnv();
  if (!env.S3_BUCKET || !env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY) {
    throw new Error("S3 storage driver selected but S3_BUCKET/credentials are incomplete.");
  }
  const client = new S3Client({
    region: env.S3_REGION || "auto",
    endpoint: env.S3_ENDPOINT || undefined,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    credentials: {
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    },
  });
  const bucket = env.S3_BUCKET;

  const validateS3Key = (key: string) => {
    if (!key || key.includes("\0") || key.includes("\\") || path.isAbsolute(key)) {
      throw new Error("Invalid storage key.");
    }
    if (key.split("/").some((s) => !s || s === "." || s === "..")) {
      throw new Error("Invalid storage key.");
    }
  };

  return {
    driver: "s3",
    async put(key, data, mimeType) {
      validateS3Key(key);
      await client.send(
        new PutObjectCommand({ Bucket: bucket, Key: key, Body: data, ContentType: mimeType }),
      );
    },
    async get(key) {
      validateS3Key(key);
      const out = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      const bytes = await out.Body?.transformToByteArray();
      if (!bytes) throw new Error(`Object not found in S3: ${key}`);
      return Buffer.from(bytes);
    },
    async delete(key) {
      validateS3Key(key);
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
    async getSignedDownloadUrl(key, expiresInSeconds) {
      validateS3Key(key);
      const safeTtl = Math.max(60, Math.min(3600, Math.floor(expiresInSeconds || 300)));
      return getSignedUrl(
        client,
        new GetObjectCommand({
          Bucket: bucket,
          Key: key,
          ResponseContentDisposition: "attachment",
        }),
        { expiresIn: safeTtl },
      );
    },
  };
}

let cachedAdapter: StorageAdapter | null = null;

export function getStorageAdapter(): StorageAdapter {
  if (cachedAdapter) return cachedAdapter;
  const env = getEnv();
  cachedAdapter =
    env.STORAGE_DRIVER === "s3"
      ? createS3Adapter()
      : createLocalAdapter(env.UPLOAD_DIR || "./storage/uploads");
  return cachedAdapter;
}
