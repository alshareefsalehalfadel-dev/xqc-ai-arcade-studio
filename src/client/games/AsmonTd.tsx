import { useCallback, useEffect, useRef, useState } from 'react';
import type { AsmonTdMetadata } from '../../shared/types.ts';
import type { GameComponentProps } from './registry.ts';

type TowerKind = 'sentry' | 'mortar' | 'frost' | 'rail';
type GamePhase = 'ready' | 'playing' | 'victory' | 'defeat' | 'cashed';

interface TowerBlueprint {
  kind: TowerKind;
  key: string;
  label: string;
  shortDesc: string;
  cost: number;
  damage: number;
  rate: number;
  range: number;
  color: string;
  splash?: number;
  slowFactor?: number;
  slowSec?: number;
}

interface Tower {
  id: number;
  kind: TowerKind;
  col: number;
  row: number;
  x: number;
  y: number;
  level: 1 | 2 | 3;
  cooldown: number;
  angle: number;
  totalSpent: number;
  kills: number;
}

interface Enemy {
  id: number;
  kind: 'scout' | 'runner' | 'brute' | 'boss';
  hp: number;
  maxHp: number;
  baseSpeed: number;
  armor: number;
  bounty: number;
  scoreValue: number;
  radius: number;
  dist: number;
  x: number;
  y: number;
  slowTimer: number;
  slowFactor: number;
  hitFlash: number;
}

interface Projectile {
  towerId: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetId: number;
  targetX: number;
  targetY: number;
  damage: number;
  color: string;
  speed: number;
  splash: number;
  kind: 'sentry' | 'mortar';
  life: number;
}

interface BeamFx {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  width: number;
  ttl: number;
  maxTtl: number;
}

interface RingFx {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  ttl: number;
  maxTtl: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  ttl: number;
  maxTtl: number;
}

interface WaveSpawnEntry {
  kind: Enemy['kind'];
  delay: number;
}

interface EngineState {
  phase: GamePhase;
  gold: number;
  lives: number;
  score: number;
  wave: number;
  waveActive: boolean;
  speedMult: 1 | 2;
  selectedKind: TowerKind;
  selectedTowerId: number | null;
  hoverCol: number;
  hoverRow: number;
  towers: Tower[];
  enemies: Enemy[];
  projectiles: Projectile[];
  beams: BeamFx[];
  rings: RingFx[];
  particles: Particle[];
  spawnQueue: WaveSpawnEntry[];
  spawnTimer: number;
  nextId: number;
  towersBuilt: number;
  bossesDefeated: number;
  waveAutoTimer: number;
  reported: boolean;
  hudSyncTimer: number;
  screenShake: number;
}

interface HudSnapshot {
  phase: GamePhase;
  gold: number;
  lives: number;
  score: number;
  wave: number;
  waveActive: boolean;
  enemiesRemaining: number;
  speedMult: 1 | 2;
  selectedKind: TowerKind;
  selectedTower: {
    id: number;
    kind: TowerKind;
    level: 1 | 2 | 3;
    damage: number;
    rate: number;
    range: number;
    upgradeCost: number | null;
    sellValue: number;
    kills: number;
    splash: number;
    slowPct: number;
  } | null;
  towersBuilt: number;
  bossesDefeated: number;
  nextBossIn: number;
  earlyBonusReady: boolean;
}

const CANVAS_W = 960;
const CANVAS_H = 540;
const COLS = 16;
const ROWS = 9;
const CELL = 60;
const MAX_WAVES = 20;
const START_GOLD = 220;
const START_LIVES = 20;

const PALETTE = {
  bg: '#0b0c0e',
  grid: '#121418',
  gridLine: '#1d2129',
  laneOuter: '#262b34',
  laneFill: '#1a1d24',
  laneTick: '#3a4250',
  ink: '#f2f3f5',
  muted: '#9aa1ad',
  amber: '#e09f3e',
  vermilion: '#d64545',
  sage: '#5fa87b',
  slate: '#5c8ec4',
};

const TOWER_ORDER: TowerKind[] = ['sentry', 'mortar', 'frost', 'rail'];

const TOWERS: Record<TowerKind, TowerBlueprint> = {
  sentry: {
    kind: 'sentry',
    key: '1',
    label: 'Sentry',
    shortDesc: 'Fast kinetic bolt',
    cost: 50,
    damage: 16,
    rate: 2.8,
    range: 145,
    color: PALETTE.sage,
  },
  mortar: {
    kind: 'mortar',
    key: '2',
    label: 'Mortar',
    shortDesc: 'Splash AoE shell',
    cost: 90,
    damage: 34,
    rate: 0.72,
    range: 185,
    color: PALETTE.amber,
    splash: 62,
  },
  frost: {
    kind: 'frost',
    key: '3',
    label: 'Frost',
    shortDesc: 'Cryo slow beam',
    cost: 75,
    damage: 8,
    rate: 2.0,
    range: 138,
    color: PALETTE.slate,
    slowFactor: 0.48,
    slowSec: 1.6,
  },
  rail: {
    kind: 'rail',
    key: '4',
    label: 'Rail',
    shortDesc: 'Long sniper beam',
    cost: 130,
    damage: 92,
    rate: 0.48,
    range: 300,
    color: PALETTE.vermilion,
  },
};

const PATH_WAYPOINTS: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [4, 1],
  [4, 5],
  [8, 5],
  [8, 1],
  [12, 1],
  [12, 7],
  [15, 7],
];

interface PathData {
  tileSet: Set<string>;
  points: { x: number; y: number }[];
  cumDist: number[];
  totalLength: number;
}

