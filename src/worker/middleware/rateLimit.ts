import type { MiddlewareHandler } from 'hono';
import { applySecurityHeaders } from './securityHeaders.ts';

export interface RateLimitBindings {
  DB: D1Database;
}

export interface RateLimitOptions {
  routeScope: string;
  limit?: number;
  windowSeconds?: number;
  nowFn?: () => number;
}

interface RateLimitRow {
  request_count: number;
  window_start: number;
}

export const DEFAULT_RATE_LIMIT = 20;
export const DEFAULT_WINDOW_SECONDS = 60;

const encoder = new TextEncoder();

export async function hashBucketKey(routeScope: string, ip: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(`${routeScope}:${ip}`));
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const byte = bytes[i];
    if (byte !== undefined) {
      hex += byte.toString(16).padStart(2, '0');
    }
  }
  return hex.slice(0, 40);
}

/**
 * Strictly derives the client IP from CF-Connecting-IP only.
 * Never reads X-Forwarded-For or X-Real-IP to avoid header spoofing.
 */
export function getClientIp(request: Request): string {
  const cfIp = request.headers.get('cf-connecting-ip')?.trim();
  if (cfIp && cfIp.length > 0 && cfIp.length <= 64) {
    return cfIp;
  }
  return '127.0.0.1';
}

export function createRateLimiter<E extends { Bindings: RateLimitBindings }>(
  options: RateLimitOptions,
): MiddlewareHandler<E> {
  const limit = options.limit ?? DEFAULT_RATE_LIMIT;
  const windowSeconds = options.windowSeconds ?? DEFAULT_WINDOW_SECONDS;
  const nowFn = options.nowFn ?? (() => Math.floor(Date.now() / 1000));

  return async (c, next) => {
    const ip = getClientIp(c.req.raw);
    const bucketKey = await hashBucketKey(options.routeScope, ip);
    const nowSec = nowFn();
    const windowStart = Math.floor(nowSec / windowSeconds) * windowSeconds;

    const row = await c.env.DB.prepare(
      `INSERT INTO rate_limits (bucket_key, window_start, request_count)
       VALUES (?, ?, 1)
       ON CONFLICT(bucket_key) DO UPDATE SET
         request_count = CASE
           WHEN window_start = excluded.window_start THEN request_count + 1
           ELSE 1
         END,
         window_start = excluded.window_start
       RETURNING request_count, window_start`,
    )
      .bind(bucketKey, windowStart)
      .first<RateLimitRow>();

    if (!row) {
      const headers = new Headers({
        'Content-Type': 'application/json; charset=utf-8',
      });
      applySecurityHeaders(headers);
      return new Response(JSON.stringify({ error: 'Internal server error' }), {
        status: 500,
        headers,
      });
    }

    if (row.request_count > limit) {
      const retryAfter = Math.max(1, row.window_start + windowSeconds - nowSec);
      const headers = new Headers({
        'Content-Type': 'application/json; charset=utf-8',
        'Retry-After': String(retryAfter),
      });
      applySecurityHeaders(headers);
      return new Response(JSON.stringify({ error: 'Rate limit exceeded' }), {
        status: 429,
        headers,
      });
    }

    await next();
  };
}
