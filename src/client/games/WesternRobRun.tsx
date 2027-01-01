import { useCallback, useEffect, useRef, useState } from 'react';
import type { WesternRobRunMetadata } from '../../shared/types.ts';
import type { GameComponentProps } from './registry.ts';

type LoadoutId = WesternRobRunMetadata['loadout'];
type GamePhase = 'ready' | 'playing' | 'ended';
type EnemyState = 'patrol' | 'alert' | 'chase' | 'fire';

interface LoadoutSpec {
  id: LoadoutId;
  label: string;
  damage: number;
  pellets: number;
  spread: number;
  range: number;
  speed: number;
  cooldown: number;
  clipSize: number;
  reloadTime: number;
  loudRadius: number;
}

const CANVAS_W = 960;
const CANVAS_H = 540;
const MAX_SCORE = 50000;
const INITIAL_TIME = 90;
const MAX_TIME = 120;
const PLAYER_RADIUS = 13;
const ENEMY_RADIUS = 13;
const MAX_CARRY = 4;

const LOADOUTS: Record<LoadoutId, LoadoutSpec> = {
  revolver: {
    id: 'revolver',
    label: 'Revolver',
    damage: 42,
    pellets: 1,
    spread: 0.04,
    range: 460,
    speed: 680,
    cooldown: 0.27,
    clipSize: 6,
    reloadTime: 0.85,
    loudRadius: 270,
  },
  shotgun: {
    id: 'shotgun',
    label: 'Shotgun',
    damage: 28,
    pellets: 3,
    spread: 0.25,
    range: 270,
    speed: 600,
    cooldown: 0.56,
    clipSize: 4,
    reloadTime: 1.15,
    loudRadius: 340,
  },
  repeater: {
    id: 'repeater',
    label: 'Repeater',
    damage: 50,
    pellets: 1,
    spread: 0.015,
    range: 700,
    speed: 880,
    cooldown: 0.21,
    clipSize: 8,
    reloadTime: 1.25,
    loudRadius: 310,
  },
};

interface Wall {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'bank' | 'wood' | 'crate' | 'counter';
}

const WALLS: Wall[] = [
  // Outer perimeter
  { x: 0, y: 0, w: CANVAS_W, h: 16, kind: 'wood' },
  { x: 0, y: CANVAS_H - 16, w: CANVAS_W, h: 16, kind: 'wood' },
  { x: 0, y: 0, w: 16, h: CANVAS_H, kind: 'wood' },
  { x: CANVAS_W - 16, y: 0, w: 16, h: CANVAS_H, kind: 'wood' },

  // Bank vault building (left side)
  { x: 24, y: 52, w: 286, h: 18, kind: 'bank' },
  { x: 24, y: CANVAS_H - 70, w: 286, h: 18, kind: 'bank' },
  { x: 292, y: 52, w: 18, h: 146, kind: 'bank' },
  { x: 292, y: 292, w: 18, h: 196, kind: 'bank' },
  // Vault divider
  { x: 148, y: 70, w: 16, h: 145, kind: 'bank' },
  { x: 148, y: 312, w: 16, h: 158, kind: 'bank' },
  // Bank teller counter
  { x: 214, y: 170, w: 20, h: 146, kind: 'counter' },

  // Courtyard cover crates and saloon walls
  { x: 392, y: 120, w: 54, h: 54, kind: 'crate' },
  { x: 404, y: 356, w: 86, h: 24, kind: 'wood' },
  { x: 528, y: 214, w: 24, h: 112, kind: 'wood' },
  { x: 598, y: 84, w: 124, h: 18, kind: 'wood' },
  { x: 642, y: 372, w: 54, h: 54, kind: 'crate' },
  { x: 740, y: 176, w: 24, h: 86, kind: 'wood' },
  { x: 472, y: 46, w: 54, h: 36, kind: 'crate' },
  { x: 368, y: 452, w: 68, h: 34, kind: 'crate' },
];

const EXTRACT_ZONE = { x: 806, y: 364, w: 126, h: 142 };

const BAG_SPAWNS: ReadonlyArray<{ x: number; y: number }> = [
  { x: 72, y: 116 },
  { x: 72, y: 256 },
  { x: 72, y: 408 },
  { x: 250, y: 110 },
  { x: 256, y: 416 },
  { x: 660, y: 126 },
  { x: 586, y: 444 },
  { x: 484, y: 268 },
];

interface PatrolRoute {
  role: 'sheriff' | 'deputy';
  waypoints: ReadonlyArray<{ x: number; y: number }>;
}

const PATROL_ROUTES: ReadonlyArray<PatrolRoute> = [
  {
    role: 'sheriff',
    waypoints: [
      { x: 472, y: 136 },
      { x: 690, y: 136 },
      { x: 690, y: 318 },
      { x: 472, y: 318 },
    ],
  },
  {
    role: 'deputy',
    waypoints: [
      { x: 346, y: 108 },
      { x: 346, y: 422 },
    ],
  },
  {
    role: 'deputy',
    waypoints: [
      { x: 576, y: 382 },
      { x: 760, y: 458 },
      { x: 760, y: 310 },
    ],
  },
  {
    role: 'deputy',
    waypoints: [
      { x: 252, y: 136 },
      { x: 252, y: 374 },
      { x: 184, y: 374 },
      { x: 184, y: 136 },
    ],
  },
  {
    role: 'deputy',
    waypoints: [
      { x: 826, y: 92 },
      { x: 826, y: 298 },
      { x: 626, y: 298 },
    ],
  },
];

interface Enemy {
  id: number;
  role: 'sheriff' | 'deputy';
  x: number;
  y: number;
  angle: number;
  hp: number;
  maxHp: number;
  state: EnemyState;
  alertTimer: number;
  fireCooldown: number;
  routeIndex: number;
  waypointIndex: number;
  lastSeenX: number;
  lastSeenY: number;
  hitFlash: number;
  alive: boolean;
  respawnTimer: number;
}

interface LootBag {
  id: number;
  x: number;
  y: number;
  collected: boolean;
  value: number;
  bobPhase: number;
}

interface Projectile {
  x: number;
  y: number;
  vx: number;
  vy: number;
  damage: number;
  fromPlayer: boolean;
  life: number;
  maxLife: number;
  color: string;
}

