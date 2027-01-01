import { describe, expect, it } from 'vitest';
import { app, type AppEnv } from '../src/worker/index.ts';
import { SECURITY_HEADERS } from '../src/worker/middleware/securityHeaders.ts';

interface LeaderboardRow {
  id: number;
  game_slug: string;
  player_handle: string;
  score: number;
  metadata_json: string;
  created_at: string;
}

interface GhostRow {
  id: number;
  track_id: string;
  player_handle: string;
  lap_ms: number;
  path_json: string;
  created_at: string;
}

interface SwarmRow {
  id: string;
  title: string;
  preset: string;
  lanes_json: string;
  status: string;
  created_at: string;
}

interface TranslationRow {
  id: string;
  raw_input: string;
  translated_spec: string;
  tags_json: string;
  created_at: string;
}

interface RateLimitRow {
  bucket_key: string;
  window_start: number;
  request_count: number;
}

function normalizeSql(sql: string): string {
  return sql.replace(/\s+/g, ' ').trim();
}

function createMockD1(options: { failHealth?: boolean; throwOnLeaderboard?: boolean } = {}) {
  const leaderboards: LeaderboardRow[] = [];
  const ghosts: GhostRow[] = [];
  const swarms: SwarmRow[] = [];
  const translations: TranslationRow[] = [];
  const rateLimits = new Map<string, RateLimitRow>();

  let nextLeaderboardId = 1;
  let nextGhostId = 1;
  let seq = 0;

  const nextTs = () => {
    seq += 1;
    return new Date(Date.UTC(2027, 0, 1, 0, 0, 0, seq)).toISOString();
  };

  function runFirst(sql: string, params: unknown[]): unknown {
    const q = normalizeSql(sql);

    if (q === 'SELECT 1 AS ok') {
      if (options.failHealth) {
        throw new Error('D1_ERROR: simulated health failure');
      }
      return { ok: 1 };
    }

    if (q.startsWith('INSERT INTO rate_limits')) {
      const bucketKey = String(params[0]);
      const windowStart = Number(params[1]);
      const existing = rateLimits.get(bucketKey);
      let row: RateLimitRow;
      if (existing && existing.window_start === windowStart) {
        row = {
          bucket_key: bucketKey,
          window_start: windowStart,
          request_count: existing.request_count + 1,
        };
      } else {
        row = {
          bucket_key: bucketKey,
          window_start: windowStart,
          request_count: 1,
        };
      }
      rateLimits.set(bucketKey, row);
      return { request_count: row.request_count, window_start: row.window_start };
    }

    if (q.startsWith('INSERT INTO leaderboard_scores')) {
      if (options.throwOnLeaderboard) {
        throw new Error('SQLITE_CONSTRAINT: secret table internals');
      }
      const row: LeaderboardRow = {
        id: nextLeaderboardId++,
        game_slug: String(params[0]),
        player_handle: String(params[1]),
        score: Number(params[2]),
        metadata_json: String(params[3]),
        created_at: nextTs(),
      };
      leaderboards.push(row);
      return { ...row };
    }

    if (q.startsWith('SELECT id, game_slug, player_handle, score, metadata_json, created_at FROM leaderboard_scores') && q.endsWith('LIMIT 1')) {
      const gameSlug = String(params[0]);
      const matches = leaderboards
        .filter((r) => r.game_slug === gameSlug)
        .sort((a, b) => b.score - a.score || a.created_at.localeCompare(b.created_at));
      return matches[0] ? { ...matches[0] } : null;
    }

    if (q.startsWith('INSERT INTO ghost_runs')) {
      const row: GhostRow = {
        id: nextGhostId++,
        track_id: String(params[0]),
        player_handle: String(params[1]),
        lap_ms: Number(params[2]),
        path_json: String(params[3]),
        created_at: nextTs(),
      };
      ghosts.push(row);
      return { ...row };
    }

    if (q.startsWith('INSERT INTO swarm_sessions')) {
      const row: SwarmRow = {
        id: String(params[0]),
        title: String(params[1]),
        preset: String(params[2]),
        lanes_json: String(params[3]),
        status: String(params[4]),
        created_at: String(params[5]),
      };
      swarms.push(row);
      return { ...row };
    }

    if (q.startsWith('UPDATE swarm_sessions')) {
      const nextStatus = params[0] === null ? null : String(params[0]);
      const nextLanesJson = params[1] === null ? null : String(params[1]);
      const id = String(params[2]);
      const existing = swarms.find((r) => r.id === id);
      if (!existing) return null;
      if (nextStatus !== null) existing.status = nextStatus;
      if (nextLanesJson !== null) existing.lanes_json = nextLanesJson;
      return { ...existing };
    }

    if (q.startsWith('INSERT INTO prompt_translations')) {
      const row: TranslationRow = {
        id: String(params[0]),
        raw_input: String(params[1]),
        translated_spec: String(params[2]),
        tags_json: String(params[3]),
        created_at: String(params[4]),
      };
      translations.push(row);
      return { ...row };
    }

    throw new Error(`Unhandled mock D1 first() SQL: ${q}`);
  }

  function runAll(sql: string, params: unknown[]): { results: unknown[]; success: boolean } {
    const q = normalizeSql(sql);

    if (q.startsWith('SELECT id, game_slug, player_handle, score, metadata_json, created_at FROM leaderboard_scores')) {
      const gameSlug = String(params[0]);
      const results = leaderboards
        .filter((r) => r.game_slug === gameSlug)
        .sort((a, b) => b.score - a.score || a.created_at.localeCompare(b.created_at))
        .slice(0, 25)
        .map((r) => ({ ...r }));
      return { results, success: true };
    }

    if (q.startsWith('SELECT id, track_id, player_handle, lap_ms, path_json, created_at FROM ghost_runs')) {
      const trackId = String(params[0]);
      const results = ghosts
        .filter((r) => r.track_id === trackId)
        .sort((a, b) => a.lap_ms - b.lap_ms || a.created_at.localeCompare(b.created_at))
        .slice(0, 5)
        .map((r) => ({ ...r }));
      return { results, success: true };
    }

    if (q.startsWith('SELECT id, title, preset, lanes_json, status, created_at FROM swarm_sessions')) {
      const results = [...swarms]
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, 20)
        .map((r) => ({ ...r }));
      return { results, success: true };
    }

    if (q.startsWith('SELECT id, raw_input, translated_spec, tags_json, created_at FROM prompt_translations')) {
      const results = [...translations]
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, 25)
        .map((r) => ({ ...r }));
      return { results, success: true };
    }

    throw new Error(`Unhandled mock D1 all() SQL: ${q}`);
  }

  const db = {
    prepare(sql: string) {
      let boundParams: unknown[] = [];
      const stmt = {
        bind(...params: unknown[]) {
          boundParams = params;
          return stmt;
        },
        async first<T = unknown>() {
          return runFirst(sql, boundParams) as T | null;
        },
        async all<T = unknown>() {
          return runAll(sql, boundParams) as { results: T[]; success: boolean };
        },
        async run() {
          runFirst(sql, boundParams);
          return { success: true };
        },
      };
      return stmt;
    },
  };

  return db as unknown as D1Database;
}

