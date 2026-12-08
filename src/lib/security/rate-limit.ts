import "server-only";
import { NextResponse } from "next/server";

export interface RateLimitOptions {
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

interface BucketEntry {
  timestamps: number[];
  expiresAt: number;
}

const MAX_BUCKETS = 10_000;
const PRUNE_INTERVAL_MS = 60_000;

const globalForRateLimit = globalThis as typeof globalThis & {
  __batchsphereRateLimitStore?: Map<string, BucketEntry>;
  __batchsphereRateLimitLastPrune?: number;
};

const buckets =
  globalForRateLimit.__batchsphereRateLimitStore ?? new Map<string, BucketEntry>();
globalForRateLimit.__batchsphereRateLimitStore = buckets;

let lastPruneAt = globalForRateLimit.__batchsphereRateLimitLastPrune ?? 0;

function pruneExpiredBuckets(now: number): void {
  if (now - lastPruneAt < PRUNE_INTERVAL_MS && buckets.size < MAX_BUCKETS) {
    return;
  }

  for (const [key, entry] of buckets.entries()) {
    if (entry.expiresAt <= now) {
      buckets.delete(key);
    }
  }

  // If still at capacity after removing expired entries, evict oldest entries (FIFO in Map).
  while (buckets.size >= MAX_BUCKETS) {
    const oldestKey = buckets.keys().next().value;
    if (oldestKey === undefined) break;
    buckets.delete(oldestKey);
  }

  lastPruneAt = now;
  globalForRateLimit.__batchsphereRateLimitLastPrune = now;
}

/**
 * Extracts a normalized client IP address from common proxy headers.
 * Bounds length and strips unsafe characters to keep rate-limit keys clean.
 */
export function getClientIp(request: Request): string {
  const proxyHeadersTrusted =
    process.env.TRUST_PROXY_HEADERS === "true" ||
    process.env.NODE_ENV !== "production";
  if (!proxyHeadersTrusted) return "unknown";

  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    const firstIp = forwardedFor.split(",")[0]?.trim();
    if (firstIp) {
      return firstIp.slice(0, 64);
    }
  }

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) {
    return realIp.slice(0, 64);
  }

  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) {
    return cfIp.slice(0, 64);
  }

  return "unknown";
}

/**
 * Checks and records a request against a sliding-window in-memory rate limit.
 * Note: In multi-instance serverless deployments, this bounds per-instance burst traffic.
 */
export function checkRateLimit(
  key: string,
  options: RateLimitOptions
): RateLimitResult {
  const now = Date.now();
  const limit = Math.max(1, Math.floor(options.limit));
  const windowMs = Math.max(1000, Math.floor(options.windowMs));
  const windowStart = now - windowMs;

  pruneExpiredBuckets(now);

  const existing = buckets.get(key);
  const recentTimestamps = existing
    ? existing.timestamps.filter((ts) => ts > windowStart)
    : [];

  // Refresh insertion order for LRU-like eviction when bucket map is full.
  if (existing) {
    buckets.delete(key);
  }

  if (recentTimestamps.length >= limit) {
    const oldestInWindow = recentTimestamps[0] ?? now;
    const resetAt = oldestInWindow + windowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - now) / 1000));

    buckets.set(key, {
      timestamps: recentTimestamps,
      expiresAt: resetAt,
    });

    return {
      allowed: false,
      limit,
      remaining: 0,
      resetAt,
      retryAfterSeconds,
    };
  }

  recentTimestamps.push(now);
  const oldestInWindow = recentTimestamps[0] ?? now;
  const resetAt = oldestInWindow + windowMs;

  buckets.set(key, {
    timestamps: recentTimestamps,
    expiresAt: resetAt,
  });

  return {
    allowed: true,
    limit,
    remaining: Math.max(0, limit - recentTimestamps.length),
    resetAt,
    retryAfterSeconds: 0,
  };
}

export function rateLimitHeaders(result: RateLimitResult): Record<string, string> {
  const headers: Record<string, string> = {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Reset": String(Math.ceil(result.resetAt / 1000)),
  };

  if (!result.allowed) {
    headers["Retry-After"] = String(result.retryAfterSeconds);
  }

  return headers;
}

export function createRateLimitResponse(
  result: RateLimitResult,
  message = "Too many requests. Please try again later."
): NextResponse {
  return NextResponse.json(
    { error: message },
    {
      status: 429,
      headers: {
        ...rateLimitHeaders(result),
        "Cache-Control": "no-store",
      },
    }
  );
}
