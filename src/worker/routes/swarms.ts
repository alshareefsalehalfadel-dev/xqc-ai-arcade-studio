import { Hono } from 'hono';
import { generateSwarmSession } from '../../shared/swarmEngine.ts';
import type { SwarmLane, SwarmPreset, SwarmSession, SwarmStatus } from '../../shared/types.ts';
import { swarmCreateSchema, swarmIdSchema, swarmUpdateSchema } from '../../shared/validation.ts';
import { readSafeJsonBody } from '../middleware/originGuard.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';

export interface SwarmsEnv {
  Bindings: {
    DB: D1Database;
  };
}

interface SwarmRow {
  id: string;
  title: string;
  preset: SwarmPreset;
  lanes_json: string;
  status: SwarmStatus;
  created_at: string;
}

const MAX_BODY_BYTES = 8192;
const MAX_LANES_JSON_LEN = 16384;

function parseLanes(raw: string): SwarmLane[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SwarmLane[]) : [];
  } catch {
    return [];
  }
}

function mapRow(row: SwarmRow): SwarmSession {
  return {
    id: row.id,
    title: row.title,
    preset: row.preset,
    lanes: parseLanes(row.lanes_json),
    status: row.status,
    created_at: row.created_at,
  };
}

export const swarmRoutes = new Hono<SwarmsEnv>();

swarmRoutes.get('/api/swarms', async (c) => {
  const result = await c.env.DB.prepare(
    `SELECT id, title, preset, lanes_json, status, created_at
     FROM swarm_sessions
     ORDER BY created_at DESC
     LIMIT 20`,
  ).all<SwarmRow>();

  const sessions = (result.results ?? []).map(mapRow);
  return c.json({ sessions });
});

swarmRoutes.post(
  '/api/swarms',
  createRateLimiter<SwarmsEnv>({ routeScope: 'swarms:write' }),
  async (c) => {
    const bodyResult = await readSafeJsonBody(c.req.raw, MAX_BODY_BYTES);
    if (!bodyResult.ok) {
      return c.json({ error: bodyResult.error }, bodyResult.status);
    }

    const parsed = swarmCreateSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? 'Invalid swarm session payload';
      return c.json({ error: message }, 400);
    }

    const session = generateSwarmSession(parsed.data);
    const lanesJson = JSON.stringify(session.lanes);
    if (lanesJson.length > MAX_LANES_JSON_LEN) {
      return c.json({ error: 'Payload too large' }, 413);
    }

    const row = await c.env.DB.prepare(
      `INSERT INTO swarm_sessions (id, title, preset, lanes_json, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       RETURNING id, title, preset, lanes_json, status, created_at`,
    )
      .bind(session.id, session.title, session.preset, lanesJson, session.status, session.created_at)
      .first<SwarmRow>();

    if (!row) {
      return c.json({ error: 'Internal server error' }, 500);
    }

    return c.json({ session: mapRow(row) }, 201);
  },
);

swarmRoutes.patch(
  '/api/swarms/:id',
  createRateLimiter<SwarmsEnv>({ routeScope: 'swarms:write' }),
  async (c) => {
    const parsedId = swarmIdSchema.safeParse(c.req.param('id'));
    if (!parsedId.success) {
      return c.json({ error: 'Invalid swarm session id' }, 400);
    }

    const bodyResult = await readSafeJsonBody(c.req.raw, MAX_BODY_BYTES);
    if (!bodyResult.ok) {
      return c.json({ error: bodyResult.error }, bodyResult.status);
    }

    const parsed = swarmUpdateSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? 'Invalid swarm update payload';
      return c.json({ error: message }, 400);
    }

    const nextStatus = parsed.data.status ?? null;
    const nextLanesJson =
      parsed.data.lanes !== undefined ? JSON.stringify(parsed.data.lanes) : null;

    if (nextLanesJson !== null && nextLanesJson.length > MAX_LANES_JSON_LEN) {
      return c.json({ error: 'Payload too large' }, 413);
    }

    const row = await c.env.DB.prepare(
      `UPDATE swarm_sessions
       SET status = COALESCE(?, status),
           lanes_json = COALESCE(?, lanes_json)
       WHERE id = ?
       RETURNING id, title, preset, lanes_json, status, created_at`,
    )
      .bind(nextStatus, nextLanesJson, parsedId.data)
      .first<SwarmRow>();

    if (!row) {
      return c.json({ error: 'Swarm session not found' }, 404);
    }

    return c.json({ session: mapRow(row) });
  },
);
