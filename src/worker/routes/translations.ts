import { Hono } from 'hono';
import { translatePrompt } from '../../shared/translator.ts';
import type { PromptTranslationRecord } from '../../shared/types.ts';
import { translationCreateSchema } from '../../shared/validation.ts';
import { readSafeJsonBody } from '../middleware/originGuard.ts';
import { createRateLimiter } from '../middleware/rateLimit.ts';

export interface TranslationsEnv {
  Bindings: {
    DB: D1Database;
  };
}

interface TranslationRow {
  id: string;
  raw_input: string;
  translated_spec: string;
  tags_json: string;
  created_at: string;
}

const MAX_BODY_BYTES = 8192;
const MAX_SPEC_LEN = 6000;
const MAX_TAGS_JSON_LEN = 1024;

function parseTags(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === 'string') : [];
  } catch {
    return [];
  }
}

function mapRow(row: TranslationRow): PromptTranslationRecord {
  return {
    id: row.id,
    raw_input: row.raw_input,
    translated_spec: row.translated_spec,
    tags: parseTags(row.tags_json),
    created_at: row.created_at,
  };
}

export const translationRoutes = new Hono<TranslationsEnv>();

translationRoutes.get('/api/translations', async (c) => {
  const result = await c.env.DB.prepare(
    `SELECT id, raw_input, translated_spec, tags_json, created_at
     FROM prompt_translations
     ORDER BY created_at DESC
     LIMIT 25`,
  ).all<TranslationRow>();

  const translations = (result.results ?? []).map(mapRow);
  return c.json({ translations });
});

translationRoutes.post(
  '/api/translations',
  createRateLimiter<TranslationsEnv>({ routeScope: 'translations:write' }),
  async (c) => {
    const bodyResult = await readSafeJsonBody(c.req.raw, MAX_BODY_BYTES);
    if (!bodyResult.ok) {
      return c.json({ error: bodyResult.error }, bodyResult.status);
    }

    const parsed = translationCreateSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message ?? 'Invalid translation payload';
      return c.json({ error: message }, 400);
    }

    const translated = translatePrompt(parsed.data.raw_input);
    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const spec = translated.translatedSpec.slice(0, MAX_SPEC_LEN);
    const tagsJson = JSON.stringify(translated.tags);

    if (tagsJson.length > MAX_TAGS_JSON_LEN) {
      return c.json({ error: 'Payload too large' }, 413);
    }

    const row = await c.env.DB.prepare(
      `INSERT INTO prompt_translations (id, raw_input, translated_spec, tags_json, created_at)
       VALUES (?, ?, ?, ?, ?)
       RETURNING id, raw_input, translated_spec, tags_json, created_at`,
    )
      .bind(id, translated.rawInput, spec, tagsJson, createdAt)
      .first<TranslationRow>();

    if (!row) {
      return c.json({ error: 'Internal server error' }, 500);
    }

    return c.json(
      {
        translation: mapRow(row),
        matchedTerms: translated.matchedTerms,
        engine: translated.engine,
      },
      201,
    );
  },
);
