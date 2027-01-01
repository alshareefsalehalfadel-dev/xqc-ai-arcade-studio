import { Hono } from 'hono';
import { originGuardMiddleware } from './middleware/originGuard.ts';
import {
  applySecurityHeaders,
  securityHeadersMiddleware,
  withSecurityHeaders,
} from './middleware/securityHeaders.ts';
import { ghostRoutes } from './routes/ghosts.ts';
import { healthRoute } from './routes/health.ts';
import { leaderboardRoutes } from './routes/leaderboard.ts';
import { swarmRoutes } from './routes/swarms.ts';
import { translationRoutes } from './routes/translations.ts';

export interface AppEnv {
  Bindings: {
    DB: D1Database;
    ASSETS: Fetcher;
    AI?: { run: (model: string, input: unknown) => Promise<unknown> };
  };
}

const BLOCKED_PREFIXES = [
  '/.env',
  '/.git',
  '/migrations',
  '/src',
  '/tests',
  '/docs',
  '/node_modules',
] as const;

const BLOCKED_EXTENSIONS = [
  '.map',
  '.sql',
  '.db',
  '.sqlite',
  '.sqlite3',
  '.toml',
  '.jsonc',
  '.ts',
  '.tsx',
  '.bak',
] as const;

function extractRawPath(rawUrl: string): string {
  const afterScheme = rawUrl.indexOf('://');
  const searchStart = afterScheme >= 0 ? afterScheme + 3 : 0;
  const pathStart = rawUrl.indexOf('/', searchStart);
  if (pathStart < 0) return '/';
  const queryIdx = rawUrl.indexOf('?', pathStart);
  const hashIdx = rawUrl.indexOf('#', pathStart);
  let end = rawUrl.length;
  if (queryIdx >= 0 && queryIdx < end) end = queryIdx;
  if (hashIdx >= 0 && hashIdx < end) end = hashIdx;
  return rawUrl.slice(pathStart, end);
}

export function isExposedSensitivePath(rawUrl: string): boolean {
  const rawPath = extractRawPath(rawUrl);

  let decoded = rawPath;
  for (let i = 0; i < 3; i += 1) {
    if (decoded.includes('..') || decoded.includes('\\') || decoded.includes('\0')) {
      return true;
    }
    let next: string;
    try {
      next = decodeURIComponent(decoded);
    } catch {
      return true;
    }
    if (next === decoded) break;
    decoded = next;
  }

  const lower = decoded.replace(/^\/+/, '/').toLowerCase();
  if (lower.includes('..') || lower.includes('\\') || lower.includes('\0')) {
    return true;
  }

  for (const prefix of BLOCKED_PREFIXES) {
    if (prefix === '/.env' || prefix === '/.git') {
      if (lower.startsWith(prefix)) return true;
    } else if (lower === prefix || lower.startsWith(`${prefix}/`)) {
      return true;
    }
  }

  for (const ext of BLOCKED_EXTENSIONS) {
    if (lower.endsWith(ext)) return true;
  }

  return false;
}

export const app = new Hono<AppEnv>();

// 1. Apply all 5 security headers to every response (including errors and assets).
app.use('*', securityHeadersMiddleware);

// 2. Exposed file blocker before static asset serving or route handling.
app.use('*', async (c, next) => {
  if (isExposedSensitivePath(c.req.url)) {
    const headers = new Headers({
      'Content-Type': 'application/json; charset=utf-8',
    });
    applySecurityHeaders(headers);
    return new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers });
  }
  await next();
});

// 3. Origin, CORS, and Content-Type guard on /api/*.
app.use('/api/*', originGuardMiddleware);

// 4. API and health routes.
app.route('/', healthRoute);
app.route('/', leaderboardRoutes);
app.route('/', ghostRoutes);
app.route('/', swarmRoutes);
app.route('/', translationRoutes);

// 5. Static asset serving (GET/HEAD for non-API routes) with security headers.
app.use('*', async (c, next) => {
  const path = c.req.path;
  const method = c.req.method.toUpperCase();

  if (path === '/health' || path.startsWith('/api/') || path === '/api') {
    await next();
    return;
  }

  if (method !== 'GET' && method !== 'HEAD') {
    await next();
    return;
  }

  const assetResponse = await c.env.ASSETS.fetch(c.req.raw);
  return withSecurityHeaders(assetResponse);
});

// 6. Global 404 handler (never leaks internals).
app.notFound((c) => {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
  });
  applySecurityHeaders(headers);
  if (c.req.path.startsWith('/api/') || c.req.path === '/api') {
    return new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers });
  }
  return new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers });
});

// 7. Global error handler (never leaks stack traces or DB internals).
app.onError((err, c) => {
  console.error(
    JSON.stringify({
      event: 'worker_error',
      path: c.req.path,
      method: c.req.method,
      message: err instanceof Error ? err.message : 'Unknown error',
    }),
  );
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
  });
  applySecurityHeaders(headers);
  return new Response(JSON.stringify({ error: 'Internal server error' }), {
    status: 500,
    headers,
  });
});

export default app;
