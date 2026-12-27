import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { coreRateLimits } from "@/db/schema";

/**
 * Redis-free sliding-window rate limiter backed by MariaDB/MySQL
 * with a bounded in-memory LRU cache to minimize DB writes on Hostinger shared hosting.
 */
type MemoryBucket = {
  windowStart: number;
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
  const expiresAt = windowStart + params.windowMs;
  const key = `${params.bucketKey}:${windowStart}`.slice(0, 190);

  const cached = lruGet(key);
  if (cached && cached.count >= params.limit) {
    return {
      allowed: false,
      remaining: 0,
      resetAtMs: expiresAt,
    };
  }

  let newCount = (cached?.count ?? 0) + 1;

  if (params.persistToDb !== false) {
    try {
      await db
        .insert(coreRateLimits)
        .values({
          bucketKey: key,
          windowStart,
          hitCount: 1,
          expiresAt,
        })
        .onDuplicateKeyUpdate({
          set: {
            hitCount: sql`${coreRateLimits.hitCount} + 1`,
          },
        });
      const [row] = await db
        .select({ hitCount: coreRateLimits.hitCount })
        .from(coreRateLimits)
        .where(eq(coreRateLimits.bucketKey, key))
        .limit(1);
      if (row) newCount = row.hitCount;
    } catch {
      // Fall back gracefully to in-memory LRU if DB is temporarily busy
    }
  }

  lruSet(key, { windowStart, count: newCount, expiresAt });

  return {
    allowed: newCount <= params.limit,
    remaining: Math.max(0, params.limit - newCount),
    resetAtMs: expiresAt,
  };
}