interface Decal {
  x: number;
  y: number;
  r: number;
  color: string;
  alpha: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

interface HudSnapshot {
  phase: GamePhase;
  score: number;
  hp: number;
  ammo: number;
  clipSize: number;
  reloading: boolean;
  carrying: number;
  bagsExtracted: number;
  deputiesNeutralized: number;
  timeLeftSec: number;
  endReason: string;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function normalizeAngle(a: number): number {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

function resolveCircleWalls(x: number, y: number, r: number): { x: number; y: number } {
  let cx = x;
  let cy = y;
  for (let pass = 0; pass < 2; pass++) {
    for (const w of WALLS) {
      const nearestX = clamp(cx, w.x, w.x + w.w);
      const nearestY = clamp(cy, w.y, w.y + w.h);
      const dx = cx - nearestX;
      const dy = cy - nearestY;
      const distSq = dx * dx + dy * dy;
      if (distSq < r * r) {
        if (distSq > 0.0001) {
          const dist = Math.sqrt(distSq);
          const overlap = r - dist;
          cx += (dx / dist) * overlap;
          cy += (dy / dist) * overlap;
        } else {
          const left = Math.abs(cx - w.x);
          const right = Math.abs(w.x + w.w - cx);
          const top = Math.abs(cy - w.y);
          const bottom = Math.abs(w.y + w.h - cy);
          const m = Math.min(left, right, top, bottom);
          if (m === left) cx = w.x - r;
          else if (m === right) cx = w.x + w.w + r;
          else if (m === top) cy = w.y - r;
          else cy = w.y + w.h + r;
        }
      }
    }
  }
  return { x: clamp(cx, r + 16, CANVAS_W - r - 16), y: clamp(cy, r + 16, CANVAS_H - r - 16) };
}

function pointInWall(x: number, y: number): boolean {
  for (const w of WALLS) {
    if (x >= w.x && x <= w.x + w.w && y >= w.y && y <= w.y + w.h) {
      return true;
    }
  }
  return false;
}

function raycastDistance(ox: number, oy: number, angle: number, maxDist: number): number {
  const step = 8;
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  for (let d = step; d <= maxDist; d += step) {
    if (pointInWall(ox + dx * d, oy + dy * d)) {
      return d;
    }
  }
  return maxDist;
}

function hasLineOfSight(x1: number, y1: number, x2: number, y2: number): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return true;
  const steps = Math.ceil(dist / 10);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (pointInWall(x1 + dx * t, y1 + dy * t)) {
      return false;
    }
  }
  return true;
}

function buildBackgroundCanvas(): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = CANVAS_W;
  off.height = CANVAS_H;
  const c = off.getContext('2d');
  if (!c) return off;

  // Matte desert courtyard ground
  c.fillStyle = '#181614';
  c.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // Subtle courtyard cobblestone/sand grid
  c.strokeStyle = 'rgba(224, 159, 62, 0.045)';
  c.lineWidth = 1;
  for (let x = 0; x < CANVAS_W; x += 48) {
    c.beginPath();
    c.moveTo(x, 0);
    c.lineTo(x, CANVAS_H);
    c.stroke();
  }
  for (let y = 0; y < CANVAS_H; y += 48) {
    c.beginPath();
    c.moveTo(0, y);
    c.lineTo(CANVAS_W, y);
    c.stroke();
  }

  // Bank hardwood floor (left side)
  c.fillStyle = '#1f1b16';
  c.fillRect(16, 52, 294, CANVAS_H - 104);
  c.strokeStyle = '#29231c';
  for (let y = 64; y < CANVAS_H - 52; y += 14) {
    c.beginPath();
    c.moveTo(16, y);
    c.lineTo(310, y);
    c.stroke();
  }

  // Vault stone slab floor
  c.fillStyle = '#15171c';
  c.fillRect(16, 68, 134, CANVAS_H - 136);
  c.strokeStyle = '#242934';
  for (let x = 16; x < 150; x += 26) {
    c.beginPath();
    c.moveTo(x, 68);
    c.lineTo(x, CANVAS_H - 68);
    c.stroke();
  }

  // Room label stencils (baked into world floor)
  c.font = '600 12px "JetBrains Mono", monospace';
  c.fillStyle = 'rgba(154, 161, 173, 0.42)';
  c.fillText('BANK VAULT', 42, 92);
  c.fillText('TELLER HALL', 180, 92);
  c.fillText('MAIN STREET', 448, 224);

  // Hatch extraction wagon zone
  c.fillStyle = 'rgba(95, 168, 123, 0.10)';
  c.fillRect(EXTRACT_ZONE.x, EXTRACT_ZONE.y, EXTRACT_ZONE.w, EXTRACT_ZONE.h);
  c.save();
  c.beginPath();
  c.rect(EXTRACT_ZONE.x, EXTRACT_ZONE.y, EXTRACT_ZONE.w, EXTRACT_ZONE.h);
  c.clip();
  c.strokeStyle = 'rgba(95, 168, 123, 0.28)';
  c.lineWidth = 2;
  for (let offset = -140; offset < 280; offset += 16) {
    c.beginPath();
    c.moveTo(EXTRACT_ZONE.x + offset, EXTRACT_ZONE.y);
    c.lineTo(EXTRACT_ZONE.x + offset - 120, EXTRACT_ZONE.y + EXTRACT_ZONE.h);
    c.stroke();
  }
  c.restore();

  c.strokeStyle = '#5fa87b';
  c.lineWidth = 2;
  c.setLineDash([8, 5]);
  c.strokeRect(EXTRACT_ZONE.x + 1, EXTRACT_ZONE.y + 1, EXTRACT_ZONE.w - 2, EXTRACT_ZONE.h - 2);
  c.setLineDash([]);

  // Minimalist extraction wagon graphic
  c.fillStyle = '#262b34';
  c.fillRect(EXTRACT_ZONE.x + 68, EXTRACT_ZONE.y + 28, 44, 86);
  c.strokeStyle = '#e09f3e';
  c.lineWidth = 2;
  c.strokeRect(EXTRACT_ZONE.x + 68, EXTRACT_ZONE.y + 28, 44, 86);
  c.fillStyle = '#9aa1ad';
  c.fillRect(EXTRACT_ZONE.x + 76, EXTRACT_ZONE.y + 38, 28, 66);
  c.fillStyle = '#5fa87b';
  c.font = '700 11px "JetBrains Mono", monospace';
  c.fillText('EXTRACT', EXTRACT_ZONE.x + 10, EXTRACT_ZONE.y + 18);

  // Subtle dust grain dots
  for (let i = 0; i < 420; i++) {
    const px = ((i * 733) % (CANVAS_W - 32)) + 16;
    const py = ((i * 397) % (CANVAS_H - 32)) + 16;
    c.fillStyle = i % 2 === 0 ? 'rgba(242,243,245,0.035)' : 'rgba(0,0,0,0.16)';
    c.fillRect(px, py, 2, 2);
  }

