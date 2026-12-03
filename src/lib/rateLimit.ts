export interface RateLimitConfig {
  key: string;
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number; // Unix epoch in seconds
  retryAfterSeconds: number;
}

const MAX_BUCKETS = 5000;
const memoryBuckets = new Map<string, number[]>();

function pruneBucketsIfNeeded(now: number, maxAgeMs: number) {
  if (memoryBuckets.size < MAX_BUCKETS) return;
  for (const [k, timestamps] of memoryBuckets.entries()) {
    const latest = timestamps[timestamps.length - 1] ?? 0;
    if (now - latest > maxAgeMs || memoryBuckets.size >= MAX_BUCKETS) {
      memoryBuckets.delete(k);
    }
    if (memoryBuckets.size < MAX_BUCKETS * 0.8) break;
  }
}

function checkMemoryRateLimit({ key, limit, windowMs }: RateLimitConfig): RateLimitResult {
  const now = Date.now();
  const windowStart = now - windowMs;

  pruneBucketsIfNeeded(now, windowMs);

  const existing = memoryBuckets.get(key) || [];
  const active = existing.filter((ts) => ts > windowStart);

  if (active.length >= limit) {
    const oldest = active[0] ?? now;
    const resetMs = oldest + windowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((resetMs - now) / 1000));
    // Refresh insertion order for basic LRU behavior
    memoryBuckets.delete(key);
    memoryBuckets.set(key, active);
    return {
      allowed: false,
      limit,
      remaining: 0,
      resetAt: Math.ceil(resetMs / 1000),
      retryAfterSeconds,
    };
  }

  active.push(now);
  memoryBuckets.delete(key);
  memoryBuckets.set(key, active);

  const oldest = active[0] ?? now;
  const resetMs = oldest + windowMs;
  return {
    allowed: true,
    limit,
    remaining: Math.max(0, limit - active.length),
    resetAt: Math.ceil(resetMs / 1000),
    retryAfterSeconds: 0,
  };
}

async function checkUpstashRateLimit(
  { key, limit, windowMs }: RateLimitConfig,
  redisUrl: string,
  redisToken: string
): Promise<RateLimitResult> {
  const now = Date.now();
  const windowStart = now - windowMs;
  const member = `${now}-${Math.random().toString(36).slice(2, 10)}`;
  const redisKey = `rl:${key}`;

  // Atomic sliding-window log via Upstash REST pipeline
  const pipeline = [
    ["ZREMRANGEBYSCORE", redisKey, 0, windowStart],
    ["ZCARD", redisKey],
    ["ZADD", redisKey, now, member],
    ["PEXPIRE", redisKey, windowMs],
  ];

  const res = await fetch(`${redisUrl.replace(/\/+$/, "")}/pipeline`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${redisToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(pipeline),
    cache: "no-store",
  });

  if (!res.ok) {
    throw new Error(`Upstash HTTP ${res.status}`);
  }

  const results = (await res.json()) as Array<{ result?: number; error?: string }>;
  const countBeforeAdd = Number(results?.[1]?.result ?? 0);
  const resetAt = Math.ceil((now + windowMs) / 1000);

  if (countBeforeAdd >= limit) {
    // Clean up our speculative member so blocked retries don't extend the lockout
    void fetch(`${redisUrl.replace(/\/+$/, "")}/zrem/${encodeURIComponent(redisKey)}/${encodeURIComponent(member)}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${redisToken}` },
      cache: "no-store",
    }).catch(() => {});

    return {
      allowed: false,
      limit,
      remaining: 0,
      resetAt,
      retryAfterSeconds: Math.max(1, Math.ceil(windowMs / 1000)),
    };
  }

  return {
    allowed: true,
    limit,
    remaining: Math.max(0, limit - (countBeforeAdd + 1)),
    resetAt,
    retryAfterSeconds: 0,
  };
}

export async function checkRateLimit(config: RateLimitConfig): Promise<RateLimitResult> {
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL || "";
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN || "";

  if (redisUrl && redisToken && !redisUrl.includes("your_")) {
    try {
      return await checkUpstashRateLimit(config, redisUrl, redisToken);
    } catch {
      // Fail over cleanly to local sliding window if Redis is transiently unreachable
      return checkMemoryRateLimit(config);
    }
  }

  return checkMemoryRateLimit(config);
}

export function getClientIp(headers: Headers): string {
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }

  const cfIp = headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  return "127.0.0.1";
}
