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

// Prune -> count -> add must happen in one Redis transaction; a pipeline only
// batches commands and still lets two concurrent requests read the same count.
const SLIDING_WINDOW_SCRIPT = `
local key = KEYS[1]
local windowStart = tonumber(ARGV[1])
local now = tonumber(ARGV[2])
local member = ARGV[3]
local windowMs = tonumber(ARGV[4])
local limit = tonumber(ARGV[5])
redis.call('ZREMRANGEBYSCORE', key, 0, windowStart)
local count = redis.call('ZCARD', key)
if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  return {0, count, tonumber(oldest[2])}
end
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, windowMs)
return {1, count + 1, now}
`;

async function checkUpstashRateLimit(
  { key, limit, windowMs }: RateLimitConfig,
  redisUrl: string,
  redisToken: string
): Promise<RateLimitResult> {
  const now = Date.now();
  const windowStart = now - windowMs;
  const member = `${now}-${Math.random().toString(36).slice(2, 10)}`;
  const redisKey = `rl:${key}`;

  const res = await fetch(redisUrl.replace(/\/+$/, ""), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${redisToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify([
      "EVAL",
      SLIDING_WINDOW_SCRIPT,
      "1",
      redisKey,
      String(windowStart),
      String(now),
      member,
      String(windowMs),
      String(limit),
    ]),
    cache: "no-store",
  });

  if (!res.ok) {
    throw new Error(`Upstash HTTP ${res.status}`);
  }

  const payload = (await res.json()) as { result?: unknown; error?: string };
  if (payload.error || !Array.isArray(payload.result)) {
    throw new Error(payload.error || "Upstash EVAL returned no result");
  }

  const allowed = Number(payload.result[0]) === 1;
  const count = Number(payload.result[1] ?? 0);
  const anchor = Number(payload.result[2] ?? now);

  if (!allowed) {
    const resetMs = anchor + windowMs;
    return {
      allowed: false,
      limit,
      remaining: 0,
      resetAt: Math.ceil(resetMs / 1000),
      retryAfterSeconds: Math.max(1, Math.ceil((resetMs - now) / 1000)),
    };
  }

  return {
    allowed: true,
    limit,
    remaining: Math.max(0, limit - count),
    resetAt: Math.ceil((now + windowMs) / 1000),
    retryAfterSeconds: 0,
  };
}

let lastRedisFailureLogAt = 0;
const REDIS_FAILURE_LOG_INTERVAL_MS = 60_000;

export async function checkRateLimit(config: RateLimitConfig): Promise<RateLimitResult> {
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL || "";
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN || "";

  if (redisUrl && redisToken && !redisUrl.includes("your_")) {
    try {
      return await checkUpstashRateLimit(config, redisUrl, redisToken);
    } catch (err) {
      // Fail over cleanly to local sliding window if Redis is transiently
      // unreachable. Log at most once a minute so an outage doesn't flood logs.
      const now = Date.now();
      if (now - lastRedisFailureLogAt >= REDIS_FAILURE_LOG_INTERVAL_MS) {
        lastRedisFailureLogAt = now;
        console.error(
          "[rate-limit] Upstash unavailable, using in-memory fallback:",
          err instanceof Error ? err.message : err
        );
      }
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
    // Rightmost entry is the one appended by the platform proxy; the prefix
    // can be client-supplied and spoofed.
    const last = forwarded
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean)
      .pop();
    if (last) return last;
  }

  const cfIp = headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  return "127.0.0.1";
}
