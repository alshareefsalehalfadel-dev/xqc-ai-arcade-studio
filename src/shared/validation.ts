import { z } from 'zod';

export const GAME_SLUGS = [
  'western-rob-run',
  'pong-master',
  'hank-cctv',
  'asmon-td',
  'ridge-rush',
] as const;

export const TRACK_IDS = ['ridge-hairpin', 'canyon-switchback'] as const;

export const SWARM_PRESETS = ['swarm', 'zerg', 'megacook'] as const;

export const SWARM_STATUSES = ['queued', 'running', 'completed', 'archived'] as const;

export const SWARM_LANE_KEYS = ['map', 'gameplay', 'visuals', 'qa'] as const;

export const SWARM_TASK_STATUSES = ['todo', 'active', 'done'] as const;

export const handleSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{2,20}$/, 'Handle must be 2-20 chars using letters, numbers, _ or -');

export const gameSlugSchema = z.enum(GAME_SLUGS);
export const trackIdSchema = z.enum(TRACK_IDS);

const westernMetadataSchema = z
  .object({
    loadout: z.enum(['revolver', 'shotgun', 'repeater']),
    bagsExtracted: z.number().int().min(0).max(25),
    deputiesNeutralized: z.number().int().min(0).max(40),
    timeLeftSec: z.number().int().min(0).max(120),
  })
  .strict();

const pongMetadataSchema = z
  .object({
    controlMode: z.enum(['webcam', 'mouse', 'keyboard', 'touch']),
    maxRally: z.number().int().min(0).max(500),
    playerPoints: z.number().int().min(0).max(50),
    aiPoints: z.number().int().min(0).max(50),
  })
  .strict();

const hankMetadataSchema = z
  .object({
    survivedTo6AM: z.boolean(),
    hourReached: z.number().int().min(0).max(6),
    anomaliesCleared: z.number().int().min(0).max(60),
    powerLeftPct: z.number().int().min(0).max(100),
  })
  .strict();

const asmonMetadataSchema = z
  .object({
    waveReached: z.number().int().min(1).max(100),
    towersBuilt: z.number().int().min(0).max(100),
    bossesDefeated: z.number().int().min(0).max(25),
    livesLeft: z.number().int().min(0).max(20),
  })
  .strict();

const ridgeMetadataSchema = z
  .object({
    trackId: trackIdSchema,
    bestLapMs: z.number().int().min(12000).max(600000),
    totalMs: z.number().int().min(36000).max(1800000),
    maxDriftBoosts: z.number().int().min(0).max(200),
  })
  .strict();

export const leaderboardSubmitSchema = z.discriminatedUnion('game_slug', [
  z
    .object({
      game_slug: z.literal('western-rob-run'),
      player_handle: handleSchema,
      score: z.number().int().min(0).max(50000),
      metadata: westernMetadataSchema,
    })
    .strict(),
  z
    .object({
      game_slug: z.literal('pong-master'),
      player_handle: handleSchema,
      score: z.number().int().min(0).max(25000),
      metadata: pongMetadataSchema,
    })
    .strict(),
  z
    .object({
      game_slug: z.literal('hank-cctv'),
      player_handle: handleSchema,
      score: z.number().int().min(0).max(30000),
      metadata: hankMetadataSchema,
    })
    .strict(),
  z
    .object({
      game_slug: z.literal('asmon-td'),
      player_handle: handleSchema,
      score: z.number().int().min(0).max(100000),
      metadata: asmonMetadataSchema,
    })
    .strict(),
  z
    .object({
      game_slug: z.literal('ridge-rush'),
      player_handle: handleSchema,
      score: z.number().int().min(0).max(50000),
      metadata: ridgeMetadataSchema,
    })
    .strict(),
]);

export type LeaderboardSubmitInput = z.infer<typeof leaderboardSubmitSchema>;

export const ghostPointSchema = z.tuple([
  z.number().int().min(0).max(600000),
  z.number().finite().min(-2000).max(4000),
  z.number().finite().min(-2000).max(4000),
  z.number().finite().min(-6.3).max(6.3),
]);

export const ghostSubmitSchema = z
  .object({
    track_id: trackIdSchema,
    player_handle: handleSchema,
    lap_ms: z.number().int().min(12000).max(600000),
    path: z.array(ghostPointSchema).min(10).max(180),
  })
  .strict();

export type GhostSubmitInput = z.infer<typeof ghostSubmitSchema>;

export const swarmTaskSchema = z
  .object({
    id: z.string().trim().regex(/^[A-Za-z0-9_-]{2,40}$/),
    title: z.string().trim().min(3).max(120),
    owner: z.string().trim().min(2).max(40),
    status: z.enum(SWARM_TASK_STATUSES),
    estimateMin: z.number().int().min(1).max(480),
  })
  .strict();

export const swarmLaneSchema = z
  .object({
    key: z.enum(SWARM_LANE_KEYS),
    label: z.string().trim().min(2).max(40),
    agentRole: z.string().trim().min(2).max(60),
    tasks: z.array(swarmTaskSchema).min(1).max(12),
  })
  .strict();

export const swarmCreateSchema = z
  .object({
    title: z.string().trim().min(3).max(120),
    preset: z.enum(SWARM_PRESETS),
    idea: z.string().trim().min(5).max(800),
  })
  .strict();

export const swarmUpdateSchema = z
  .object({
    status: z.enum(SWARM_STATUSES).optional(),
    lanes: z.array(swarmLaneSchema).length(4).optional(),
  })
  .strict()
  .refine((v) => v.status !== undefined || v.lanes !== undefined, {
    message: 'At least one of status or lanes must be provided',
  });

export const swarmIdSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{8,64}$/, 'Invalid swarm session id');

export const translationCreateSchema = z
  .object({
    raw_input: z.string().trim().min(3).max(1200),
  })
  .strict();

export const MAX_SCORE_BY_GAME: Record<(typeof GAME_SLUGS)[number], number> = {
  'western-rob-run': 50000,
  'pong-master': 25000,
  'hank-cctv': 30000,
  'asmon-td': 100000,
  'ridge-rush': 50000,
};