function buildPathData(): PathData {
  const tileSet = new Set<string>();
  const points: { x: number; y: number }[] = [];

  for (let i = 0; i < PATH_WAYPOINTS.length; i++) {
    const wp = PATH_WAYPOINTS[i];
    if (!wp) continue;
    points.push({ x: wp[0] * CELL + CELL / 2, y: wp[1] * CELL + CELL / 2 });

    const next = PATH_WAYPOINTS[i + 1];
    if (!next) continue;
    const dx = Math.sign(next[0] - wp[0]);
    const dy = Math.sign(next[1] - wp[1]);
    let cx = wp[0];
    let cy = wp[1];
    tileSet.add(`${cx},${cy}`);
    while (cx !== next[0] || cy !== next[1]) {
      cx += dx;
      cy += dy;
      tileSet.add(`${cx},${cy}`);
    }
  }

  const cumDist: number[] = [0];
  let totalLength = 0;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    if (!prev || !curr) continue;
    totalLength += Math.hypot(curr.x - prev.x, curr.y - prev.y);
    cumDist.push(totalLength);
  }

  return { tileSet, points, cumDist, totalLength };
}

const PATH_DATA = buildPathData();

function samplePath(dist: number): { x: number; y: number; angle: number } {
  const clamped = Math.max(0, Math.min(dist, PATH_DATA.totalLength));
  const { points, cumDist } = PATH_DATA;
  for (let i = 1; i < points.length; i++) {
    const d0 = cumDist[i - 1] ?? 0;
    const d1 = cumDist[i] ?? PATH_DATA.totalLength;
    if (clamped <= d1 || i === points.length - 1) {
      const p0 = points[i - 1] ?? { x: 0, y: 0 };
      const p1 = points[i] ?? p0;
      const segLen = Math.max(1, d1 - d0);
      const t = (clamped - d0) / segLen;
      return {
        x: p0.x + (p1.x - p0.x) * t,
        y: p0.y + (p1.y - p0.y) * t,
        angle: Math.atan2(p1.y - p0.y, p1.x - p0.x),
      };
    }
  }
  const last = points[points.length - 1] ?? { x: 0, y: 0 };
  return { x: last.x, y: last.y, angle: 0 };
}

function getTowerStats(kind: TowerKind, level: 1 | 2 | 3) {
  const bp = TOWERS[kind];
  const dmgMult = level === 1 ? 1 : level === 2 ? 1.58 : 2.52;
  const rateMult = level === 1 ? 1 : level === 2 ? 1.18 : 1.4;
  const rangeBonus = (level - 1) * 20;
  const splash = bp.splash ? bp.splash + (level - 1) * 14 : 0;
  const slowFactor = bp.slowFactor
    ? level === 1
      ? bp.slowFactor
      : level === 2
        ? 0.4
        : 0.32
    : 1;
  const upgradeCost =
    level === 1
      ? Math.round(bp.cost * 0.85)
      : level === 2
        ? Math.round(bp.cost * 1.45)
        : null;

  return {
    damage: Math.round(bp.damage * dmgMult),
    rate: Number((bp.rate * rateMult).toFixed(2)),
    range: bp.range + rangeBonus,
    splash,
    slowFactor,
    slowSec: bp.slowSec ? bp.slowSec + (level - 1) * 0.4 : 0,
    upgradeCost,
  };
}

function buildWaveQueue(wave: number): WaveSpawnEntry[] {
  const queue: WaveSpawnEntry[] = [];
  const totalCount = 6 + Math.floor(wave * 1.6);
  const gapBase = Math.max(0.32, 0.92 - wave * 0.025);

  for (let i = 0; i < totalCount; i++) {
    let kind: Enemy['kind'] = 'scout';
    if (wave >= 4 && i % 4 === 3) {
      kind = 'brute';
    } else if (wave >= 3 && i % 3 === 1) {
      kind = 'runner';
    }
    queue.push({ kind, delay: i === 0 ? 0.15 : gapBase });
  }

  if (wave % 5 === 0) {
    queue.push({ kind: 'boss', delay: 1.15 });
  }
  return queue;
}

function createInitialState(): EngineState {
  return {
    phase: 'ready',
    gold: START_GOLD,
    lives: START_LIVES,
    score: 0,
    wave: 0,
    waveActive: false,
    speedMult: 1,
    selectedKind: 'sentry',
    selectedTowerId: null,
    hoverCol: -1,
    hoverRow: -1,
    towers: [],
    enemies: [],
    projectiles: [],
    beams: [],
    rings: [],
    particles: [],
    spawnQueue: [],
    spawnTimer: 0,
    nextId: 1,
    towersBuilt: 0,
    bossesDefeated: 0,
    waveAutoTimer: 0,
    reported: false,
    hudSyncTimer: 0,
    screenShake: 0,
  };
}

