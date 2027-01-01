import { Hono } from 'hono';

export interface HealthEnv {
  Bindings: {
    DB: D1Database;
  };
}

export const healthRoute = new Hono<HealthEnv>();

healthRoute.get('/health', async (c) => {
  try {
    const row = await c.env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>();
    if (!row || row.ok !== 1) {
      return c.json({ status: 'degraded', db: 'error' }, 503);
    }
    return c.json({
      status: 'ok',
      db: 'connected',
      ts: new Date().toISOString(),
    });
  } catch {
    return c.json({ status: 'degraded', db: 'error' }, 503);
  }
});
