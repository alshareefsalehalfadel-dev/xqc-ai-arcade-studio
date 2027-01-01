import { describe, it, expect } from 'vitest';
import {
  leaderboardSubmitSchema,
  ghostSubmitSchema,
  swarmCreateSchema,
  swarmUpdateSchema,
  translationCreateSchema,
} from '../src/shared/validation.ts';
import { translatePrompt } from '../src/shared/translator.ts';
import { generateSwarmSession } from '../src/shared/swarmEngine.ts';

describe('validation schemas & score sanity bounds', () => {
  it('accepts valid western-rob-run leaderboard entry', () => {
    const res = leaderboardSubmitSchema.safeParse({
      game_slug: 'western-rob-run',
      player_handle: 'xQc_Cowboy',
      score: 12400,
      metadata: {
        loadout: 'shotgun',
        bagsExtracted: 5,
        deputiesNeutralized: 4,
        timeLeftSec: 32,
      },
    });
    expect(res.success).toBe(true);
  });

  it('rejects out-of-bounds spoofed scores', () => {
    const res = leaderboardSubmitSchema.safeParse({
      game_slug: 'western-rob-run',
      player_handle: 'cheater',
      score: 99999999,
      metadata: {
        loadout: 'revolver',
        bagsExtracted: 1,
        deputiesNeutralized: 0,
        timeLeftSec: 10,
      },
    });
    expect(res.success).toBe(false);
  });

  it('rejects XSS and SQLi payloads in player_handle', () => {
    for (const bad of ['<script>alert(1)</script>', "' OR 1=1--", 'a', 'way_too_long_handle_123456']) {
      const res = leaderboardSubmitSchema.safeParse({
        game_slug: 'pong-master',
        player_handle: bad,
        score: 100,
        metadata: {
          controlMode: 'mouse',
          maxRally: 5,
          playerPoints: 3,
          aiPoints: 1,
        },
      });
      expect(res.success).toBe(false);
    }
  });

  it('rejects unknown fields on strict schemas', () => {
    const res = leaderboardSubmitSchema.safeParse({
      game_slug: 'asmon-td',
      player_handle: 'valid_user',
      score: 500,
      admin: true,
      metadata: {
        waveReached: 3,
        towersBuilt: 4,
        bossesDefeated: 0,
        livesLeft: 18,
      },
    });
    expect(res.success).toBe(false);
  });

  it('rejects impossible ghost lap times and short paths', () => {
    const shortPath = Array.from({ length: 5 }, (_, i) => [i * 100, 100 + i, 200, 0]);
    expect(
      ghostSubmitSchema.safeParse({
        track_id: 'ridge-hairpin',
        player_handle: 'drifter',
        lap_ms: 100,
        path: shortPath,
      }).success,
    ).toBe(false);

    const validPath = Array.from({ length: 16 }, (_, i) => [i * 1000, 100 + i * 10, 200 + i * 5, 0.5]);
    expect(
      ghostSubmitSchema.safeParse({
        track_id: 'canyon-switchback',
        player_handle: 'drifter_01',
        lap_ms: 28450,
        path: validPath,
      }).success,
    ).toBe(true);
  });

  it('validates swarm and translation payloads strictly', () => {
    expect(
      swarmCreateSchema.safeParse({
        title: 'Wild West Rooftop Chase',
        preset: 'megacook',
        idea: 'Make a fast rooftop heist game with grapple hooks and sheriff drones.',
      }).success,
    ).toBe(true);

    expect(
      swarmUpdateSchema.safeParse({
        status: 'invalid-status',
      }).success,
    ).toBe(false);

    expect(
      translationCreateSchema.safeParse({
        raw_input: 'x',
      }).success,
    ).toBe(false);
  });

  it('validates all 5 game metadata combinations', () => {
    expect(
      leaderboardSubmitSchema.safeParse({
        game_slug: 'hank-cctv',
        player_handle: 'night_guard',
        score: 8400,
        metadata: { survivedTo6AM: true, hourReached: 6, anomaliesCleared: 7, powerLeftPct: 24 },
      }).success,
    ).toBe(true);

    expect(
      leaderboardSubmitSchema.safeParse({
        game_slug: 'ridge-rush',
        player_handle: 'apex_kid',
        score: 18500,
        metadata: { trackId: 'ridge-hairpin', bestLapMs: 24310, totalMs: 74900, maxDriftBoosts: 12 },
      }).success,
    ).toBe(true);
  });
});

describe('casual-to-technical prompt translator', () => {
  it('maps casual game-dev slang to concrete engineering terms', () => {
    const out = translatePrompt(
      'make the lighting look real, jumping should feel forgiving, punch needs to freeze a bit on hit, and box hits should feel fair',
    );
    expect(out.tags).toContain('global-illumination');
    expect(out.tags).toContain('coyote-time');
    expect(out.tags).toContain('hitstop');
    expect(out.tags).toContain('aabb-collision');
    expect(out.translatedSpec).toContain('Global Illumination');
    expect(out.translatedSpec).toContain('Coyote Time');
    expect(out.translatedSpec).toContain('Hitstop');
    expect(out.translatedSpec).toContain('AABB Collision');
    expect(out.matchedTerms.length).toBeGreaterThanOrEqual(4);
  });

  it('falls back cleanly with structured spec for generic game prompts', () => {
    const out = translatePrompt('Build a simple two player pong arena with instant restarts');
    expect(out.translatedSpec.length).toBeGreaterThan(80);
    expect(out.tags.length).toBeGreaterThanOrEqual(1);
    expect(out.engine).toBe('local-lexicon');
  });
});

describe('swarm engine generator', () => {
  it('creates 4 distinct specialist lanes for swarm, zerg, and megacook presets', () => {
    for (const preset of ['swarm', 'zerg', 'megacook'] as const) {
      const session = generateSwarmSession({
        title: 'Drift Kart Lab',
        preset,
        idea: 'Three lap arcade drift racer with ghost replays and tight hairpins.',
      });
      expect(session.preset).toBe(preset);
      expect(session.lanes.map((l) => l.key)).toEqual(['map', 'gameplay', 'visuals', 'qa']);
      expect(session.lanes.every((l) => l.tasks.length >= 2)).toBe(true);
      expect(session.status).toBe('running');
      if (preset === 'megacook') {
        expect(session.lanes[0]!.tasks.length).toBeGreaterThanOrEqual(3);
      }
    }
  });
});
