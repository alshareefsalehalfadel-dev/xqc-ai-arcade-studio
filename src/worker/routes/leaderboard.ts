import { Hono } from 'hono';
import type { GameSlug, LeaderboardEntry } from '../../shared/types.ts';
import { GAME_SLUGS, gameSlugSchema, leaderboardSubmitSchema } from '../../shared/validation.ts';
import { readSafeJsonBody } from '../middleware/originGuard.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';

export interface LeaderboardEnv {
  Bindings: {
    DB: D1Database;
  };
}

interface LeaderboardRow {
  id: number;
  game_slug: GameSlug;
  player_handle: string;
  score: number;
  metadata_json: string;
  created_at: string;
}

const MAX_BODY_BYTES = 8192;
const MAX_METADATA_JSON_LEN = 2048;

function parseMetadata(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

function mapRow(row: LeaderboardRow): LeaderboardEntry {
  return {
    id: row.id,
    game_slug: row.game_slug,
    player_handle: row.player_handle,
    score: row.score,
    metadata: parseMetadata(row.metadata_json),
    created_at: row.created_at,
  };
}

export const leaderboardRoutes = new Hono<LeaderboardEnv>();

leaderboardRoutes.get('/api/leaderboard', async (c) => {
  const rawGame = c.req.query('game');

  if (rawGame === 'all') {
    const topByGame: Record<GameSlug, LeaderboardEntry | null> = {
      'western-rob-run': null,
      'pong-master': null,
      'hank-cctv': null,
      'asmon-td': null,
      'ridge-rush': null,
    };

    const results = await Promise.all(
      GAME_SLUGS.map(async (slug) => {
        const row = await c.env.DB.prepare(
          `SELECT id, game_slug, player_handle, score, metadata_json, created_at
           FROM leaderboard_scores
           WHERE game_slug = ?
           ORDER BY score DESC, created_at ASC
           LIMIT 1`,
        )
          .bind(slug)
          .first<LeaderboardRow>();
        return [slug, row ? mapRow(row) : null] as const;
      }),
    );

    for (const [slug, entry] of results) {
      topByGame[slug] = entry;
    }

    return c.json({ topByGame });
  }

  const targetGame = rawGame === undefined ? 'western-rob-run' : rawGame;
  const parsedGame = gameSlugSchema.safeParse(targetGame);
  if (!parsedGame.success) {
    return c.json({ error: 'Invalid game slug' }, 400);
  }

  const result = await c.env.DB.prepare(
    `SELECT id, game_slug, player_handle, score, metadata_json, created_at
     FROM leaderboard_scores
     WHERE game_slug = ?
     ORDER BY score DESC, created_at ASC
     LIMIT 25`,
  )
    .bind(parsedGame.data)
    .all<LeaderboardRow>();

  const entries = (result.results ?? []).map(mapRow);
  return c.json({ entries });
});

leaderboardRoutes.post(
  '/api/leaderboard',
  createRateLimiter<LeaderboardEnv>({ routeScope: 'leaderboard:write' }),
  async (c) => {
    const bodyResult = await readSafeJsonBody(c.req.raw, MAX_BODY_BYTES);
    if (!bodyResult.ok) {
      return c.json({ error: bodyResult.error }, bodyResult.status);
    }

    const parsed = leaderboardSubmitSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? 'Invalid leaderboard payload';
      return c.json({ error: message }, 400);
    }

    const metadataJson = JSON.stringify(parsed.data.metadata);
    if (metadataJson.length > MAX_METADATA_JSON_LEN) {
      return c.json({ error: 'Metadata exceeds maximum length' }, 400);
    }

    const row = await c.env.DB.prepare(
      `INSERT INTO leaderboard_scores (game_slug, player_handle, score, metadata_json)
       VALUES (?, ?, ?, ?)
       RETURNING id, game_slug, player_handle, score, metadata_json, created_at`,
    )
      .bind(parsed.data.game_slug, parsed.data.player_handle, parsed.data.score, metadataJson)
      .first<LeaderboardRow>();

    if (!row) {
      return c.json({ error: 'Internal server error' }, 500);
    }

    return c.json({ entry: mapRow(row) }, 201);
  },
);
