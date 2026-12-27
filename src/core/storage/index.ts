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

function assertSafeLocalKey(baseDir: string, key: string): string {
  const normalized = path.posix.normalize(key).replace(/^(\.\.(\/|\\|$))+/, "");
  const resolved = path.resolve(baseDir, normalized);
  const resolvedBase = path.resolve(baseDir);
  if (!resolved.startsWith(resolvedBase + path.sep) && resolved !== resolvedBase) {
    throw new Error("Path traversal attempt blocked.");
  }
  return resolved;
}

function createLocalAdapter(uploadDir: string): StorageAdapter {
  const baseDir = path.resolve(process.cwd(), uploadDir);
  return {
    driver: "local",
    async put(key, data) {
      const target = assertSafeLocalKey(baseDir, key);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, data, { mode: 0o600 });
    },
    async get(key) {
      const target = assertSafeLocalKey(baseDir, key);
      return fs.readFile(target);
    },
    async delete(key) {
      const target = assertSafeLocalKey(baseDir, key);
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

  return {
    driver: "s3",
    async put(key, data, mimeType) {
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: data,
          ContentType: mimeType,
        }),
      );
    },
    async get(key) {
      const out = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      const bytes = await out.Body?.transformToByteArray();
      if (!bytes) throw new Error(`Object not found in S3: ${key}`);
      return Buffer.from(bytes);
    },
    async delete(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
    async getSignedDownloadUrl(key, expiresInSeconds) {
      return getSignedUrl(
        client,
        new GetObjectCommand({ Bucket: bucket, Key: key }),
        { expiresIn: expiresInSeconds },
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