function makeHudSnapshot(state: EngineState): HudSnapshot {
  const selTower =
    state.selectedTowerId === null
      ? null
      : state.towers.find((t) => t.id === state.selectedTowerId) ?? null;

  let selectedInfo: HudSnapshot['selectedTower'] = null;
  if (selTower) {
    const stats = getTowerStats(selTower.kind, selTower.level);
    selectedInfo = {
      id: selTower.id,
      kind: selTower.kind,
      level: selTower.level,
      damage: stats.damage,
      rate: stats.rate,
      range: stats.range,
      upgradeCost: stats.upgradeCost,
      sellValue: Math.round(selTower.totalSpent * 0.7),
      kills: selTower.kills,
      splash: stats.splash,
      slowPct: stats.slowFactor < 1 ? Math.round((1 - stats.slowFactor) * 100) : 0,
    };
  }

  const nextBossMod = state.wave % 5;
  const nextBossIn = state.wave === 0 ? 5 : nextBossMod === 0 && state.waveActive ? 0 : 5 - nextBossMod;

  return {
    phase: state.phase,
    gold: state.gold,
    lives: state.lives,
    score: state.score,
    wave: state.wave,
    waveActive: state.waveActive,
    enemiesRemaining: state.enemies.length + state.spawnQueue.length,
    speedMult: state.speedMult,
    selectedKind: state.selectedKind,
    selectedTower: selectedInfo,
    towersBuilt: state.towersBuilt,
    bossesDefeated: state.bossesDefeated,
    nextBossIn,
    earlyBonusReady: state.phase === 'playing' && state.waveActive && state.wave < MAX_WAVES,
  };
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export function AsmonTd({ onRunComplete, onScoreChange }: GameComponentProps<AsmonTdMetadata>) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<EngineState>(createInitialState());
  const onRunCompleteRef = useRef(onRunComplete);
  const onScoreChangeRef = useRef(onScoreChange);
  const lastReportedScoreRef = useRef(-1);

  const [hud, setHud] = useState<HudSnapshot>(() => makeHudSnapshot(stateRef.current));

  useEffect(() => {
    onRunCompleteRef.current = onRunComplete;
  }, [onRunComplete]);

  useEffect(() => {
    onScoreChangeRef.current = onScoreChange;
  }, [onScoreChange]);

  const syncHud = useCallback((forceScore = false) => {
    const s = stateRef.current;
    setHud(makeHudSnapshot(s));
    if (forceScore || s.score !== lastReportedScoreRef.current) {
      lastReportedScoreRef.current = s.score;
      onScoreChangeRef.current?.(s.score);
    }
  }, []);

  const finalizeRun = useCallback((phase: 'victory' | 'defeat' | 'cashed') => {
    const s = stateRef.current;
    if (s.reported) return;
    s.phase = phase;
    s.reported = true;
    const clampedScore = Math.max(0, Math.min(100000, Math.round(s.score)));
    const metadata: AsmonTdMetadata = {
      waveReached: Math.max(1, Math.min(100, Math.max(1, s.wave))),
      towersBuilt: Math.max(0, Math.min(100, s.towersBuilt)),
      bossesDefeated: Math.max(0, Math.min(25, s.bossesDefeated)),
      livesLeft: Math.max(0, Math.min(20, s.lives)),
    };
    s.score = clampedScore;
    syncHud(true);
    onRunCompleteRef.current(clampedScore, metadata);
  }, [syncHud]);

  const restartRun = useCallback(() => {
    stateRef.current = createInitialState();
    lastReportedScoreRef.current = -1;
    syncHud(true);
  }, [syncHud]);

  const sendNextWave = useCallback(() => {
    const s = stateRef.current;
    if (s.phase === 'victory' || s.phase === 'defeat' || s.phase === 'cashed') return;
    if (s.wave >= MAX_WAVES) return;

    if (s.phase === 'playing' && s.waveActive) {
      s.gold += 15;
      s.score += 40;
    }

    s.phase = 'playing';
    s.wave += 1;
    s.waveActive = true;
    s.waveAutoTimer = 0;
    const nextEntries = buildWaveQueue(s.wave);
    s.spawnQueue.push(...nextEntries);
    if (s.spawnTimer <= 0) {
      s.spawnTimer = 0.05;
    }
    syncHud();
  }, [syncHud]);

  const toggleSpeed = useCallback(() => {
    const s = stateRef.current;
    s.speedMult = s.speedMult === 1 ? 2 : 1;
    syncHud();
  }, [syncHud]);

  const pickTowerKind = useCallback((kind: TowerKind) => {
    const s = stateRef.current;
    s.selectedKind = kind;
    s.selectedTowerId = null;
    syncHud();
  }, [syncHud]);

  const upgradeSelectedTower = useCallback(() => {
    const s = stateRef.current;
    if (s.selectedTowerId === null) return;
    if (s.phase === 'victory' || s.phase === 'defeat' || s.phase === 'cashed') return;
    const tower = s.towers.find((t) => t.id === s.selectedTowerId);
    if (!tower || tower.level >= 3) return;
    const stats = getTowerStats(tower.kind, tower.level);
    if (stats.upgradeCost === null || s.gold < stats.upgradeCost) return;

    s.gold -= stats.upgradeCost;
    tower.totalSpent += stats.upgradeCost;
    tower.level = (tower.level + 1) as 2 | 3;
    s.score += 65 * tower.level;
    s.rings.push({
      x: tower.x,
      y: tower.y,
      radius: 12,
      maxRadius: 34,
      color: TOWERS[tower.kind].color,
      ttl: 0.28,
      maxTtl: 0.28,
    });
    syncHud();
  }, [syncHud]);

  const sellSelectedTower = useCallback(() => {
    const s = stateRef.current;
    if (s.selectedTowerId === null) return;
    if (s.phase === 'victory' || s.phase === 'defeat' || s.phase === 'cashed') return;
    const idx = s.towers.findIndex((t) => t.id === s.selectedTowerId);
    if (idx === -1) return;
    const tower = s.towers[idx];
    if (!tower) return;
    s.gold += Math.round(tower.totalSpent * 0.7);
    s.towers.splice(idx, 1);
    s.selectedTowerId = null;
    syncHud();
  }, [syncHud]);

  const handleTileAction = useCallback(
    (col: number, row: number) => {
      const s = stateRef.current;
      if (s.phase === 'victory' || s.phase === 'defeat' || s.phase === 'cashed') return;
      if (col < 0 || col >= COLS || row < 0 || row >= ROWS) return;

      const existing = s.towers.find((t) => t.col === col && t.row === row);
      if (existing) {
        s.selectedTowerId = existing.id;
        syncHud();
        return;
      }

      if (PATH_DATA.tileSet.has(`${col},${row}`)) {
        s.selectedTowerId = null;
        syncHud();
        return;
      }

      const bp = TOWERS[s.selectedKind];
      if (s.gold < bp.cost) {
        s.selectedTowerId = null;
        syncHud();
        return;
      }

      s.gold -= bp.cost;
      const newTower: Tower = {
        id: s.nextId++,
        kind: bp.kind,
        col,
        row,
        x: col * CELL + CELL / 2,
        y: row * CELL + CELL / 2,
        level: 1,
        cooldown: 0.08,
        angle: 0,
        totalSpent: bp.cost,
        kills: 0,
      };
      s.towers.push(newTower);
      s.towersBuilt += 1;
      s.score += 25;
      s.selectedTowerId = newTower.id;
      s.rings.push({
        x: newTower.x,
        y: newTower.y,
        radius: 10,
        maxRadius: 30,
        color: bp.color,
        ttl: 0.24,
        maxTtl: 0.24,
      });
      syncHud();
    },
    [syncHud],
  );

  const handleCanvasPointerMove = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * CANVAS_W;
    const y = ((e.clientY - rect.top) / rect.height) * CANVAS_H;
    stateRef.current.hoverCol = Math.floor(x / CELL);
    stateRef.current.hoverRow = Math.floor(y / CELL);
  }, []);

  const handleCanvasPointerLeave = useCallback(() => {
    stateRef.current.hoverCol = -1;
    stateRef.current.hoverRow = -1;
  }, []);

  const handleCanvasPointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * CANVAS_W;
      const y = ((e.clientY - rect.top) / rect.height) * CANVAS_H;
      const col = Math.floor(x / CELL);
      const row = Math.floor(y / CELL);
      stateRef.current.hoverCol = col;
      stateRef.current.hoverRow = row;
      handleTileAction(col, row);
    },
    [handleTileAction],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === '1') {
        pickTowerKind('sentry');
      } else if (key === '2') {
        pickTowerKind('mortar');
      } else if (key === '3') {
        pickTowerKind('frost');
      } else if (key === '4') {
        pickTowerKind('rail');
      } else if (key === ' ') {
        e.preventDefault();
        sendNextWave();
      } else if (key === 'f') {
        toggleSpeed();
      } else if (key === 'u') {
        upgradeSelectedTower();
      } else if (key === 'x') {
        sellSelectedTower();
      } else if (key === 'r') {
        restartRun();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pickTowerKind, restartRun, sellSelectedTower, sendNextWave, toggleSpeed, upgradeSelectedTower]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();

    const spawnEnemy = (s: EngineState, kind: Enemy['kind']) => {
      const wScale = Math.pow(1.19, Math.max(0, s.wave - 1));
      const start = samplePath(0);
      let maxHp = 44 * wScale;
      let baseSpeed = 72 + Math.min(36, s.wave * 1.6);
      let armor = 0;
      let bounty = 12 + Math.floor(s.wave * 1.1);
      let scoreValue = 45 + s.wave * 6;
      let radius = 11;

      if (kind === 'runner') {
        maxHp = 29 * wScale;
        baseSpeed = 112 + Math.min(44, s.wave * 2);
        bounty = 14 + Math.floor(s.wave * 1.1);
        scoreValue = 55 + s.wave * 7;
        radius = 9;
      } else if (kind === 'brute') {
        maxHp = 118 * wScale;
        baseSpeed = 50 + Math.min(22, s.wave);
        armor = 2 + Math.floor(s.wave * 0.4);
        bounty = 24 + Math.floor(s.wave * 1.6);
        scoreValue = 110 + s.wave * 12;
        radius = 15;
      } else if (kind === 'boss') {
        maxHp = 520 * wScale;
        baseSpeed = 40 + Math.min(18, s.wave * 0.8);
        armor = 5 + Math.floor(s.wave * 0.8);
        bounty = 135 + s.wave * 14;
        scoreValue = 680 + s.wave * 60;
        radius = 21;
      }

      s.enemies.push({
        id: s.nextId++,
        kind,
        hp: maxHp,
        maxHp,
        baseSpeed,
        armor,
        bounty,
        scoreValue,
        radius,
        dist: 0,
        x: start.x,
        y: start.y,
        slowTimer: 0,
        slowFactor: 1,
        hitFlash: 0,
      });
    };

    const emitParticles = (s: EngineState, x: number, y: number, color: string, count: number) => {
      for (let i = 0; i < count; i++) {
        if (s.particles.length > 180) break;
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
        const speed = 35 + Math.random() * 75;
        s.particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: 2 + Math.random() * 2.5,
          color,
          ttl: 0.28 + Math.random() * 0.2,
          maxTtl: 0.48,
        });
      }
    };

    const damageEnemy = (
      s: EngineState,
      enemy: Enemy,
      rawDamage: number,
      sourceTower: Tower | undefined,
      color: string,
      ignoreArmor = false,
    ) => {
      const effective = ignoreArmor ? rawDamage : Math.max(2, rawDamage - enemy.armor);
      enemy.hp -= effective;
      enemy.hitFlash = 0.08;
      if (enemy.hp <= 0) {
        s.gold += enemy.bounty;
        s.score += enemy.scoreValue;
        if (sourceTower) sourceTower.kills += 1;
        if (enemy.kind === 'boss') {
          s.bossesDefeated += 1;
          s.screenShake = Math.min(6, s.screenShake + 4.5);
          emitParticles(s, enemy.x, enemy.y, PALETTE.vermilion, 16);
        } else {
          emitParticles(s, enemy.x, enemy.y, color, 6);
        }
      }
    };

    const stepSimulation = (s: EngineState, simDt: number) => {
      if (s.phase !== 'playing') return;

      if (s.spawnQueue.length > 0) {
        s.spawnTimer -= simDt;
        if (s.spawnTimer <= 0) {
          const entry = s.spawnQueue.shift();
          if (entry) {
            spawnEnemy(s, entry.kind);
            s.spawnTimer = s.spawnQueue[0]?.delay ?? 0;
          }
        }
      }

      for (let i = s.enemies.length - 1; i >= 0; i--) {
        const enemy = s.enemies[i];
        if (!enemy) continue;
        if (enemy.hp <= 0) {
          s.enemies.splice(i, 1);
          continue;
        }
        if (enemy.slowTimer > 0) {
          enemy.slowTimer -= simDt;
          if (enemy.slowTimer <= 0) {
            enemy.slowFactor = 1;
          }
        }
        if (enemy.hitFlash > 0) {
          enemy.hitFlash -= simDt;
        }
        enemy.dist += enemy.baseSpeed * enemy.slowFactor * simDt;
        if (enemy.dist >= PATH_DATA.totalLength) {
          const leakCost = enemy.kind === 'boss' ? 5 : 1;
          s.lives = Math.max(0, s.lives - leakCost);
          s.screenShake = Math.min(6, s.screenShake + (enemy.kind === 'boss' ? 5 : 2.5));
          s.enemies.splice(i, 1);
          if (s.lives <= 0) {
            finalizeRun('defeat');
            return;
          }
          continue;
        }
        const pos = samplePath(enemy.dist);
        enemy.x = pos.x;
        enemy.y = pos.y;
      }

      for (const tower of s.towers) {
        const bp = TOWERS[tower.kind];
        const stats = getTowerStats(tower.kind, tower.level);
        tower.cooldown -= simDt;
        if (tower.cooldown > 0) continue;

        let best: Enemy | null = null;
        for (const enemy of s.enemies) {
          if (enemy.hp <= 0) continue;
          const d = Math.hypot(enemy.x - tower.x, enemy.y - tower.y);
          if (d <= stats.range) {
            if (!best || enemy.dist > best.dist) {
              best = enemy;
            }
          }
        }

        if (!best) continue;
        tower.angle = Math.atan2(best.y - tower.y, best.x - tower.x);
        tower.cooldown = 1 / stats.rate;

        if (tower.kind === 'sentry') {
          const speed = 520;
          const dx = best.x - tower.x;
          const dy = best.y - tower.y;
          const len = Math.max(1, Math.hypot(dx, dy));
          s.projectiles.push({
            towerId: tower.id,
            x: tower.x + (dx / len) * 16,
            y: tower.y + (dy / len) * 16,
            vx: (dx / len) * speed,
            vy: (dy / len) * speed,
            targetId: best.id,
            targetX: best.x,
            targetY: best.y,
            damage: stats.damage,
            color: bp.color,
            speed,
            splash: 0,
            kind: 'sentry',
            life: 0.9,
          });
        } else if (tower.kind === 'mortar') {
          const speed = 290;
          const dx = best.x - tower.x;
          const dy = best.y - tower.y;
          const len = Math.max(1, Math.hypot(dx, dy));
          s.projectiles.push({
            towerId: tower.id,
            x: tower.x + (dx / len) * 14,
            y: tower.y + (dy / len) * 14,
            vx: (dx / len) * speed,
            vy: (dy / len) * speed,
            targetId: best.id,
            targetX: best.x,
            targetY: best.y,
            damage: stats.damage,
            color: bp.color,
            speed,
            splash: stats.splash,
            kind: 'mortar',
            life: 1.4,
          });
        } else if (tower.kind === 'frost') {
          best.slowFactor = Math.min(best.slowFactor, stats.slowFactor);
          best.slowTimer = Math.max(best.slowTimer, stats.slowSec);
          damageEnemy(s, best, stats.damage, tower, bp.color, true);
          s.beams.push({
            x1: tower.x,
            y1: tower.y,
            x2: best.x,
            y2: best.y,
            color: bp.color,
            width: 2.5,
            ttl: 0.16,
            maxTtl: 0.16,
          });
        } else if (tower.kind === 'rail') {
          damageEnemy(s, best, stats.damage, tower, bp.color, true);
          s.beams.push({
            x1: tower.x + Math.cos(tower.angle) * 18,
            y1: tower.y + Math.sin(tower.angle) * 18,
            x2: best.x,
            y2: best.y,
            color: bp.color,
            width: 4,
            ttl: 0.24,
            maxTtl: 0.24,
          });
          s.screenShake = Math.min(6, s.screenShake + 1.4);
          emitParticles(s, best.x, best.y, PALETTE.vermilion, 5);
        }
      }

      for (let i = s.projectiles.length - 1; i >= 0; i--) {
        const p = s.projectiles[i];
        if (!p) continue;
        p.life -= simDt;
        const target = s.enemies.find((en) => en.id === p.targetId && en.hp > 0);
        if (target && p.kind === 'sentry') {
          const dx = target.x - p.x;
          const dy = target.y - p.y;
          const len = Math.max(1, Math.hypot(dx, dy));
          p.vx = (dx / len) * p.speed;
          p.vy = (dy / len) * p.speed;
          p.targetX = target.x;
          p.targetY = target.y;
        }
        p.x += p.vx * simDt;
        p.y += p.vy * simDt;

        const distToGoal = Math.hypot(p.targetX - p.x, p.targetY - p.y);
        if (distToGoal <= 14 || p.life <= 0) {
          const ownerTower = s.towers.find((t) => t.id === p.towerId);
          if (p.kind === 'mortar') {
            s.rings.push({
              x: p.x,
              y: p.y,
              radius: 8,
              maxRadius: p.splash,
              color: p.color,
              ttl: 0.24,
              maxTtl: 0.24,
            });
            for (const en of s.enemies) {
              if (en.hp <= 0) continue;
              if (Math.hypot(en.x - p.x, en.y - p.y) <= p.splash + en.radius) {
                damageEnemy(s, en, p.damage, ownerTower, p.color, false);
              }
            }
            emitParticles(s, p.x, p.y, PALETTE.amber, 7);
          } else if (target) {
            damageEnemy(s, target, p.damage, ownerTower, p.color, false);
          }
          s.projectiles.splice(i, 1);
        }
      }

      for (let i = s.enemies.length - 1; i >= 0; i--) {
        const enemy = s.enemies[i];
        if (enemy && enemy.hp <= 0) {
          s.enemies.splice(i, 1);
        }
      }

      if (s.waveActive && s.spawnQueue.length === 0 && s.enemies.length === 0) {
        s.waveActive = false;
        const clearGold = 35 + s.wave * 8;
        s.gold += clearGold;
        s.score += 180 + s.wave * 35;
        if (s.wave >= MAX_WAVES) {
          s.score += s.lives * 150;
          finalizeRun('victory');
          return;
        }
        s.waveAutoTimer = 5.5;
      } else if (!s.waveActive && s.wave > 0 && s.wave < MAX_WAVES) {
        s.waveAutoTimer -= simDt;
        if (s.waveAutoTimer <= 0) {
          sendNextWave();
        }
      }
    };

    const draw = (s: EngineState) => {
      ctx.save();
      if (s.screenShake > 0.1) {
        const sx = (Math.random() - 0.5) * s.screenShake * 2;
        const sy = (Math.random() - 0.5) * s.screenShake * 2;
        ctx.translate(sx, sy);
      }

      ctx.fillStyle = PALETTE.bg;
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

      // Subtle architectural grid cells
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const isPath = PATH_DATA.tileSet.has(`${c},${r}`);
          const x = c * CELL;
          const y = r * CELL;
          ctx.fillStyle = isPath ? PALETTE.bg : (r + c) % 2 === 0 ? '#111317' : '#0f1115';
          ctx.fillRect(x, y, CELL, CELL);
          ctx.strokeStyle = PALETTE.gridLine;
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 0.5, y + 0.5, CELL - 1, CELL - 1);
        }
      }

      // Path outer border & interior lane
      const pts = PATH_DATA.points;
      if (pts.length >= 2) {
        ctx.lineCap = 'square';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        const first = pts[0]!;
        ctx.moveTo(first.x, first.y);
        for (let i = 1; i < pts.length; i++) {
          const p = pts[i]!;
          ctx.lineTo(p.x, p.y);
        }
        ctx.strokeStyle = PALETTE.laneOuter;
        ctx.lineWidth = 48;
        ctx.stroke();

        ctx.strokeStyle = PALETTE.laneFill;
        ctx.lineWidth = 42;
        ctx.stroke();

        ctx.setLineDash([8, 12]);
        ctx.strokeStyle = PALETTE.laneTick;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Directional ticks along path
      ctx.strokeStyle = '#4c5566';
      ctx.lineWidth = 1.6;
      for (let d = 55; d < PATH_DATA.totalLength - 40; d += 95) {
        const pt = samplePath(d);
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.angle);
        ctx.beginPath();
        ctx.moveTo(-4, -5);
        ctx.lineTo(4, 0);
        ctx.lineTo(-4, 5);
        ctx.stroke();
        ctx.restore();
      }

      // Spawn & Citadel markers
      const spawnPt = samplePath(0);
      const endPt = samplePath(PATH_DATA.totalLength);
      ctx.fillStyle = '#241515';
      ctx.strokeStyle = PALETTE.vermilion;
      ctx.lineWidth = 2;
      ctx.fillRect(spawnPt.x - 22, spawnPt.y - 22, 44, 44);
      ctx.strokeRect(spawnPt.x - 22, spawnPt.y - 22, 44, 44);
      ctx.fillStyle = PALETTE.ink;
      ctx.font = "600 9px 'JetBrains Mono', monospace";
      ctx.textAlign = 'center';
      ctx.fillText('SPAWN', spawnPt.x, spawnPt.y + 3);

      ctx.fillStyle = '#142119';
      ctx.strokeStyle = PALETTE.sage;
      ctx.lineWidth = 2;
      ctx.fillRect(endPt.x - 23, endPt.y - 23, 46, 46);
      ctx.strokeRect(endPt.x - 23, endPt.y - 23, 46, 46);
      ctx.fillStyle = PALETTE.ink;
      ctx.fillText('KEEP', endPt.x, endPt.y - 1);
      ctx.fillStyle = PALETTE.sage;
      ctx.fillText(`${s.lives} HP`, endPt.x, endPt.y + 11);

      // Selected tower range circle
      if (s.selectedTowerId !== null) {
        const sel = s.towers.find((t) => t.id === s.selectedTowerId);
        if (sel) {
          const stats = getTowerStats(sel.kind, sel.level);
          ctx.beginPath();
          ctx.arc(sel.x, sel.y, stats.range, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(224, 159, 62, 0.06)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(224, 159, 62, 0.45)';
          ctx.lineWidth = 1.2;
          ctx.setLineDash([5, 5]);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      // Hover placement preview
      if (
        (s.phase === 'ready' || s.phase === 'playing') &&
        s.hoverCol >= 0 &&
        s.hoverCol < COLS &&
        s.hoverRow >= 0 &&
        s.hoverRow < ROWS
      ) {
        const occupied = s.towers.some((t) => t.col === s.hoverCol && t.row === s.hoverRow);
        const onPath = PATH_DATA.tileSet.has(`${s.hoverCol},${s.hoverRow}`);
        const bp = TOWERS[s.selectedKind];
        const canAfford = s.gold >= bp.cost;
        const hx = s.hoverCol * CELL;
        const hy = s.hoverRow * CELL;
        const cx = hx + CELL / 2;
        const cy = hy + CELL / 2;

        if (!occupied) {
          const valid = !onPath && canAfford;
          ctx.fillStyle = valid ? 'rgba(95, 168, 123, 0.12)' : 'rgba(214, 69, 69, 0.14)';
          ctx.fillRect(hx + 2, hy + 2, CELL - 4, CELL - 4);
          ctx.strokeStyle = valid ? PALETTE.sage : PALETTE.vermilion;
          ctx.lineWidth = 1.4;
          ctx.strokeRect(hx + 2, hy + 2, CELL - 4, CELL - 4);

          if (valid) {
            ctx.beginPath();
            ctx.arc(cx, cy, bp.range, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(242, 243, 245, 0.22)';
            ctx.lineWidth = 1;
            ctx.setLineDash([4, 4]);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }
      }

      // Towers
      for (const tower of s.towers) {
        const bp = TOWERS[tower.kind];
        const isSelected = tower.id === s.selectedTowerId;

        ctx.fillStyle = '#181b21';
        ctx.strokeStyle = isSelected ? PALETTE.amber : '#343a47';
        ctx.lineWidth = isSelected ? 2 : 1.2;
        ctx.fillRect(tower.x - 21, tower.y - 21, 42, 42);
        ctx.strokeRect(tower.x - 21, tower.y - 21, 42, 42);

        ctx.save();
        ctx.translate(tower.x, tower.y);
        ctx.rotate(tower.angle);

        ctx.fillStyle = bp.color;
        if (tower.kind === 'sentry') {
          ctx.beginPath();
          ctx.arc(0, 0, 10, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = PALETTE.ink;
          ctx.fillRect(2, -3, 15, 6);
        } else if (tower.kind === 'mortar') {
          ctx.fillRect(-11, -11, 22, 22);
          ctx.fillStyle = '#121418';
          ctx.beginPath();
          ctx.arc(0, 0, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = bp.color;
          ctx.fillRect(4, -5, 11, 10);
        } else if (tower.kind === 'frost') {
          ctx.beginPath();
          ctx.moveTo(0, -13);
          ctx.lineTo(13, 0);
          ctx.lineTo(0, 13);
          ctx.lineTo(-13, 0);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = PALETTE.ink;
          ctx.beginPath();
          ctx.arc(0, 0, 4, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(-10, -8, 16, 16);
          ctx.fillStyle = PALETTE.ink;
          ctx.fillRect(4, -2.5, 19, 5);
        }
        ctx.restore();

        // Upgrade pips
        for (let p = 0; p < tower.level; p++) {
          ctx.fillStyle = bp.color;
          ctx.fillRect(tower.x - 12 + p * 9, tower.y + 13, 6, 4);
        }
      }

      // Enemies
      for (const enemy of s.enemies) {
        const slowed = enemy.slowTimer > 0;
        let fill = PALETTE.amber;
        if (enemy.kind === 'runner') fill = '#d9b566';
        else if (enemy.kind === 'brute') fill = '#a1a8b5';
        else if (enemy.kind === 'boss') fill = PALETTE.vermilion;
        if (enemy.hitFlash > 0) fill = PALETTE.ink;

        ctx.save();
        ctx.translate(enemy.x, enemy.y);
        ctx.fillStyle = fill;
        ctx.strokeStyle = slowed ? PALETTE.slate : '#0b0c0e';
        ctx.lineWidth = slowed ? 2.5 : 1.5;

        if (enemy.kind === 'boss') {
          ctx.beginPath();
          for (let k = 0; k < 6; k++) {
            const a = (Math.PI / 3) * k;
            const px = Math.cos(a) * enemy.radius;
            const py = Math.sin(a) * enemy.radius;
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else if (enemy.kind === 'brute') {
          ctx.fillRect(-enemy.radius, -enemy.radius, enemy.radius * 2, enemy.radius * 2);
          ctx.strokeRect(-enemy.radius, -enemy.radius, enemy.radius * 2, enemy.radius * 2);
        } else if (enemy.kind === 'runner') {
          ctx.beginPath();
          ctx.moveTo(enemy.radius + 2, 0);
          ctx.lineTo(-enemy.radius, -enemy.radius * 0.85);
          ctx.lineTo(-enemy.radius, enemy.radius * 0.85);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(0, 0, enemy.radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();

        // Health bar
        const barW = enemy.kind === 'boss' ? 46 : Math.max(22, enemy.radius * 2);
        const barH = enemy.kind === 'boss' ? 6 : 4;
        const hpRatio = Math.max(0, Math.min(1, enemy.hp / enemy.maxHp));
        const bx = enemy.x - barW / 2;
        const by = enemy.y - enemy.radius - 10;
        ctx.fillStyle = '#0b0c0e';
        ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
        ctx.fillStyle = enemy.kind === 'boss' ? PALETTE.vermilion : hpRatio > 0.45 ? PALETTE.sage : PALETTE.amber;
        ctx.fillRect(bx, by, barW * hpRatio, barH);
        if (enemy.kind === 'boss') {
          ctx.fillStyle = PALETTE.ink;
          ctx.font = "600 9px 'JetBrains Mono', monospace";
          ctx.textAlign = 'center';
          ctx.fillText(`BOSS ${Math.ceil(enemy.hp)}`, enemy.x, by - 4);
        }
      }

      // Projectiles
      for (const p of s.projectiles) {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.kind === 'mortar' ? 5 : 3, 0, Math.PI * 2);
        ctx.fill();
      }

      // Beams
      for (const b of s.beams) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, b.ttl / b.maxTtl);
        ctx.strokeStyle = b.color;
        ctx.lineWidth = b.width;
        ctx.beginPath();
        ctx.moveTo(b.x1, b.y1);
        ctx.lineTo(b.x2, b.y2);
        ctx.stroke();
        ctx.restore();
      }

      // Rings
      for (const r of s.rings) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, r.ttl / r.maxTtl);
        ctx.strokeStyle = r.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Particles
      for (const pt of s.particles) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, pt.ttl / pt.maxTtl);
        ctx.fillStyle = pt.color;
        ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
        ctx.restore();
      }

      // Subtle next-wave timer badge on canvas
      if (s.phase === 'playing' && !s.waveActive && s.wave > 0 && s.wave < MAX_WAVES) {
        ctx.fillStyle = 'rgba(18, 20, 24, 0.9)';
        ctx.strokeStyle = PALETTE.amber;
        ctx.lineWidth = 1;
        ctx.fillRect(CANVAS_W / 2 - 116, 12, 232, 26);
        ctx.strokeRect(CANVAS_W / 2 - 116, 12, 232, 26);
        ctx.fillStyle = PALETTE.ink;
        ctx.font = "600 11px 'JetBrains Mono', monospace";
        ctx.textAlign = 'center';
        ctx.fillText(`NEXT WAVE IN ${Math.max(0, s.waveAutoTimer).toFixed(1)}S [SPACE]`, CANVAS_W / 2, 29);
      }

      ctx.restore();
    };

    const tick = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      const s = stateRef.current;
      const simDt = dt * s.speedMult;

      if (s.screenShake > 0) {
        s.screenShake = Math.max(0, s.screenShake - dt * 16);
      }

      for (let i = s.beams.length - 1; i >= 0; i--) {
        const b = s.beams[i];
        if (!b) continue;
        b.ttl -= dt;
        if (b.ttl <= 0) s.beams.splice(i, 1);
      }
      for (let i = s.rings.length - 1; i >= 0; i--) {
        const r = s.rings[i];
        if (!r) continue;
        r.ttl -= dt;
        const progress = 1 - Math.max(0, r.ttl / r.maxTtl);
        r.radius = 8 + (r.maxRadius - 8) * progress;
        if (r.ttl <= 0) s.rings.splice(i, 1);
      }
      for (let i = s.particles.length - 1; i >= 0; i--) {
        const pt = s.particles[i];
        if (!pt) continue;
        pt.ttl -= dt;
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        if (pt.ttl <= 0) s.particles.splice(i, 1);
      }

      stepSimulation(s, simDt);

      s.hudSyncTimer += dt;
      if (s.hudSyncTimer >= 0.14) {
        s.hudSyncTimer = 0;
        syncHud();
      }

      draw(s);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [finalizeRun, sendNextWave, syncHud]);

  const isEnded = hud.phase === 'victory' || hud.phase === 'defeat' || hud.phase === 'cashed';

  return (
    <div className="game-root">
      <div className="game-toolbar">
        <div className="game-hud-row">
          <span className="game-badge">GOLD {hud.gold}</span>
          <span className="game-badge">LIVES {hud.lives}</span>
          <span className="game-badge">
            WAVE {hud.wave}/{MAX_WAVES}
          </span>
          <span className="game-badge">SCORE {hud.score}</span>
          <span className="game-badge">
            {hud.nextBossIn === 0 ? 'BOSS LIVE' : `BOSS IN ${hud.nextBossIn}`}
          </span>
        </div>

        <div className="game-hud-row">
          <button
            type="button"
            className={`game-chip ${hud.speedMult === 2 ? 'game-chip-active' : ''}`}
            onClick={toggleSpeed}
            aria-label="Toggle simulation speed"
          >
            {hud.speedMult}x [F]
          </button>
          <button
            type="button"
            className="arcade-btn arcade-btn-primary"
            onClick={sendNextWave}
            disabled={isEnded || hud.wave >= MAX_WAVES}
          >
            {hud.wave === 0
              ? 'Start Wave 1'
              : hud.earlyBonusReady
                ? 'Send Early (+15g)'
                : `Send Wave ${Math.min(MAX_WAVES, hud.wave + 1)}`}
          </button>
          {hud.wave >= 1 && !isEnded ? (
            <button
              type="button"
              className="arcade-btn arcade-btn-sage"
              onClick={() => finalizeRun('cashed')}
            >
              Cash Out Run
            </button>
          ) : null}
          <button type="button" className="arcade-btn arcade-btn-ghost" onClick={restartRun}>
            Restart [R]
          </button>
        </div>
      </div>

      <div className="game-canvas-wrap">
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          className="game-canvas"
          onPointerMove={handleCanvasPointerMove}
          onPointerLeave={handleCanvasPointerLeave}
          onPointerDown={handleCanvasPointerDown}
          aria-label="Asmon Tower Defense playfield"
        />

        {isEnded ? (
          <div className="game-overlay">
            <h3>
              {hud.phase === 'victory'
                ? 'Citadel Held — Wave 20 Clear'
                : hud.phase === 'cashed'
                  ? 'Run Cashed Out'
                  : 'Citadel Breached'}
            </h3>
            <p className="mono">
              Score {hud.score} · Wave {Math.max(1, hud.wave)} · Towers {hud.towersBuilt} · Bosses{' '}
              {hud.bossesDefeated} · Lives {hud.lives}
            </p>
            <button type="button" className="arcade-btn arcade-btn-primary" onClick={restartRun}>
              Play Again [R]
            </button>
          </div>
        ) : null}
      </div>

      <div className="game-toolbar">
        <div className="game-hud-row">
          {TOWER_ORDER.map((kind) => {
            const bp = TOWERS[kind];
            const active = hud.selectedKind === kind && hud.selectedTower === null;
            return (
              <button
                key={kind}
                type="button"
                className={`touch-btn ${active ? 'game-chip-active' : ''}`}
                onClick={() => pickTowerKind(kind)}
                disabled={isEnded}
              >
                [{bp.key}] {bp.label} {bp.cost}g
              </button>
            );
          })}
        </div>

        <div className="game-hud-row">
          {hud.selectedTower ? (
            <>
              <span className="game-badge">
                {TOWERS[hud.selectedTower.kind].label} Lv{hud.selectedTower.level} · DMG{' '}
                {hud.selectedTower.damage} · {hud.selectedTower.rate}/s · RNG{' '}
                {hud.selectedTower.range}
                {hud.selectedTower.splash > 0 ? ` · AOE ${hud.selectedTower.splash}` : ''}
                {hud.selectedTower.slowPct > 0 ? ` · SLOW ${hud.selectedTower.slowPct}%` : ''}
              </span>
              {hud.selectedTower.upgradeCost !== null ? (
                <button
                  type="button"
                  className="touch-btn arcade-btn-primary"
                  onClick={upgradeSelectedTower}
                  disabled={hud.gold < hud.selectedTower.upgradeCost || isEnded}
                >
                  Upgrade {hud.selectedTower.upgradeCost}g [U]
                </button>
              ) : (
                <span className="game-badge">MAX TIER</span>
              )}
              <button
                type="button"
                className="touch-btn arcade-btn-danger"
                onClick={sellSelectedTower}
                disabled={isEnded}
              >
                Sell +{hud.selectedTower.sellValue}g [X]
              </button>
            </>
          ) : (
            <span className="controls-note">
              {TOWERS[hud.selectedKind].shortDesc} · Click grid to build, click tower to inspect.
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
