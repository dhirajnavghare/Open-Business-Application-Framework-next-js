import nodeCrypto from "node:crypto";
import { and, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { coreRateLimits } from "@/db/schema";
import { logger } from "@/lib/logger";

/**
 * Redis-free weighted sliding-window rate limiter backed by MariaDB/MySQL
 * with a bounded in-memory LRU cache to minimize DB writes on Hostinger shared hosting.
 * - Hashes bucket keys with SHA-256 before appending windowStart so long keys never truncate windowStart.
 * - Uses previous-window linear weighting to eliminate fixed-window 2x boundary bursts.
 */
type MemoryBucket = {
  count: number;
  expiresAt: number;
};

const MAX_LRU_ENTRIES = 2000;
const memoryCache = new Map<string, MemoryBucket>();

function lruGet(key: string): MemoryBucket | undefined {
  const item = memoryCache.get(key);
  if (!item) return undefined;
  if (item.expiresAt <= Date.now()) {
    memoryCache.delete(key);
    return undefined;
  }
  memoryCache.delete(key);
  memoryCache.set(key, item);
  return item;
}

function lruSet(key: string, value: MemoryBucket): void {
  if (memoryCache.has(key)) memoryCache.delete(key);
  memoryCache.set(key, value);
  if (memoryCache.size > MAX_LRU_ENTRIES) {
    const oldest = memoryCache.keys().next().value;
    if (oldest) memoryCache.delete(oldest);
  }
}

function buildWindowKey(bucketKey: string, windowStart: number): string {
  const hash = nodeCrypto.createHash("sha256").update(bucketKey).digest("hex").slice(0, 48);
  return `rl:${hash}:${windowStart}`;
}

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  resetAtMs: number;
};

export async function checkRateLimit(params: {
  bucketKey: string;
  limit: number;
  windowMs: number;
  persistToDb?: boolean;
}): Promise<RateLimitResult> {
  const now = Date.now();
  const windowStart = Math.floor(now / params.windowMs) * params.windowMs;
  const prevWindowStart = windowStart - params.windowMs;
  const expiresAt = windowStart + params.windowMs * 2;
  const elapsedFraction = (now - windowStart) / params.windowMs;
  const prevWeight = Math.max(0, 1 - elapsedFraction);

  const currKey = buildWindowKey(params.bucketKey, windowStart);
  const prevKey = buildWindowKey(params.bucketKey, prevWindowStart);

  const cachedCurr = lruGet(currKey);
  const cachedPrev = lruGet(prevKey);
  const cachedEstimate = (cachedCurr?.count ?? 0) + Math.floor((cachedPrev?.count ?? 0) * prevWeight);
  if (cachedEstimate >= params.limit) {
    return { allowed: false, remaining: 0, resetAtMs: windowStart + params.windowMs };
  }

  let currCount = (cachedCurr?.count ?? 0) + 1;
  let prevCount = cachedPrev?.count ?? 0;

  if (params.persistToDb !== false) {
    try {
      await db
        .insert(coreRateLimits)
        .values({
          bucketKey: currKey,
          windowStart,
          hitCount: 1,
          expiresAt,
        })
        .onDuplicateKeyUpdate({
          set: { hitCount: sql`${coreRateLimits.hitCount} + 1` },
        });
      const rows = await db
        .select({ bucketKey: coreRateLimits.bucketKey, hitCount: coreRateLimits.hitCount })
        .from(coreRateLimits)
        .where(
          and(
            sql`${coreRateLimits.bucketKey} IN (${currKey}, ${prevKey})`,
          ),
        );
      for (const r of rows) {
        if (r.bucketKey === currKey) currCount = r.hitCount;
        if (r.bucketKey === prevKey) prevCount = r.hitCount;
      }
      lruSet(prevKey, { count: prevCount, expiresAt });
    } catch (err) {
      logger.warn({ err, bucket: params.bucketKey }, "Rate limiter DB fallback to in-memory LRU");
    }
  }

  lruSet(currKey, { count: currCount, expiresAt });
  const weighted = currCount + Math.floor(prevCount * prevWeight);

  return {
    allowed: weighted <= params.limit,
    remaining: Math.max(0, params.limit - weighted),
    resetAtMs: windowStart + params.windowMs,
  };
}

export async function pruneExpiredRateLimits(): Promise<number> {
  const now = Date.now();
  const [res] = await db.delete(coreRateLimits).where(lt(coreRateLimits.expiresAt, now));
  return Number((res as { affectedRows?: number })?.affectedRows ?? 0);
}
