import type { GameSlug, GhostPoint, GhostRun, TrackId } from '../../shared/types.ts';

export interface GameComponentProps<M = Record<string, unknown>> {
  onRunComplete: (score: number, metadata: M) => void;
  onScoreChange?: (score: number) => void;
  bestGhost?: GhostRun | null;
  onGhostComplete?: (trackId: TrackId, lapMs: number, path: GhostPoint[]) => void;
}

export interface GameDefinition {
  slug: GameSlug;
  title: string;
  subtitle: string;
  category: string;
  controlsHint: string;
  canvasWidth: number;
  canvasHeight: number;
  tag: string;
  maxScore: number;
  instructions: string;
}

export const GAME_REGISTRY: GameDefinition[] = [
  {
    slug: 'western-rob-run',
    title: 'Western Rob Run',
    subtitle: 'Top-down bank heist with sight-cone patrols, weapon loadouts, and wagon extraction.',
    category: 'Action / Stealth',
    controlsHint: 'WASD / Arrows Move · Mouse Aim + Click Shoot · Space Auto-Aim · E Grab · R Restart',
    canvasWidth: 960,
    canvasHeight: 540,
    tag: 'amber',
    maxScore: 50000,
    instructions:
      'Pick a loadout before breaching the vault. Grab loot bags, slip past or neutralize Sheriff sight cones, and bank bags at the green extraction wagon before the 90-second timer expires.',
  },
  {
    slug: 'pong-master',
    title: 'Pong Master',
    subtitle: '2.5D perspective table tennis with opt-in local webcam motion tracking.',
    category: 'Sports / Vision',
    controlsHint: 'Mouse / Touch Drag · A/D or Arrows or W/S · Webcam Motion (Local) · R Restart',
    canvasWidth: 960,
    canvasHeight: 540,
    tag: 'slate',
    maxScore: 25000,
    instructions:
      'First to 7 points wins. Steer with mouse, touch, keyboard, or enable optional webcam motion tracking processed strictly in browser memory with zero uploads.',
  },
  {
    slug: 'hank-cctv',
    title: 'Hank CCTV',
    subtitle: 'Corporate surveillance terminal across 6 live office feeds with door seal power routing.',
    category: 'Horror / Strategy',
    controlsHint: 'Keys 1-6 Switch Cam · Space Purge Anomaly · Q/E Seal Doors · R Restart',
    canvasWidth: 960,
    canvasHeight: 540,
    tag: 'vermilion',
    maxScore: 30000,
    instructions:
      'Monitor all 6 rooms from 12:00 AM to 6:00 AM. Purge anomalies on the active camera before breach pressure maxes out. Seal Left or Right doors sparingly to slow threats without draining power.',
  },
  {
    slug: 'asmon-td',
    title: 'Asmon Tower Defense',
    subtitle: 'Multi-lane stronghold defense featuring turret synergies, upgrades, and boss waves.',
    category: 'Strategy / TD',
    controlsHint: 'Click / Tap Tile to Build or Upgrade · Keys 1-4 Tower Type · Space Wave · F 2x · U/X Upgrade/Sell · R Restart',
    canvasWidth: 960,
    canvasHeight: 540,
    tag: 'sage',
    maxScore: 100000,
    instructions:
      'Hold the choke points with balanced tower placement. Spend scrap wisely between waves and focus fire on armored bosses before your stronghold runs out of lives.',
  },
  {
    slug: 'ridge-rush',
    title: 'Ridge Rush',
    subtitle: 'Top-down rally drift time trial with boost chains and persistent ghost replays.',
    category: 'Racing / Time Trial',
    controlsHint: 'WASD / Arrows Drive · Shift / Space Drift Boost · R Restart',
    canvasWidth: 960,
    canvasHeight: 540,
    tag: 'amber',
    maxScore: 50000,
    instructions:
      'Master hairpin apexes across Ridge Hairpin and Canyon Switchback. Hold drift through corners to trigger exit boosts and beat the saved server ghost lap.',
  },
];

export function getGameBySlug(slug: GameSlug): GameDefinition | undefined {
  return GAME_REGISTRY.find((game) => game.slug === slug);
}

export function getGameSpec(slug: GameSlug): GameDefinition {
  const found = GAME_REGISTRY.find((game) => game.slug === slug);
  if (!found) {
    throw new Error(`Unknown game slug: ${slug}`);
  }
  return found;
}
