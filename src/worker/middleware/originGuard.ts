import type { MiddlewareHandler } from 'hono';
import { applySecurityHeaders } from './securityHeaders.ts';

export const ALLOWED_ORIGINS: ReadonlySet<string> = new Set([
  'https://xqc-ai-arcade-studio.alshareefsalehalfadel.workers.dev',
  'http://127.0.0.1:8787',
  'http://localhost:8787',
  'http://localhost:5173',
]);

const MUTATING_METHODS: ReadonlySet<string> = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

function appendVary(headers: Headers, token: string): void {
  const existing = headers.get('Vary');
  if (!existing) {
    headers.set('Vary', token);
    return;
  }
  const parts = existing
    .split(',')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  if (!parts.includes(token.toLowerCase())) {
    headers.set('Vary', `${existing}, ${token}`);
  }
}

export function isAllowedOrigin(origin: string, requestUrl: string): boolean {
  if (!origin) return false;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const reqOrigin = new URL(requestUrl).origin;
    return origin === reqOrigin;
  } catch {
    return false;
  }
}

function isJsonContentType(contentType: string | undefined): boolean {
  if (!contentType) return false;
  const normalized = contentType.trim().toLowerCase();
  if (normalized === 'application/json') return true;
  return normalized.startsWith('application/json;');
}

function jsonErrorResponse(message: string, status: number): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
  });
  applySecurityHeaders(headers);
  return new Response(JSON.stringify({ error: message }), { status, headers });
}

export const originGuardMiddleware: MiddlewareHandler = async (c, next) => {
  const origin = c.req.header('origin');
  const method = c.req.method.toUpperCase();

  if (method === 'OPTIONS') {
    if (!origin || !isAllowedOrigin(origin, c.req.url)) {
      return jsonErrorResponse('Origin not allowed', 403);
    }
    const headers = new Headers({
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '600',
    });
    appendVary(headers, 'Origin');
    applySecurityHeaders(headers);
    return new Response(null, { status: 204, headers });
  }

  let validatedOrigin: string | null = null;
  if (origin !== undefined) {
    if (!isAllowedOrigin(origin, c.req.url)) {
      return jsonErrorResponse('Origin not allowed', 403);
    }
    validatedOrigin = origin;
  }

  if (MUTATING_METHODS.has(method) && !isJsonContentType(c.req.header('content-type'))) {
    return jsonErrorResponse('Content-Type must be application/json', 415);
  }

  await next();

  if (validatedOrigin) {
    try {
      c.res.headers.set('Access-Control-Allow-Origin', validatedOrigin);
      appendVary(c.res.headers, 'Origin');
    } catch {
      const headers = new Headers(c.res.headers);
      headers.set('Access-Control-Allow-Origin', validatedOrigin);
      appendVary(headers, 'Origin');
      applySecurityHeaders(headers);
      const body = c.res.status === 204 || c.res.status === 304 ? null : c.res.body;
      c.res = new Response(body, {
        status: c.res.status,
        statusText: c.res.statusText,
        headers,
      });
    }
  }
};

export type SafeJsonReadResult =
  | { ok: true; data: unknown }
  | { ok: false; status: 400 | 413; error: string };

export async function readSafeJsonBody(
  request: Request,
  maxBytes: number,
): Promise<SafeJsonReadResult> {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      return { ok: false, status: 413, error: 'Payload too large' };
    }
  }

  let rawBytes: Uint8Array;

  if (request.body) {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;

        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => undefined);
          return { ok: false, status: 413, error: 'Payload too large' };
        }
        chunks.push(value);
      }
    } catch {
      return { ok: false, status: 400, error: 'Invalid JSON payload' };
    }

    rawBytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      rawBytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
  } else {
    const buffer = await request.arrayBuffer();
    if (buffer.byteLength > maxBytes) {
      return { ok: false, status: 413, error: 'Payload too large' };
    }
    rawBytes = new Uint8Array(buffer);
  }

  if (rawBytes.byteLength === 0) {
    return { ok: false, status: 400, error: 'Invalid JSON payload' };
  }

  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(rawBytes);
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON payload' };
  }

  try {
    const data: unknown = JSON.parse(text);
    return { ok: true, data };
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON payload' };
  }
}