  return off;
}

export function WesternRobRun({ onRunComplete, onScoreChange }: GameComponentProps<WesternRobRunMetadata>) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [loadout, setLoadout] = useState<LoadoutId>('revolver');
  const loadoutRef = useRef<LoadoutId>('revolver');
  const [hud, setHud] = useState<HudSnapshot>({
    phase: 'ready',
    score: 0,
    hp: 100,
    ammo: LOADOUTS.revolver.clipSize,
    clipSize: LOADOUTS.revolver.clipSize,
    reloading: false,
    carrying: 0,
    bagsExtracted: 0,
    deputiesNeutralized: 0,
    timeLeftSec: INITIAL_TIME,
    endReason: '',
  });

  const callbacksRef = useRef({ onRunComplete, onScoreChange });
  callbacksRef.current = { onRunComplete, onScoreChange };
  loadoutRef.current = loadout;

  const keysRef = useRef<Set<string>>(new Set());
  const touchDirRef = useRef({ up: false, down: false, left: false, right: false, fire: false });
  const mouseRef = useRef({ x: 320, y: 270, down: false, active: false });
  const startGameRef = useRef<(() => void) | null>(null);
  const finishEarlyRef = useRef<(() => void) | null>(null);

  const selectLoadout = useCallback((next: LoadoutId) => {
    setLoadout(next);
    loadoutRef.current = next;
    setHud((prev) =>
      prev.phase === 'ready'
        ? { ...prev, ammo: LOADOUTS[next].clipSize, clipSize: LOADOUTS[next].clipSize }
        : prev,
    );
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!bgCanvasRef.current) {
      bgCanvasRef.current = buildBackgroundCanvas();
    }

    let rafId = 0;
    let lastTime = performance.now();
    let hudAccum = 0;
    let phase: GamePhase = 'ready';
    let endSubmitted = false;
    let hitstopTimer = 0;
    let shakeTimer = 0;
    let shakeMag = 0;
    let muzzleFlashTimer = 0;
    let extractFlashTimer = 0;
    let simTime = 0;

    let player = {
      x: 842,
      y: 256,
      angle: Math.PI,
      hp: 100,
      ammo: LOADOUTS[loadoutRef.current].clipSize,
      reloading: false,
      reloadTimer: 0,
      fireCooldown: 0,
      carrying: 0,
      hitFlash: 0,
      stepPhase: 0,
    };

    let activeLoadout: LoadoutSpec = LOADOUTS[loadoutRef.current];
    let score = 0;
    let bagsExtracted = 0;
    let deputiesNeutralized = 0;
    let timeLeft = INITIAL_TIME;
    let endReason = '';
    let bagSeq = 1;
    let bags: LootBag[] = [];
    let enemies: Enemy[] = [];
    let projectiles: Projectile[] = [];
    let decals: Decal[] = [];
    let particles: Particle[] = [];
    let floaters: FloatingText[] = [];

    function spawnBagsWave() {
      const activePositions = new Set(bags.filter((b) => !b.collected).map((b) => `${b.x},${b.y}`));
      const targetCount = Math.min(6, BAG_SPAWNS.length);
      let current = bags.filter((b) => !b.collected).length;
      for (const sp of BAG_SPAWNS) {
        if (current >= targetCount) break;
        const key = `${sp.x},${sp.y}`;
        if (!activePositions.has(key)) {
          bags.push({
            id: bagSeq++,
            x: sp.x,
            y: sp.y,
            collected: false,
            value: sp.x < 160 ? 700 : 500,
            bobPhase: Math.random() * Math.PI * 2,
          });
          current++;
        }
      }
      bags = bags.filter((b) => !b.collected);
    }

    function initEnemies() {
      enemies = PATROL_ROUTES.map((route, idx) => {
        const start = route.waypoints[0] ?? { x: 480, y: 270 };
        const maxHp = route.role === 'sheriff' ? 110 : 68;
        return {
          id: idx + 1,
          role: route.role,
          x: start.x,
          y: start.y,
          angle: 0,
          hp: maxHp,
          maxHp,
          state: 'patrol',
          alertTimer: 0,
          fireCooldown: 0.4 + idx * 0.12,
          routeIndex: idx,
          waypointIndex: 1 % route.waypoints.length,
          lastSeenX: start.x,
          lastSeenY: start.y,
          hitFlash: 0,
          alive: true,
          respawnTimer: 0,
        };
      });
    }

    function syncHud(force = false) {
      if (!force && hudAccum < 0.08) return;
      hudAccum = 0;
      setHud({
        phase,
        score: Math.min(MAX_SCORE, Math.round(score)),
        hp: Math.max(0, Math.round(player.hp)),
        ammo: player.ammo,
        clipSize: activeLoadout.clipSize,
        reloading: player.reloading,
        carrying: player.carrying,
        bagsExtracted,
        deputiesNeutralized,
        timeLeftSec: Math.max(0, Math.round(timeLeft)),
        endReason,
      });
    }

    function addScore(delta: number) {
      score = clamp(score + delta, 0, MAX_SCORE);
      callbacksRef.current.onScoreChange?.(Math.round(score));
    }

    function spawnBurst(x: number, y: number, color: string, count: number, speed = 130) {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const s = (0.35 + Math.random() * 0.65) * speed;
        const maxLife = 0.22 + Math.random() * 0.26;
        particles.push({
          x,
          y,
          vx: Math.cos(a) * s,
          vy: Math.sin(a) * s,
          life: maxLife,
          maxLife,
          size: 2 + Math.random() * 2.5,
          color,
        });
      }
    }

    function addFloater(x: number, y: number, text: string, color: string) {
      floaters.push({ x, y, text, color, life: 0.9, maxLife: 0.9 });
    }

    function endRun(reason: string, earlyBonus = false) {
      if (phase === 'ended' || endSubmitted) return;
      phase = 'ended';
      endSubmitted = true;
      endReason = reason;
      if (earlyBonus) {
        addScore(bagsExtracted * 150 + Math.round(timeLeft) * 10);
      }
      const finalScore = Math.min(MAX_SCORE, Math.round(score));
      const metadata: WesternRobRunMetadata = {
        loadout: activeLoadout.id,
        bagsExtracted: Math.min(25, bagsExtracted),
        deputiesNeutralized: Math.min(40, deputiesNeutralized),
        timeLeftSec: clamp(Math.round(timeLeft), 0, MAX_TIME),
      };
      syncHud(true);
      callbacksRef.current.onRunComplete(finalScore, metadata);
    }

    function startNewRun() {
      activeLoadout = LOADOUTS[loadoutRef.current];
      phase = 'playing';
      endSubmitted = false;
      endReason = '';
      score = 0;
      bagsExtracted = 0;
      deputiesNeutralized = 0;
      timeLeft = INITIAL_TIME;
      hitstopTimer = 0;
      shakeTimer = 0;
      muzzleFlashTimer = 0;
      extractFlashTimer = 0;
      projectiles = [];
      decals = [];
      particles = [];
      floaters = [];
      bags = [];
      player = {
        x: 842,
        y: 256,
        angle: Math.PI,
        hp: 100,
        ammo: activeLoadout.clipSize,
        reloading: false,
        reloadTimer: 0,
        fireCooldown: 0,
        carrying: 0,
        hitFlash: 0,
        stepPhase: 0,
      };
      spawnBagsWave();
      initEnemies();
      callbacksRef.current.onScoreChange?.(0);
      syncHud(true);
    }

    startGameRef.current = startNewRun;
    finishEarlyRef.current = () => {
      if (phase === 'playing' && bagsExtracted >= 1) {
        endRun(`Extracted early with ${bagsExtracted} bag${bagsExtracted === 1 ? '' : 's'}.`, true);
      }
    };

    // Initialize visual scene for ready screen
    spawnBagsWave();
    initEnemies();

    function findAutoAimAngle(): number | null {
      let bestDist = Infinity;
      let bestAngle: number | null = null;
      for (const e of enemies) {
        if (!e.alive) continue;
        const d = Math.hypot(e.x - player.x, e.y - player.y);
        if (d < activeLoadout.range + 80 && d < bestDist && hasLineOfSight(player.x, player.y, e.x, e.y)) {
          bestDist = d;
          bestAngle = Math.atan2(e.y - player.y, e.x - player.x);
        }
      }
      return bestAngle;
    }

    function firePlayerWeapon(useAutoAim: boolean) {
      if (phase !== 'playing') return;
      if (player.fireCooldown > 0 || player.reloading) return;
      if (player.ammo <= 0) {
        player.reloading = true;
        player.reloadTimer = activeLoadout.reloadTime;
        return;
      }

      if (useAutoAim) {
        const auto = findAutoAimAngle();
        if (auto !== null) player.angle = auto;
      } else if (mouseRef.current.active) {
        player.angle = Math.atan2(mouseRef.current.y - player.y, mouseRef.current.x - player.x);
      }

      player.ammo -= 1;
      player.fireCooldown = activeLoadout.cooldown;
      muzzleFlashTimer = 0.06;
      shakeTimer = 0.07;
      shakeMag = activeLoadout.id === 'shotgun' ? 4.5 : 2.2;

      for (let i = 0; i < activeLoadout.pellets; i++) {
        const offset = (Math.random() - 0.5) * activeLoadout.spread;
        const a = player.angle + offset;
        const maxLife = activeLoadout.range / activeLoadout.speed;
        projectiles.push({
          x: player.x + Math.cos(player.angle) * 16,
          y: player.y + Math.sin(player.angle) * 16,
          vx: Math.cos(a) * activeLoadout.speed,
          vy: Math.sin(a) * activeLoadout.speed,
          damage: activeLoadout.damage,
          fromPlayer: true,
          life: maxLife,
          maxLife,
          color: '#e09f3e',
        });
      }

      // Eject subtle brass particle
      spawnBurst(
        player.x + Math.cos(player.angle + 1.2) * 8,
        player.y + Math.sin(player.angle + 1.2) * 8,
        '#c9a25c',
        2,
        70,
      );

      // Alert deputies within gunshot hearing radius
      for (const e of enemies) {
        if (!e.alive) continue;
        const d = Math.hypot(e.x - player.x, e.y - player.y);
        if (d <= activeLoadout.loudRadius) {
          e.lastSeenX = player.x;
          e.lastSeenY = player.y;
          e.alertTimer = 4.5;
          if (e.state === 'patrol') e.state = 'alert';
        }
      }

      if (player.ammo === 0) {
        player.reloading = true;
        player.reloadTimer = activeLoadout.reloadTime;
      }
    }

    function tryPickupBags(radius: number) {
      if (player.carrying >= MAX_CARRY) return;
      for (const b of bags) {
        if (b.collected) continue;
        if (Math.hypot(b.x - player.x, b.y - player.y) <= radius) {
          b.collected = true;
          player.carrying += 1;
          addFloater(b.x, b.y - 10, `BAG ${player.carrying}/${MAX_CARRY}`, '#e09f3e');
          spawnBurst(b.x, b.y, '#e09f3e', 8, 90);
          if (player.carrying >= MAX_CARRY) break;
        }
      }
    }

    function update(dt: number) {
      simTime += dt;
      if (phase !== 'playing') return;

      if (hitstopTimer > 0) {
        hitstopTimer = Math.max(0, hitstopTimer - dt);
        return;
      }

      shakeTimer = Math.max(0, shakeTimer - dt);
      muzzleFlashTimer = Math.max(0, muzzleFlashTimer - dt);
      extractFlashTimer = Math.max(0, extractFlashTimer - dt);
      player.hitFlash = Math.max(0, player.hitFlash - dt);

      timeLeft -= dt;
      if (timeLeft <= 0) {
        timeLeft = 0;
        endRun(bagsExtracted > 0 ? 'Deadline reached — haul banked.' : 'Out of time before extracting.');
        return;
      }

      // Reload & cooldown
      if (player.fireCooldown > 0) player.fireCooldown = Math.max(0, player.fireCooldown - dt);
      if (player.reloading) {
        player.reloadTimer -= dt;
        if (player.reloadTimer <= 0) {
          player.reloading = false;
          player.ammo = activeLoadout.clipSize;
        }
      }

      // Movement
      const keys = keysRef.current;
      const td = touchDirRef.current;
      let mx = 0;
      let my = 0;
      if (keys.has('KeyA') || keys.has('ArrowLeft') || td.left) mx -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight') || td.right) mx += 1;
      if (keys.has('KeyW') || keys.has('ArrowUp') || td.up) my -= 1;
      if (keys.has('KeyS') || keys.has('ArrowDown') || td.down) my += 1;
      if (mx !== 0 || my !== 0) {
        const len = Math.hypot(mx, my);
        mx /= len;
        my /= len;
        const carryPenalty = Math.min(48, player.carrying * 12);
        const speed = 216 - carryPenalty;
        const nextPos = resolveCircleWalls(player.x + mx * speed * dt, player.y + my * speed * dt, PLAYER_RADIUS);
        player.x = nextPos.x;
        player.y = nextPos.y;
        player.stepPhase += dt * 11;
        if (!mouseRef.current.active) {
          player.angle = Math.atan2(my, mx);
        }
      }

      if (mouseRef.current.active) {
        player.angle = Math.atan2(mouseRef.current.y - player.y, mouseRef.current.x - player.x);
      }

      if (mouseRef.current.down) {
        firePlayerWeapon(false);
      } else if (keys.has('Space') || td.fire) {
        firePlayerWeapon(true);
      }

      // Loot pickup (auto + E boost reach)
      tryPickupBags(keys.has('KeyE') ? 48 : 30);

      // Extraction banking
      const inExtract =
        player.x >= EXTRACT_ZONE.x &&
        player.x <= EXTRACT_ZONE.x + EXTRACT_ZONE.w &&
        player.y >= EXTRACT_ZONE.y &&
        player.y <= EXTRACT_ZONE.y + EXTRACT_ZONE.h;

      if (inExtract && player.carrying > 0) {
        const banked = player.carrying;
        player.carrying = 0;
        bagsExtracted += banked;
        const bagBonus = banked * 650 + (banked >= 3 ? 400 : 0);
        addScore(bagBonus);
        timeLeft = Math.min(MAX_TIME, timeLeft + banked * 4);
        extractFlashTimer = 0.35;
        addFloater(player.x, player.y - 20, `BANKED +${bagBonus}`, '#5fa87b');
        spawnBurst(player.x, player.y, '#5fa87b', 14, 140);
        spawnBagsWave();
      }

      // Enemies FSM
      for (const e of enemies) {
        if (!e.alive) {
          e.respawnTimer -= dt;
          if (e.respawnTimer <= 0) {
            const route = PATROL_ROUTES[e.routeIndex];
            const sp = route?.waypoints[0] ?? { x: 480, y: 270 };
            e.x = sp.x;
            e.y = sp.y;
            e.hp = e.maxHp;
            e.alive = true;
            e.state = 'patrol';
            e.alertTimer = 0;
          }
          continue;
        }

        e.hitFlash = Math.max(0, e.hitFlash - dt);
        e.fireCooldown = Math.max(0, e.fireCooldown - dt);

        const dx = player.x - e.x;
        const dy = player.y - e.y;
        const dist = Math.hypot(dx, dy);
        const angleToPlayer = Math.atan2(dy, dx);
        const coneRange = e.role === 'sheriff' ? 270 : 225;
        const coneHalfAngle = e.role === 'sheriff' ? 0.56 : 0.48;
        const angleDiff = Math.abs(normalizeAngle(angleToPlayer - e.angle));
        const canSee =
          dist <= coneRange &&
          angleDiff <= coneHalfAngle &&
          hasLineOfSight(e.x, e.y, player.x, player.y);

        if (canSee || (dist < 62 && hasLineOfSight(e.x, e.y, player.x, player.y))) {
          e.lastSeenX = player.x;
          e.lastSeenY = player.y;
          e.alertTimer = 4.2;
          e.state = dist <= (e.role === 'sheriff' ? 245 : 210) ? 'fire' : 'chase';
        } else if (e.alertTimer > 0) {
          e.alertTimer -= dt;
          e.state = e.alertTimer > 2.2 ? 'chase' : 'alert';
        } else {
          e.state = 'patrol';
        }

        if (e.state === 'patrol') {
          const route = PATROL_ROUTES[e.routeIndex];
          const wp = route?.waypoints[e.waypointIndex];
          if (wp) {
            const wx = wp.x - e.x;
            const wy = wp.y - e.y;
            const wd = Math.hypot(wx, wy);
            if (wd < 10) {
              e.waypointIndex = (e.waypointIndex + 1) % (route?.waypoints.length ?? 1);
            } else {
              const spd = e.role === 'sheriff' ? 78 : 66;
              const targetAngle = Math.atan2(wy, wx);
              e.angle += normalizeAngle(targetAngle - e.angle) * Math.min(1, dt * 6);
              const np = resolveCircleWalls(e.x + (wx / wd) * spd * dt, e.y + (wy / wd) * spd * dt, ENEMY_RADIUS);
              e.x = np.x;
              e.y = np.y;
            }
          }
        } else if (e.state === 'alert' || e.state === 'chase') {
          const tx = e.lastSeenX - e.x;
          const ty = e.lastSeenY - e.y;
          const tdLen = Math.hypot(tx, ty);
          if (tdLen > 8) {
            const targetAngle = Math.atan2(ty, tx);
            e.angle += normalizeAngle(targetAngle - e.angle) * Math.min(1, dt * 9);
            const spd = e.state === 'chase' ? (e.role === 'sheriff' ? 116 : 98) : 52;
            const np = resolveCircleWalls(
              e.x + (tx / tdLen) * spd * dt,
              e.y + (ty / tdLen) * spd * dt,
              ENEMY_RADIUS,
            );
            e.x = np.x;
            e.y = np.y;
          } else {
            e.angle += dt * 1.8;
          }
        } else if (e.state === 'fire') {
          e.angle += normalizeAngle(angleToPlayer - e.angle) * Math.min(1, dt * 12);
          if (dist > 140) {
            const np = resolveCircleWalls(
              e.x + Math.cos(angleToPlayer) * 42 * dt,
              e.y + Math.sin(angleToPlayer) * 42 * dt,
              ENEMY_RADIUS,
            );
            e.x = np.x;
            e.y = np.y;
          }
          if (e.fireCooldown <= 0 && hasLineOfSight(e.x, e.y, player.x, player.y)) {
            e.fireCooldown = e.role === 'sheriff' ? 0.68 : 0.92;
            const spread = (Math.random() - 0.5) * 0.14;
            const fa = angleToPlayer + spread;
            projectiles.push({
              x: e.x + Math.cos(fa) * 16,
              y: e.y + Math.sin(fa) * 16,
              vx: Math.cos(fa) * 410,
              vy: Math.sin(fa) * 410,
              damage: e.role === 'sheriff' ? 16 : 11,
              fromPlayer: false,
              life: 0.95,
              maxLife: 0.95,
              color: '#d64545',
            });
            spawnBurst(e.x + Math.cos(fa) * 14, e.y + Math.sin(fa) * 14, '#e09f3e', 3, 95);
          }
        }
      }

      // Projectiles
      for (let i = projectiles.length - 1; i >= 0; i--) {
        const p = projectiles[i];
        if (!p) continue;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;

        if (p.life <= 0 || pointInWall(p.x, p.y)) {
          spawnBurst(p.x, p.y, '#9aa1ad', 4, 90);
          if (decals.length < 64) {
            decals.push({ x: p.x, y: p.y, r: 2.5, color: '#2b241d', alpha: 0.7 });
          }
          projectiles.splice(i, 1);
          continue;
        }

        if (p.fromPlayer) {
          let hit = false;
          for (const e of enemies) {
            if (!e.alive) continue;
            if (Math.hypot(p.x - e.x, p.y - e.y) <= ENEMY_RADIUS + 3) {
              e.hp -= p.damage;
              e.hitFlash = 0.12;
              e.alertTimer = 5;
              e.lastSeenX = player.x;
              e.lastSeenY = player.y;
              e.state = 'chase';
              spawnBurst(p.x, p.y, '#d64545', 6, 120);
              hit = true;
              if (e.hp <= 0) {
                e.alive = false;
                e.respawnTimer = 11;
                deputiesNeutralized += 1;
                hitstopTimer = 0.04;
                const killPts = e.role === 'sheriff' ? 550 : 300;
                addScore(killPts);
                addFloater(e.x, e.y - 14, `+${killPts}`, '#f2f3f5');
                if (decals.length < 64) {
                  decals.push({ x: e.x, y: e.y, r: 10, color: '#4d1b1b', alpha: 0.55 });
                }
              }
              break;
            }
          }
          if (hit) {
            projectiles.splice(i, 1);
          }
        } else {
          if (Math.hypot(p.x - player.x, p.y - player.y) <= PLAYER_RADIUS + 2) {
            player.hp -= p.damage;
            player.hitFlash = 0.18;
            hitstopTimer = 0.03;
            shakeTimer = 0.14;
            shakeMag = 6;
            spawnBurst(player.x, player.y, '#d64545', 8, 140);
            projectiles.splice(i, 1);
            if (player.hp <= 0) {
              player.hp = 0;
              endRun('Downed in the shootout.');
              return;
            }
          }
        }
      }

      // Particles
      for (let i = particles.length - 1; i >= 0; i--) {
        const pt = particles[i];
        if (!pt) continue;
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vx *= 0.92;
        pt.vy *= 0.92;
        pt.life -= dt;
        if (pt.life <= 0) particles.splice(i, 1);
      }

      // Floating text
      for (let i = floaters.length - 1; i >= 0; i--) {
        const f = floaters[i];
        if (!f) continue;
        f.y -= 28 * dt;
        f.life -= dt;
        if (f.life <= 0) floaters.splice(i, 1);
      }

      hudAccum += dt;
      syncHud(false);
    }

    function render() {
      const c = ctx!;
      c.save();
      if (shakeTimer > 0) {
        const ox = (Math.random() - 0.5) * shakeMag * 2;
        const oy = (Math.random() - 0.5) * shakeMag * 2;
        c.translate(ox, oy);
      }

      if (bgCanvasRef.current) {
        c.drawImage(bgCanvasRef.current, 0, 0);
      }

      // Extraction banking flash
      if (extractFlashTimer > 0) {
        c.fillStyle = `rgba(95, 168, 123, ${(extractFlashTimer / 0.35) * 0.25})`;
        c.fillRect(EXTRACT_ZONE.x, EXTRACT_ZONE.y, EXTRACT_ZONE.w, EXTRACT_ZONE.h);
      }

      // Floor decals
      for (const d of decals) {
        c.globalAlpha = d.alpha;
        c.fillStyle = d.color;
        c.beginPath();
        c.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        c.fill();
      }
      c.globalAlpha = 1;

      // Enemy sight cones clipped against walls
      for (const e of enemies) {
        if (!e.alive) continue;
        const coneRange = e.role === 'sheriff' ? 270 : 225;
        const half = e.role === 'sheriff' ? 0.56 : 0.48;
        const rays = 14;
        c.beginPath();
        c.moveTo(e.x, e.y);
        for (let r = 0; r <= rays; r++) {
          const a = e.angle - half + (half * 2 * r) / rays;
          const dist = raycastDistance(e.x, e.y, a, coneRange);
          c.lineTo(e.x + Math.cos(a) * dist, e.y + Math.sin(a) * dist);
        }
        c.closePath();
        if (e.state === 'fire' || e.state === 'chase') {
          c.fillStyle = 'rgba(214, 69, 69, 0.20)';
        } else if (e.state === 'alert') {
          c.fillStyle = 'rgba(224, 159, 62, 0.18)';
        } else {
          c.fillStyle = 'rgba(224, 159, 62, 0.08)';
        }
        c.fill();
      }

      // Loot bags
      for (const b of bags) {
        if (b.collected) continue;
        const bob = Math.sin(simTime * 3.5 + b.bobPhase) * 2.2;
        c.fillStyle = 'rgba(0,0,0,0.35)';
        c.beginPath();
        c.ellipse(b.x, b.y + 8, 10, 5, 0, 0, Math.PI * 2);
        c.fill();

        c.fillStyle = '#e09f3e';
        c.strokeStyle = '#121418';
        c.lineWidth = 2;
        c.beginPath();
        c.arc(b.x, b.y + bob, 10, 0, Math.PI * 2);
        c.fill();
        c.stroke();

        c.fillStyle = '#121418';
        c.font = '700 11px "JetBrains Mono", monospace';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText('$', b.x, b.y + bob + 0.5);
        c.textAlign = 'left';
        c.textBaseline = 'alphabetic';
      }

      // Walls with matte bevel tops
      for (const w of WALLS) {
        c.fillStyle = '#090a0c';
        c.fillRect(w.x + 3, w.y + 4, w.w, w.h);

        if (w.kind === 'bank') {
          c.fillStyle = '#262b34';
          c.strokeStyle = '#3b4250';
        } else if (w.kind === 'crate') {
          c.fillStyle = '#3a2b1c';
          c.strokeStyle = '#5c442c';
        } else if (w.kind === 'counter') {
          c.fillStyle = '#473422';
          c.strokeStyle = '#6c5036';
        } else {
          c.fillStyle = '#2f2720';
          c.strokeStyle = '#46392e';
        }
        c.lineWidth = 1.5;
        c.fillRect(w.x, w.y, w.w, w.h);
        c.strokeRect(w.x + 0.5, w.y + 0.5, w.w - 1, w.h - 1);

        if (w.kind === 'crate') {
          c.strokeStyle = '#2a1e13';
          c.beginPath();
          c.moveTo(w.x + 4, w.y + 4);
          c.lineTo(w.x + w.w - 4, w.y + w.h - 4);
          c.moveTo(w.x + w.w - 4, w.y + 4);
          c.lineTo(w.x + 4, w.y + w.h - 4);
          c.stroke();
        }
      }

      // Enemies
      for (const e of enemies) {
        if (!e.alive) continue;
        c.save();
        c.translate(e.x, e.y);

        // Contact shadow
        c.fillStyle = 'rgba(0,0,0,0.4)';
        c.beginPath();
        c.ellipse(0, 6, 13, 8, 0, 0, Math.PI * 2);
        c.fill();

        c.rotate(e.angle);
        // Rifle barrel
        c.fillStyle = '#9aa1ad';
        c.fillRect(6, -2.5, 16, 5);
        // Shoulders
        c.fillStyle = e.hitFlash > 0 ? '#f2f3f5' : e.role === 'sheriff' ? '#6c4928' : '#334052';
        c.beginPath();
        c.arc(0, 0, ENEMY_RADIUS, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = '#0b0c0e';
        c.lineWidth = 2;
        c.stroke();

        // Hat
        c.fillStyle = e.role === 'sheriff' ? '#e09f3e' : '#738294';
        c.beginPath();
        c.arc(-1, 0, 8, 0, Math.PI * 2);
        c.fill();
        c.restore();

        // Alert pip / HP bar
        if (e.hp < e.maxHp) {
          c.fillStyle = '#0b0c0e';
          c.fillRect(e.x - 14, e.y - 23, 28, 4);
          c.fillStyle = '#d64545';
          c.fillRect(e.x - 14, e.y - 23, 28 * clamp(e.hp / e.maxHp, 0, 1), 4);
        }
        if (e.state === 'chase' || e.state === 'fire') {
          c.fillStyle = '#d64545';
          c.font = '700 13px "JetBrains Mono", monospace';
          c.textAlign = 'center';
          c.fillText('!', e.x, e.y - 26);
          c.textAlign = 'left';
        }
      }

      // Player
      c.save();
      c.translate(player.x, player.y);
      c.fillStyle = 'rgba(0,0,0,0.45)';
      c.beginPath();
      c.ellipse(0, 6, 13, 8, 0, 0, Math.PI * 2);
      c.fill();

      c.rotate(player.angle);
      // Gun barrel
      const gunLen = activeLoadout.id === 'repeater' ? 23 : activeLoadout.id === 'shotgun' ? 19 : 15;
      c.fillStyle = '#c8cdd6';
      c.fillRect(6, -2.5, gunLen, 5);

      if (muzzleFlashTimer > 0) {
        c.fillStyle = '#e09f3e';
        c.beginPath();
        c.arc(6 + gunLen + 4, 0, 6, 0, Math.PI * 2);
        c.fill();
      }

      // Coat body
      c.fillStyle = player.hitFlash > 0 ? '#d64545' : '#5c8ec4';
      c.beginPath();
      c.arc(0, 0, PLAYER_RADIUS, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = '#0b0c0e';
      c.lineWidth = 2;
      c.stroke();

      // Hat brim
      c.fillStyle = '#f2f3f5';
      c.beginPath();
      c.arc(-1, 0, 7.5, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#1a1d24';
      c.beginPath();
      c.arc(-1, 0, 4.2, 0, Math.PI * 2);
      c.fill();
      c.restore();

      // Carried bag indicator dots above player
      for (let i = 0; i < player.carrying; i++) {
        c.fillStyle = '#e09f3e';
        c.strokeStyle = '#0b0c0e';
        c.lineWidth = 1;
        c.beginPath();
        c.arc(player.x - (player.carrying - 1) * 5 + i * 10, player.y - 22, 4, 0, Math.PI * 2);
        c.fill();
        c.stroke();
      }

      // Projectiles
      for (const p of projectiles) {
        const len = 10;
        const a = Math.atan2(p.vy, p.vx);
        c.strokeStyle = p.color;
        c.lineWidth = p.fromPlayer ? 2.5 : 2;
        c.beginPath();
        c.moveTo(p.x - Math.cos(a) * len, p.y - Math.sin(a) * len);
        c.lineTo(p.x, p.y);
        c.stroke();
      }

      // Particles
      for (const pt of particles) {
        c.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
        c.fillStyle = pt.color;
        c.fillRect(pt.x - pt.size * 0.5, pt.y - pt.size * 0.5, pt.size, pt.size);
      }
      c.globalAlpha = 1;

      // Floating text
      c.font = '700 13px "JetBrains Mono", monospace';
      c.textAlign = 'center';
      for (const f of floaters) {
        c.globalAlpha = clamp(f.life / f.maxLife, 0, 1);
        c.fillStyle = f.color;
        c.fillText(f.text, f.x, f.y);
      }
      c.globalAlpha = 1;
      c.textAlign = 'left';

      // Canvas-drawn subtle top HUD bar (player HP + timer)
      c.fillStyle = 'rgba(11, 12, 14, 0.78)';
      c.fillRect(22, 22, 214, 24);
      c.strokeStyle = '#262b34';
      c.lineWidth = 1;
      c.strokeRect(22, 22, 214, 24);
      c.fillStyle = player.hp > 35 ? '#5fa87b' : '#d64545';
      c.fillRect(26, 26, Math.round(138 * clamp(player.hp / 100, 0, 1)), 16);
      c.fillStyle = '#f2f3f5';
      c.font = '600 11px "JetBrains Mono", monospace';
      c.fillText(`HP ${Math.max(0, Math.round(player.hp))}`, 172, 38);

      c.fillStyle = 'rgba(11, 12, 14, 0.78)';
      c.fillRect(CANVAS_W - 148, 22, 126, 24);
      c.strokeStyle = '#262b34';
      c.strokeRect(CANVAS_W - 148, 22, 126, 24);
      c.fillStyle = timeLeft <= 15 ? '#d64545' : '#e09f3e';
      c.fillText(`TIME ${Math.ceil(timeLeft)}s`, CANVAS_W - 134, 38);

      // Aim reticle
      if (phase === 'playing' && mouseRef.current.active) {
        c.strokeStyle = '#f2f3f5';
        c.lineWidth = 1.5;
        c.beginPath();
        c.arc(mouseRef.current.x, mouseRef.current.y, 7, 0, Math.PI * 2);
        c.stroke();
        c.beginPath();
        c.moveTo(mouseRef.current.x - 11, mouseRef.current.y);
        c.lineTo(mouseRef.current.x - 4, mouseRef.current.y);
        c.moveTo(mouseRef.current.x + 4, mouseRef.current.y);
        c.lineTo(mouseRef.current.x + 11, mouseRef.current.y);
        c.moveTo(mouseRef.current.x, mouseRef.current.y - 11);
        c.lineTo(mouseRef.current.x, mouseRef.current.y - 4);
        c.moveTo(mouseRef.current.x, mouseRef.current.y + 4);
        c.lineTo(mouseRef.current.x, mouseRef.current.y + 11);
        c.stroke();
      }

      c.restore();
    }

    function loop(now: number) {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      update(dt);
      render();
      rafId = requestAnimationFrame(loop);
    }

    const toCanvasCoords = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: ((e.clientX - rect.left) / rect.width) * CANVAS_W,
        y: ((e.clientY - rect.top) / rect.height) * CANVAS_H,
      };
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      keysRef.current.add(e.code);
      if (e.code === 'KeyR') {
        startNewRun();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };
    const onPointerMove = (e: PointerEvent) => {
      const pt = toCanvasCoords(e);
      mouseRef.current.x = pt.x;
      mouseRef.current.y = pt.y;
      mouseRef.current.active = true;
    };
    const onPointerDown = (e: PointerEvent) => {
      const pt = toCanvasCoords(e);
      mouseRef.current.x = pt.x;
      mouseRef.current.y = pt.y;
      mouseRef.current.active = true;
      mouseRef.current.down = true;
      if (phase === 'playing') firePlayerWeapon(false);
    };
    const onPointerUp = () => {
      mouseRef.current.down = false;
    };
    const onPointerLeave = () => {
      mouseRef.current.down = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointerleave', onPointerLeave);

    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointerleave', onPointerLeave);
    };
  }, []);

  const setTouchKey = (key: keyof typeof touchDirRef.current, active: boolean) => {
    touchDirRef.current[key] = active;
  };

  return (
    <div className="game-root">
      <div className="game-toolbar">
        <div className="game-hud-row">
          <span className="game-badge">SCORE {hud.score}</span>
          <span className="game-badge">
            AMMO {hud.reloading ? 'RELOAD' : `${hud.ammo}/${hud.clipSize}`}
          </span>
          <span className="game-badge">
            CARRY {hud.carrying}/{MAX_CARRY}
          </span>
          <span className="game-badge">BANKED {hud.bagsExtracted}</span>
          <span className="game-badge">TIME {hud.timeLeftSec}s</span>
        </div>

        <div className="game-hud-row">
          {(['revolver', 'shotgun', 'repeater'] as const).map((id) => (
            <button
              key={id}
              type="button"
              className={`game-chip ${loadout === id ? 'game-chip-active' : ''}`}
              onClick={() => selectLoadout(id)}
              disabled={hud.phase === 'playing'}
            >
              {LOADOUTS[id].label}
            </button>
          ))}
          {hud.phase === 'playing' && hud.bagsExtracted >= 1 && (
            <button
              type="button"
              className="arcade-btn arcade-btn-sage"
              onClick={() => finishEarlyRef.current?.()}
            >
              Extract Early
            </button>
          )}
          <button
            type="button"
            className="arcade-btn arcade-btn-ghost"
            onClick={() => startGameRef.current?.()}
          >
            Restart (R)
          </button>
        </div>
      </div>

      <div className="game-canvas-wrap">
        <canvas ref={canvasRef} width={CANVAS_W} height={CANVAS_H} className="game-canvas" />

        {hud.phase === 'ready' && (
          <div className="game-overlay">
            <h3>Western Rob Run</h3>
            <p>
              Raid the vault on the left, evade or drop the Sheriff patrol cones, and haul loot bags
              to the green extraction wagon. Choose your loadout above before starting.
            </p>
            <button
              type="button"
              className="arcade-btn arcade-btn-primary"
              onClick={() => startGameRef.current?.()}
            >
              Start Heist ({LOADOUTS[loadout].label})
            </button>
          </div>
        )}

        {hud.phase === 'ended' && (
          <div className="game-overlay">
            <h3>Heist Complete</h3>
            <p>{hud.endReason}</p>
            <div className="game-hud-row">
              <span className="game-badge">SCORE {hud.score}</span>
              <span className="game-badge">BAGS {hud.bagsExtracted}</span>
              <span className="game-badge">KO {hud.deputiesNeutralized}</span>
              <span className="game-badge">TIME {hud.timeLeftSec}s</span>
            </div>
            <button
              type="button"
              className="arcade-btn arcade-btn-primary"
              onClick={() => startGameRef.current?.()}
            >
              Play Again (R)
            </button>
          </div>
        )}
      </div>

      <div className="touch-controls">
        <div className="touch-dpad">
          <button
            type="button"
            className="touch-btn"
            aria-label="Move Left"
            onPointerDown={() => setTouchKey('left', true)}
            onPointerUp={() => setTouchKey('left', false)}
            onPointerCancel={() => setTouchKey('left', false)}
            onPointerLeave={() => setTouchKey('left', false)}
          >
            LEFT
          </button>
          <button
            type="button"
            className="touch-btn"
            aria-label="Move Up"
            onPointerDown={() => setTouchKey('up', true)}
            onPointerUp={() => setTouchKey('up', false)}
            onPointerCancel={() => setTouchKey('up', false)}
            onPointerLeave={() => setTouchKey('up', false)}
          >
            UP
          </button>
          <button
            type="button"
            className="touch-btn"
            aria-label="Move Down"
            onPointerDown={() => setTouchKey('down', true)}
            onPointerUp={() => setTouchKey('down', false)}
            onPointerCancel={() => setTouchKey('down', false)}
            onPointerLeave={() => setTouchKey('down', false)}
          >
            DOWN
          </button>
          <button
            type="button"
            className="touch-btn"
            aria-label="Move Right"
            onPointerDown={() => setTouchKey('right', true)}
            onPointerUp={() => setTouchKey('right', false)}
            onPointerCancel={() => setTouchKey('right', false)}
            onPointerLeave={() => setTouchKey('right', false)}
          >
            RIGHT
          </button>
        </div>

        <button
          type="button"
          className="touch-btn"
          aria-label="Fire Weapon"
          onPointerDown={() => setTouchKey('fire', true)}
          onPointerUp={() => setTouchKey('fire', false)}
          onPointerCancel={() => setTouchKey('fire', false)}
          onPointerLeave={() => setTouchKey('fire', false)}
        >
          FIRE (AUTO-AIM)
        </button>
      </div>
    </div>
  );
}