function createMockAssets() {
  let calls = 0;
  const assets = {
    async fetch(_input: RequestInfo | URL) {
      calls += 1;
      return new Response('<!doctype html><html><body>XQC Arcade</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    },
  };
  return {
    assets: assets as unknown as Fetcher,
    getCalls: () => calls,
  };
}

function makeEnv(options: { failHealth?: boolean; throwOnLeaderboard?: boolean } = {}) {
  const mockAssets = createMockAssets();
  const env: AppEnv['Bindings'] = {
    DB: createMockD1(options),
    ASSETS: mockAssets.assets,
  };
  return { env, getAssetCalls: mockAssets.getCalls };
}

function expectAllSecurityHeaders(res: Response): void {
  for (const [header, expected] of Object.entries(SECURITY_HEADERS)) {
    expect(res.headers.get(header), `Missing or mismatched header ${header}`).toBe(expected);
  }
}

function validLeaderboardPayload(overrides: Record<string, unknown> = {}) {
  return {
    game_slug: 'western-rob-run',
    player_handle: 'xqc_cowboy',
    score: 12450,
    metadata: {
      loadout: 'revolver',
      bagsExtracted: 4,
      deputiesNeutralized: 7,
      timeLeftSec: 38,
    },
    ...overrides,
  };
}

function makeGhostPath(count = 12): Array<[number, number, number, number]> {
  return Array.from({ length: count }, (_, i) => [i * 2000, i * 12.5, i * 3.25, 0.25]);
}

describe('XQC AI Arcade & Swarm Studio Worker', () => {
  it('returns 200 on /health when DB is connected and 503 when DB fails', async () => {
    const okCtx = makeEnv();
    const okRes = await app.request('http://127.0.0.1:8787/health', {}, okCtx.env);
    expect(okRes.status).toBe(200);
    expectAllSecurityHeaders(okRes);
    const okJson = (await okRes.json()) as { status: string; db: string; ts: string };
    expect(okJson.status).toBe('ok');
    expect(okJson.db).toBe('connected');
    expect(typeof okJson.ts).toBe('string');

    const failCtx = makeEnv({ failHealth: true });
    const failRes = await app.request('http://127.0.0.1:8787/health', {}, failCtx.env);
    expect(failRes.status).toBe(503);
    expectAllSecurityHeaders(failRes);
    const failJson = (await failRes.json()) as { status: string; db: string };
    expect(failJson).toEqual({ status: 'degraded', db: 'error' });
  });

  it('applies all 5 security headers to /, /health, /api/leaderboard, and 404 responses', async () => {
    const { env } = makeEnv();

    const rootRes = await app.request('http://127.0.0.1:8787/', {}, env);
    expect(rootRes.status).toBe(200);
    expectAllSecurityHeaders(rootRes);

    const healthRes = await app.request('http://127.0.0.1:8787/health', {}, env);
    expect(healthRes.status).toBe(200);
    expectAllSecurityHeaders(healthRes);

    const lbRes = await app.request('http://127.0.0.1:8787/api/leaderboard', {}, env);
    expect(lbRes.status).toBe(200);
    expectAllSecurityHeaders(lbRes);

    const notFoundRes = await app.request('http://127.0.0.1:8787/api/does-not-exist', {}, env);
    expect(notFoundRes.status).toBe(404);
    expectAllSecurityHeaders(notFoundRes);
  });

  it('blocks exposed files and traversal paths with 404 before calling ASSETS', async () => {
    const { env, getAssetCalls } = makeEnv();
    const blockedPaths = [
      '/.env',
      '/.env.local',
      '/.git/HEAD',
      '/.git/config',
      '/assets/app.js.map',
      '/migrations/0001_init.sql',
      '/../wrangler.jsonc',
      '/%2e%2e/wrangler.jsonc',
      '/assets/%2e%2e/.env',
      '/src/worker/index.ts',
      '/tests/worker.test.ts',
      '/docs/readme.md',
      '/node_modules/hono/package.json',
      '/backup.bak',
    ];

    for (const p of blockedPaths) {
      const res = await app.request(`http://127.0.0.1:8787${p}`, {}, env);
      expect(res.status, `Expected 404 for ${p}`).toBe(404);
      expectAllSecurityHeaders(res);
      expect(await res.json()).toEqual({ error: 'Not found' });
    }

    expect(getAssetCalls()).toBe(0);
  });

  it('supports valid leaderboard POST/GET round-trip and ?game=all', async () => {
    const { env } = makeEnv();

    const postRes = await app.request(
      'http://127.0.0.1:8787/api/leaderboard',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.10',
        },
        body: JSON.stringify(validLeaderboardPayload()),
      },
      env,
    );
    expect(postRes.status).toBe(201);
    expectAllSecurityHeaders(postRes);
    const created = (await postRes.json()) as { entry: { id: number; score: number; player_handle: string } };
    expect(created.entry.score).toBe(12450);
    expect(created.entry.player_handle).toBe('xqc_cowboy');

    const getRes = await app.request(
      'http://127.0.0.1:8787/api/leaderboard?game=western-rob-run',
      {},
      env,
    );
    expect(getRes.status).toBe(200);
    const list = (await getRes.json()) as { entries: Array<{ score: number; metadata: { loadout: string } }> };
    expect(list.entries).toHaveLength(1);
    expect(list.entries[0]?.score).toBe(12450);
    expect(list.entries[0]?.metadata.loadout).toBe('revolver');

    const allRes = await app.request('http://127.0.0.1:8787/api/leaderboard?game=all', {}, env);
    expect(allRes.status).toBe(200);
    const allJson = (await allRes.json()) as {
      topByGame: Record<string, { score: number } | null>;
    };
    expect(allJson.topByGame['western-rob-run']?.score).toBe(12450);
    expect(allJson.topByGame['pong-master']).toBeNull();
  });

  it('rejects invalid leaderboard score, XSS handle, SQLi query param, unknown field, and oversized body', async () => {
    const { env } = makeEnv();

    const highScoreRes = await app.request(
      'http://127.0.0.1:8787/api/leaderboard',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.11' },
        body: JSON.stringify(validLeaderboardPayload({ score: 99999999 })),
      },
      env,
    );
    expect(highScoreRes.status).toBe(400);

    const xssHandleRes = await app.request(
      'http://127.0.0.1:8787/api/leaderboard',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.11' },
        body: JSON.stringify(validLeaderboardPayload({ player_handle: '<script>alert(1)</script>' })),
      },
      env,
    );
    expect(xssHandleRes.status).toBe(400);

    const sqliRes = await app.request(
      `http://127.0.0.1:8787/api/leaderboard?game=${encodeURIComponent("western-rob-run' OR 1=1--")}`,
      {},
      env,
    );
    expect(sqliRes.status).toBe(400);

    const unknownFieldRes = await app.request(
      'http://127.0.0.1:8787/api/leaderboard',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.11' },
        body: JSON.stringify(validLeaderboardPayload({ admin: true })),
      },
      env,
    );
    expect(unknownFieldRes.status).toBe(400);

    const hugeBody = JSON.stringify({ pad: 'a'.repeat(9000) });
    const hugeRes = await app.request(
      'http://127.0.0.1:8787/api/leaderboard',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.11' },
        body: hugeBody,
      },
      env,
    );
    expect(hugeRes.status).toBe(413);
    expectAllSecurityHeaders(hugeRes);
  });

  it('handles valid ghost POST/GET and rejects spoofed lap_ms or oversized payload', async () => {
    const { env } = makeEnv();

    const postRes = await app.request(
      'http://127.0.0.1:8787/api/ghosts',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.12' },
        body: JSON.stringify({
          track_id: 'ridge-hairpin',
          player_handle: 'drift_king',
          lap_ms: 28450,
          path: makeGhostPath(15),
        }),
      },
      env,
    );
    expect(postRes.status).toBe(201);
    const created = (await postRes.json()) as { ghost: { lap_ms: number; track_id: string } };
    expect(created.ghost.lap_ms).toBe(28450);

    const getRes = await app.request(
      'http://127.0.0.1:8787/api/ghosts?track_id=ridge-hairpin',
      {},
      env,
    );
    expect(getRes.status).toBe(200);
    const data = (await getRes.json()) as { ghosts: Array<{ player_handle: string; path: unknown[] }> };
    expect(data.ghosts).toHaveLength(1);
    expect(data.ghosts[0]?.player_handle).toBe('drift_king');
    expect(data.ghosts[0]?.path).toHaveLength(15);

    const spoofRes = await app.request(
      'http://127.0.0.1:8787/api/ghosts',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.12' },
        body: JSON.stringify({
          track_id: 'ridge-hairpin',
          player_handle: 'cheater',
          lap_ms: 100,
          path: makeGhostPath(15),
        }),
      },
      env,
    );
    expect(spoofRes.status).toBe(400);

    const hugeGhostRes = await app.request(
      'http://127.0.0.1:8787/api/ghosts',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.12' },
        body: JSON.stringify({ pad: 'x'.repeat(34000) }),
      },
      env,
    );
    expect(hugeGhostRes.status).toBe(413);
  });

  it('supports swarm POST/GET/PATCH round-trip and rejects invalid status or missing id', async () => {
    const { env } = makeEnv();

    const postRes = await app.request(
      'http://127.0.0.1:8787/api/swarms',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.13' },
        body: JSON.stringify({
          title: 'Desert Heist Prototype',
          preset: 'megacook',
          idea: 'Build a tight top-down western heist with quick extraction',
        }),
      },
      env,
    );
    expect(postRes.status).toBe(201);
    const created = (await postRes.json()) as {
      session: { id: string; status: string; lanes: unknown[] };
    };
    expect(created.session.status).toBe('running');
    expect(created.session.lanes).toHaveLength(4);

    const getRes = await app.request('http://127.0.0.1:8787/api/swarms', {}, env);
    expect(getRes.status).toBe(200);
    const list = (await getRes.json()) as { sessions: Array<{ id: string }> };
    expect(list.sessions[0]?.id).toBe(created.session.id);

    const patchRes = await app.request(
      `http://127.0.0.1:8787/api/swarms/${created.session.id}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.13' },
        body: JSON.stringify({ status: 'completed' }),
      },
      env,
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as { session: { status: string } };
    expect(patched.session.status).toBe('completed');

    const badStatusRes = await app.request(
      `http://127.0.0.1:8787/api/swarms/${created.session.id}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.13' },
        body: JSON.stringify({ status: 'pwned' }),
      },
      env,
    );
    expect(badStatusRes.status).toBe(400);

    const missingRes = await app.request(
      'http://127.0.0.1:8787/api/swarms/swarm-missing999',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.13' },
        body: JSON.stringify({ status: 'archived' }),
      },
      env,
    );
    expect(missingRes.status).toBe(404);
  });

  it('supports translation POST/GET round-trip', async () => {
    const { env } = makeEnv();

    const postRes = await app.request(
      'http://127.0.0.1:8787/api/translations',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.14' },
        body: JSON.stringify({
          raw_input: 'Make the jump forgiving with realistic lighting and smooth 60 fps',
        }),
      },
      env,
    );
    expect(postRes.status).toBe(201);
    const created = (await postRes.json()) as {
      translation: { id: string; tags: string[]; translated_spec: string };
      matchedTerms: unknown[];
      engine: string;
    };
    expect(created.engine).toBe('local-lexicon');
    expect(created.matchedTerms.length).toBeGreaterThan(0);
    expect(created.translation.tags).toContain('coyote-time');
    expect(created.translation.tags).toContain('global-illumination');

    const getRes = await app.request('http://127.0.0.1:8787/api/translations', {}, env);
    expect(getRes.status).toBe(200);
    const list = (await getRes.json()) as { translations: Array<{ id: string }> };
    expect(list.translations[0]?.id).toBe(created.translation.id);
  });

  it('enforces Origin allowlist, CORS headers without wildcard, OPTIONS preflight, and JSON Content-Type', async () => {
    const { env } = makeEnv();

    const evilOriginRes = await app.request(
      'http://127.0.0.1:8787/api/leaderboard',
      { headers: { Origin: 'https://evil.example.com' } },
      env,
    );
    expect(evilOriginRes.status).toBe(403);
    expect(evilOriginRes.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expectAllSecurityHeaders(evilOriginRes);

    const allowedOriginRes = await app.request(
      'http://127.0.0.1:8787/api/leaderboard',
      { headers: { Origin: 'http://localhost:5173' } },
      env,
    );
    expect(allowedOriginRes.status).toBe(200);
    expect(allowedOriginRes.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173');
    expect(allowedOriginRes.headers.get('Vary')).toContain('Origin');

    const badPreflight = await app.request(
      'http://127.0.0.1:8787/api/leaderboard',
      { method: 'OPTIONS', headers: { Origin: 'https://evil.example.com' } },
      env,
    );
    expect(badPreflight.status).toBe(403);

    const goodPreflight = await app.request(
      'http://127.0.0.1:8787/api/leaderboard',
      { method: 'OPTIONS', headers: { Origin: 'http://localhost:5173' } },
      env,
    );
    expect(goodPreflight.status).toBe(204);
    expect(goodPreflight.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5173');
    expectAllSecurityHeaders(goodPreflight);

    const badCtRes = await app.request(
      'http://127.0.0.1:8787/api/leaderboard',
      {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify(validLeaderboardPayload()),
      },
      env,
    );
    expect(badCtRes.status).toBe(415);
    expectAllSecurityHeaders(badCtRes);

    const missingCtRes = await app.request(
      'http://127.0.0.1:8787/api/leaderboard',
      {
        method: 'POST',
        body: JSON.stringify(validLeaderboardPayload()),
      },
      env,
    );
    expect(missingCtRes.status).toBe(415);
  });

  it('rate limits bursts using CF-Connecting-IP only and ignores spoofed X-Forwarded-For', async () => {
    const { env } = makeEnv();

    for (let i = 1; i <= 20; i += 1) {
      const res = await app.request(
        'http://127.0.0.1:8787/api/leaderboard',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'CF-Connecting-IP': '203.0.113.77',
            'X-Forwarded-For': `10.0.0.${i}`,
            'X-Real-IP': `10.1.0.${i}`,
          },
          body: JSON.stringify(validLeaderboardPayload({ score: 1000 + i })),
        },
        env,
      );
      expect(res.status, `Request ${i} should pass`).toBe(201);
    }

    const blockedRes = await app.request(
      'http://127.0.0.1:8787/api/leaderboard',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.77',
          'X-Forwarded-For': '10.0.0.250',
          'X-Real-IP': '10.1.0.250',
        },
        body: JSON.stringify(validLeaderboardPayload({ score: 2021 })),
      },
      env,
    );
    expect(blockedRes.status).toBe(429);
    expectAllSecurityHeaders(blockedRes);
    const retryAfter = Number(blockedRes.headers.get('Retry-After'));
    expect(Number.isFinite(retryAfter) && retryAfter > 0 && retryAfter <= 60).toBe(true);
    expect(await blockedRes.json()).toEqual({ error: 'Rate limit exceeded' });

    const otherIpRes = await app.request(
      'http://127.0.0.1:8787/api/leaderboard',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.88',
        },
        body: JSON.stringify(validLeaderboardPayload({ score: 3000 })),
      },
      env,
    );
    expect(otherIpRes.status).toBe(201);
  });

  it('does not leak stack traces or DB internals on unhandled errors', async () => {
    const { env } = makeEnv({ throwOnLeaderboard: true });
    const res = await app.request(
      'http://127.0.0.1:8787/api/leaderboard',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.99' },
        body: JSON.stringify(validLeaderboardPayload()),
      },
      env,
    );
    expect(res.status).toBe(500);
    expectAllSecurityHeaders(res);
    const text = await res.text();
    expect(text).toBe(JSON.stringify({ error: 'Internal server error' }));
    expect(text).not.toContain('SQLITE_CONSTRAINT');
    expect(text).not.toContain('secret table');
  });
});
