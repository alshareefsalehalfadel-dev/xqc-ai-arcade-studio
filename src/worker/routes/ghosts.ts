import { Hono } from 'hono';
import type { GhostPoint, GhostRun, TrackId } from '../../shared/types.ts';
import { ghostSubmitSchema, trackIdSchema } from '../../shared/validation.ts';
import { readSafeJsonBody } from '../middleware/originGuard.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';

export interface GhostsEnv {
  Bindings: {
    DB: D1Database;
  };
}

interface GhostRow {
  id: number;
  track_id: TrackId;
  player_handle: string;
  lap_ms: number;
  path_json: string;
  created_at: string;
}

const MAX_BODY_BYTES = 32768;
const MAX_PATH_JSON_LEN = 28000;

function parsePath(raw: string): GhostPoint[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as GhostPoint[]) : [];
  } catch {
    return [];
  }
}

function mapRow(row: GhostRow): GhostRun {
  return {
    id: row.id,
    track_id: row.track_id,
    player_handle: row.player_handle,
    lap_ms: row.lap_ms,
    path: parsePath(row.path_json),
    created_at: row.created_at,
  };
}

export const ghostRoutes = new Hono<GhostsEnv>();

ghostRoutes.get('/api/ghosts', async (c) => {
  const rawTrackId = c.req.query('track_id');
  const parsedTrack = trackIdSchema.safeParse(rawTrackId);
  if (!parsedTrack.success) {
    return c.json({ error: 'Invalid track_id' }, 400);
  }

  const result = await c.env.DB.prepare(
    `SELECT id, track_id, player_handle, lap_ms, path_json, created_at
     FROM ghost_runs
     WHERE track_id = ?
     ORDER BY lap_ms ASC, created_at ASC
     LIMIT 5`,
  )
    .bind(parsedTrack.data)
    .all<GhostRow>();

  const ghosts = (result.results ?? []).map(mapRow);
  return c.json({ ghosts });
});

ghostRoutes.post(
  '/api/ghosts',
  createRateLimiter<GhostsEnv>({ routeScope: 'ghosts:write' }),
  async (c) => {
    const bodyResult = await readSafeJsonBody(c.req.raw, MAX_BODY_BYTES);
    if (!bodyResult.ok) {
      return c.json({ error: bodyResult.error }, bodyResult.status);
    }

    const parsed = ghostSubmitSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? 'Invalid ghost payload';
      return c.json({ error: message }, 400);
    }

    const pathJson = JSON.stringify(parsed.data.path);
    if (pathJson.length > MAX_PATH_JSON_LEN) {
      return c.json({ error: 'Payload too large' }, 413);
    }

    const row = await c.env.DB.prepare(
      `INSERT INTO ghost_runs (track_id, player_handle, lap_ms, path_json)
       VALUES (?, ?, ?, ?)
       RETURNING id, track_id, player_handle, lap_ms, path_json, created_at`,
    )
      .bind(parsed.data.track_id, parsed.data.player_handle, parsed.data.lap_ms, pathJson)
      .first<GhostRow>();

    if (!row) {
      return c.json({ error: 'Internal server error' }, 500);
    }

    return c.json({ ghost: mapRow(row) }, 201);
  },
);
