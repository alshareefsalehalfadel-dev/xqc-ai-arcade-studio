import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GhostPoint, RidgeRushMetadata, TrackId } from '../../shared/types.ts';
import type { GameComponentProps } from './registry.ts';

type RacePhase = 'ready' | 'racing' | 'finished';

interface Vec2 {
  x: number;
  y: number;
}

interface TrackSample {
  x: number;
  y: number;
  tx: number;
  ty: number;
  nx: number;
  ny: number;
  curvature: number;
  dist: number;
}

interface TrackDef {
  id: TrackId;
  label: string;
  controlPoints: Vec2[];
  samples: TrackSample[];
  totalLength: number;
  checkpointIndices: number[];
  roadHalfWidth: number;
  targetTopSpeed: number;
}

interface SkidMark {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  alpha: number;
}

interface BoostFlare {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  ttl: number;
  maxTtl: number;
}

interface RaceState {
  phase: RacePhase;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  drifting: boolean;
  driftCharge: number;
  driftTier: 0 | 1 | 2 | 3;
  boostTimer: number;
  boostBonus: number;
  boostColor: string;
  maxDriftBoosts: number;
  lap: number;
  nextCheckpoint: number;
  lapElapsedMs: number;
  totalElapsedMs: number;
  lapTimesMs: number[];
  bestLapMs: number;
  bestLapPath: GhostPoint[];
  currentLapPath: GhostPoint[];
  sampleAccumMs: number;
  splitDeltaMs: number | null;
  lastProgressIdx: number;
  skids: SkidMark[];
  flares: BoostFlare[];
  reported: boolean;
  hudSyncTimer: number;
  prevLeftWheel: Vec2;
  prevRightWheel: Vec2;
  hadPrevSkid: boolean;
}

interface RaceHud {
  phase: RacePhase;
  trackId: TrackId;
  lap: number;
  totalLaps: number;
  speedKmh: number;
  lapMs: number;
  totalMs: number;
  bestLapMs: number | null;
  splitDeltaMs: number | null;
  driftTier: 0 | 1 | 2 | 3;
  driftPct: number;
  boostActive: boolean;
  boostsUsed: number;
  checkpoint: number;
}

const CANVAS_W = 960;
const CANVAS_H = 540;
const TOTAL_LAPS = 3;
const SAMPLE_INTERVAL_MS = 250;
const MAX_GHOST_SAMPLES = 160;
const MIN_VALID_LAP_MS = 12000;
const MAX_VALID_LAP_MS = 600000;

const PALETTE = {
  bg: '#0b0c0e',
  surface: '#121418',
  asphalt: '#1e222a',
  asphaltLine: '#323845',
  runoff: '#17191f',
  ink: '#f2f3f5',
  muted: '#9aa1ad',
  amber: '#e09f3e',
  vermilion: '#d64545',
  sage: '#5fa87b',
  slate: '#5c8ec4',
};

function catmullRom(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, t: number): Vec2 {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x:
      0.5 *
      (2 * p1.x +
        (-p0.x + p2.x) * t +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y:
      0.5 *
      (2 * p1.y +
        (-p0.y + p2.y) * t +
        (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
        (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
  };
}

function buildTrack(
  id: TrackId,
  label: string,
  controlPoints: Vec2[],
  roadHalfWidth: number,
): TrackDef {
  const raw: Vec2[] = [];
  const n = controlPoints.length;
  const subDiv = 14;

  for (let i = 0; i < n; i++) {
    const p0 = controlPoints[(i - 1 + n) % n]!;
    const p1 = controlPoints[i]!;
    const p2 = controlPoints[(i + 1) % n]!;
    const p3 = controlPoints[(i + 2) % n]!;
    for (let s = 0; s < subDiv; s++) {
      raw.push(catmullRom(p0, p1, p2, p3, s / subDiv));
    }
  }

  const samples: TrackSample[] = [];
  let totalLength = 0;
  for (let i = 0; i < raw.length; i++) {
    const prev = raw[(i - 1 + raw.length) % raw.length]!;
    const curr = raw[i]!;
    const next = raw[(i + 1) % raw.length]!;
    if (i > 0) {
      totalLength += Math.hypot(curr.x - prev.x, curr.y - prev.y);
    }
    const vx = next.x - prev.x;
    const vy = next.y - prev.y;
    const vLen = Math.max(0.001, Math.hypot(vx, vy));
    const tx = vx / vLen;
    const ty = vy / vLen;

    const a1 = Math.atan2(curr.y - prev.y, curr.x - prev.x);
    const a2 = Math.atan2(next.y - curr.y, next.x - curr.x);
    let diff = a2 - a1;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;

    samples.push({
      x: curr.x,
      y: curr.y,
      tx,
      ty,
      nx: -ty,
      ny: tx,
      curvature: Math.abs(diff),
      dist: totalLength,
    });
  }

  const last = raw[raw.length - 1]!;
  const first = raw[0]!;
  totalLength += Math.hypot(first.x - last.x, first.y - last.y);

  const count = samples.length;
  const checkpointIndices = [
    Math.floor(count * 0.2),
    Math.floor(count * 0.4),
    Math.floor(count * 0.6),
    Math.floor(count * 0.8),
  ];

  // Tune top speed so a skilled 1-lap run sits comfortably around 14.5-18s (above 12000ms server floor).
  const targetTopSpeed = Math.max(122, Math.min(168, totalLength / 15.2));

  return {
    id,
    label,
    controlPoints,
    samples,
    totalLength,
    checkpointIndices,
    roadHalfWidth,
    targetTopSpeed,
  };
}

const TRACKS: Record<TrackId, TrackDef> = {
  'ridge-hairpin': buildTrack(
    'ridge-hairpin',
    'Ridge Hairpin',
    [
      { x: 255, y: 108 },
      { x: 495, y: 104 },
      { x: 730, y: 118 },
      { x: 850, y: 206 },
      { x: 822, y: 342 },
      { x: 696, y: 318 },
      { x: 632, y: 428 },
      { x: 446, y: 452 },
      { x: 222, y: 432 },
      { x: 118, y: 334 },
      { x: 134, y: 186 },
    ],
    40,
  ),
  'canyon-switchback': buildTrack(
    'canyon-switchback',
    'Canyon Switchback',
    [
      { x: 240, y: 112 },
      { x: 425, y: 114 },
      { x: 522, y: 224 },
      { x: 682, y: 118 },
      { x: 838, y: 174 },
      { x: 834, y: 326 },
      { x: 716, y: 434 },
      { x: 522, y: 442 },
      { x: 400, y: 326 },
      { x: 236, y: 434 },
      { x: 116, y: 336 },
      { x: 126, y: 194 },
    ],
    38,
  ),
};

function wrapAngle(a: number): number {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return Math.max(-6.3, Math.min(6.3, out));
}

function clampGhostCoord(v: number): number {
  return Math.max(-2000, Math.min(4000, Math.round(v * 10) / 10));
}

function findNearestSampleIndex(track: TrackDef, x: number, y: number): { idx: number; dist: number } {
  let bestIdx = 0;
  let bestDistSq = Number.POSITIVE_INFINITY;
  for (let i = 0; i < track.samples.length; i++) {
    const s = track.samples[i]!;
    const dx = s.x - x;
    const dy = s.y - y;
    const dSq = dx * dx + dy * dy;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIdx = i;
    }
  }
  return { idx: bestIdx, dist: Math.sqrt(bestDistSq) };
}

function sampleGhostAt(path: GhostPoint[], tMs: number): { x: number; y: number; angle: number } | null {
  if (path.length === 0) return null;
  if (tMs <= path[0]![0]) {
    const p = path[0]!;
    return { x: p[1], y: p[2], angle: p[3] };
  }
  const last = path[path.length - 1]!;
  if (tMs >= last[0]) {
    return { x: last[1], y: last[2], angle: last[3] };
  }
  for (let i = 1; i < path.length; i++) {
    const p1 = path[i]!;
    if (tMs <= p1[0]) {
      const p0 = path[i - 1]!;
      const span = Math.max(1, p1[0] - p0[0]);
      const frac = (tMs - p0[0]) / span;
      let dAngle = p1[3] - p0[3];
      while (dAngle > Math.PI) dAngle -= Math.PI * 2;
      while (dAngle < -Math.PI) dAngle += Math.PI * 2;
      return {
        x: p0[1] + (p1[1] - p0[1]) * frac,
        y: p0[2] + (p1[2] - p0[2]) * frac,
        angle: p0[3] + dAngle * frac,
      };
    }
  }
  return { x: last[1], y: last[2], angle: last[3] };
}

function formatMs(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  const mins = Math.floor(clamped / 60000);
  const secs = Math.floor((clamped % 60000) / 1000);
  const hundredths = Math.floor((clamped % 1000) / 10);
  return `${mins}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

function createInitialState(track: TrackDef): RaceState {
  const start = track.samples[0]!;
  const angle = Math.atan2(start.ty, start.tx);
  return {
    phase: 'ready',
    x: start.x,
    y: start.y,
    vx: 0,
    vy: 0,
    angle,
    drifting: false,
    driftCharge: 0,
    driftTier: 0,
    boostTimer: 0,
    boostBonus: 0,
    boostColor: PALETTE.slate,
    maxDriftBoosts: 0,
    lap: 1,
    nextCheckpoint: 0,
    lapElapsedMs: 0,
    totalElapsedMs: 0,
    lapTimesMs: [],
    bestLapMs: Number.POSITIVE_INFINITY,
    bestLapPath: [],
    currentLapPath: [[0, clampGhostCoord(start.x), clampGhostCoord(start.y), wrapAngle(angle)]],
    sampleAccumMs: 0,
    splitDeltaMs: null,
    lastProgressIdx: 0,
    skids: [],
    flares: [],
    reported: false,
    hudSyncTimer: 0,
    prevLeftWheel: { x: start.x, y: start.y },
    prevRightWheel: { x: start.x, y: start.y },
    hadPrevSkid: false,
  };
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export function RidgeRush({
  onRunComplete,
  onScoreChange,
  bestGhost,
  onGhostComplete,
}: GameComponentProps<RidgeRushMetadata>) {
  const [trackId, setTrackId] = useState<TrackId>('ridge-hairpin');
  const track = useMemo(() => TRACKS[trackId], [trackId]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<RaceState>(createInitialState(TRACKS['ridge-hairpin']));
  const trackRef = useRef<TrackDef>(TRACKS['ridge-hairpin']);
  const keysRef = useRef({ up: false, down: false, left: false, right: false, drift: false });
  const touchRef = useRef({ up: false, down: false, left: false, right: false, drift: false });

  const onRunCompleteRef = useRef(onRunComplete);
  const onScoreChangeRef = useRef(onScoreChange);
  const onGhostCompleteRef = useRef(onGhostComplete);
  const bestGhostRef = useRef(bestGhost);

  useEffect(() => {
    onRunCompleteRef.current = onRunComplete;
  }, [onRunComplete]);
  useEffect(() => {
    onScoreChangeRef.current = onScoreChange;
  }, [onScoreChange]);
  useEffect(() => {
    onGhostCompleteRef.current = onGhostComplete;
  }, [onGhostComplete]);
  useEffect(() => {
    bestGhostRef.current = bestGhost;
  }, [bestGhost]);

  const makeHud = useCallback((s: RaceState, tId: TrackId): RaceHud => {
    const speed = Math.hypot(s.vx, s.vy);
    return {
      phase: s.phase,
      trackId: tId,
      lap: Math.min(TOTAL_LAPS, s.lap),
      totalLaps: TOTAL_LAPS,
      speedKmh: Math.round(speed * 1.15),
      lapMs: Math.round(s.lapElapsedMs),
      totalMs: Math.round(s.totalElapsedMs),
      bestLapMs: Number.isFinite(s.bestLapMs) ? Math.round(s.bestLapMs) : null,
      splitDeltaMs: s.splitDeltaMs,
      driftTier: s.driftTier,
      driftPct: Math.min(100, Math.round((s.driftCharge / 2.1) * 100)),
      boostActive: s.boostTimer > 0,
      boostsUsed: s.maxDriftBoosts,
      checkpoint: s.nextCheckpoint,
    };
  }, []);

  const [hud, setHud] = useState<RaceHud>(() => makeHud(stateRef.current, 'ridge-hairpin'));

  const resetRace = useCallback(
    (nextTrackId?: TrackId) => {
      const targetId = nextTrackId ?? trackRef.current.id;
      const targetTrack = TRACKS[targetId];
      trackRef.current = targetTrack;
      stateRef.current = createInitialState(targetTrack);
      setHud(makeHud(stateRef.current, targetId));
      onScoreChangeRef.current?.(0);
    },
    [makeHud],
  );

  const selectTrack = useCallback(
    (nextId: TrackId) => {
      setTrackId(nextId);
      resetRace(nextId);
    },
    [resetRace],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'w' || k === 'arrowup') {
        e.preventDefault();
        keysRef.current.up = true;
      } else if (k === 's' || k === 'arrowdown') {
        e.preventDefault();
        keysRef.current.down = true;
      } else if (k === 'a' || k === 'arrowleft') {
        e.preventDefault();
        keysRef.current.left = true;
      } else if (k === 'd' || k === 'arrowright') {
        e.preventDefault();
        keysRef.current.right = true;
      } else if (k === 'shift' || k === ' ') {
        e.preventDefault();
        keysRef.current.drift = true;
      } else if (k === 'r') {
        resetRace();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'w' || k === 'arrowup') keysRef.current.up = false;
      else if (k === 's' || k === 'arrowdown') keysRef.current.down = false;
      else if (k === 'a' || k === 'arrowleft') keysRef.current.left = false;
      else if (k === 'd' || k === 'arrowright') keysRef.current.right = false;
      else if (k === 'shift' || k === ' ') keysRef.current.drift = false;
    };

    const onBlur = () => {
      keysRef.current = { up: false, down: false, left: false, right: false, drift: false };
      touchRef.current = { up: false, down: false, left: false, right: false, drift: false };
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [resetRace]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();

    const releaseBoost = (s: RaceState) => {
      if (s.driftTier === 0) return;
      if (s.driftTier === 1) {
        s.boostBonus = 44;
        s.boostTimer = 0.72;
        s.boostColor = PALETTE.slate;
      } else if (s.driftTier === 2) {
        s.boostBonus = 62;
        s.boostTimer = 1.0;
        s.boostColor = PALETTE.amber;
      } else {
        s.boostBonus = 82;
        s.boostTimer = 1.3;
        s.boostColor = PALETTE.vermilion;
      }
      s.maxDriftBoosts += 1;
      s.driftCharge = 0;
      s.driftTier = 0;
    };

    const finishRace = (s: RaceState, currentTrack: TrackDef) => {
      if (s.reported) return;
      s.phase = 'finished';
      s.reported = true;
      const totalMs = Math.max(36000, Math.min(1800000, Math.round(s.totalElapsedMs)));
      const bestLapMs = Math.max(
        MIN_VALID_LAP_MS,
        Math.min(MAX_VALID_LAP_MS, Math.round(Number.isFinite(s.bestLapMs) ? s.bestLapMs : totalMs / TOTAL_LAPS)),
      );
      const boosts = Math.max(0, Math.min(200, s.maxDriftBoosts));
      const score = Math.max(1000, Math.min(50000, Math.round(50000 - totalMs * 0.42 + boosts * 350)));

      onScoreChangeRef.current?.(score);
      onRunCompleteRef.current(score, {
        trackId: currentTrack.id,
        bestLapMs,
        totalMs,
        maxDriftBoosts: boosts,
      });
      setHud(makeHud(s, currentTrack.id));
    };

    const step = (dt: number) => {
      const s = stateRef.current;
      const tr = trackRef.current;
      const up = keysRef.current.up || touchRef.current.up;
      const down = keysRef.current.down || touchRef.current.down;
      const left = keysRef.current.left || touchRef.current.left;
      const right = keysRef.current.right || touchRef.current.right;
      const driftInput = keysRef.current.drift || touchRef.current.drift;

      if (s.phase === 'ready' && (up || down || left || right)) {
        s.phase = 'racing';
      }

      if (s.phase === 'racing') {
        s.lapElapsedMs += dt * 1000;
        s.totalElapsedMs += dt * 1000;

        const steer = (right ? 1 : 0) - (left ? 1 : 0);
        const fx = Math.cos(s.angle);
        const fy = Math.sin(s.angle);
        const rx = -fy;
        const ry = fx;

        let forwardSpeed = s.vx * fx + s.vy * fy;
        let lateralSpeed = s.vx * rx + s.vy * ry;

        const nearest = findNearestSampleIndex(tr, s.x, s.y);
        const onRoad = nearest.dist <= tr.roadHalfWidth + 4;
        const surfaceDrag = onRoad ? 1 : 0.62;

        if (s.boostTimer > 0) {
          s.boostTimer -= dt;
          if (s.boostTimer <= 0) {
            s.boostTimer = 0;
            s.boostBonus = 0;
          } else {
            // Exhaust flare
            if (s.flares.length < 70) {
              s.flares.push({
                x: s.x - fx * 14,
                y: s.y - fy * 14,
                vx: -fx * 55 + (Math.random() - 0.5) * 28,
                vy: -fy * 55 + (Math.random() - 0.5) * 28,
                color: s.boostColor,
                ttl: 0.22,
                maxTtl: 0.22,
              });
            }
          }
        }

        const wantDrift = driftInput && Math.abs(forwardSpeed) > 62 && steer !== 0;
        if (wantDrift) {
          s.drifting = true;
          s.driftCharge = Math.min(2.3, s.driftCharge + dt * (0.95 + Math.abs(lateralSpeed) / 150));
          s.driftTier =
            s.driftCharge >= 2.05 ? 3 : s.driftCharge >= 1.2 ? 2 : s.driftCharge >= 0.55 ? 1 : 0;
        } else if (s.drifting) {
          s.drifting = false;
          if (!driftInput || Math.abs(forwardSpeed) <= 50) {
            releaseBoost(s);
          } else {
            s.driftCharge = Math.max(0, s.driftCharge - dt * 1.6);
          }
        }

        // Steering yaw rate scales smoothly with forward motion and boosts when drifting
        const speedFactor = Math.min(1, Math.abs(forwardSpeed) / 70);
        const reverseSign = forwardSpeed >= -5 ? 1 : -1;
        const turnRate = s.drifting ? 3.25 : 2.35;
        s.angle += steer * turnRate * speedFactor * reverseSign * dt;

        // Acceleration & braking
        const maxSpeed = (tr.targetTopSpeed + s.boostBonus) * surfaceDrag;
        const accel = s.boostTimer > 0 ? 310 : 210;
        if (up) {
          forwardSpeed += accel * dt;
        } else if (down) {
          forwardSpeed -= (forwardSpeed > 15 ? 250 : 120) * dt;
        } else {
          forwardSpeed *= Math.exp(-1.55 * dt);
        }

        if (forwardSpeed > maxSpeed) {
          forwardSpeed += (maxSpeed - forwardSpeed) * Math.min(1, dt * 6);
        }
        forwardSpeed = Math.max(-72, forwardSpeed);

        // Lateral slip decay (lower grip when drifting)
        const lateralGrip = s.drifting ? 2.45 : onRoad ? 8.6 : 5.2;
        lateralSpeed *= Math.exp(-lateralGrip * dt);

        const nfx = Math.cos(s.angle);
        const nfy = Math.sin(s.angle);
        const nrx = -nfy;
        const nry = nfx;
        s.vx = nfx * forwardSpeed + nrx * lateralSpeed;
        s.vy = nfy * forwardSpeed + nry * lateralSpeed;

        s.x += s.vx * dt;
        s.y += s.vy * dt;

        // Hard boundary safety clamp relative to track corridor
        const postNearest = findNearestSampleIndex(tr, s.x, s.y);
        const maxCorridor = tr.roadHalfWidth + 30;
        if (postNearest.dist > maxCorridor) {
          const anchor = tr.samples[postNearest.idx]!;
          const dx = s.x - anchor.x;
          const dy = s.y - anchor.y;
          const d = Math.max(0.001, Math.hypot(dx, dy));
          s.x = anchor.x + (dx / d) * maxCorridor;
          s.y = anchor.y + (dy / d) * maxCorridor;
          s.vx *= 0.72;
          s.vy *= 0.72;
        }

        // Skid marks while drifting or sliding strongly
        const leftWheel = {
          x: s.x - nfx * 10 + nrx * 7,
          y: s.y - nfy * 10 + nry * 7,
        };
        const rightWheel = {
          x: s.x - nfx * 10 - nrx * 7,
          y: s.y - nfy * 10 - nry * 7,
        };
        if (s.drifting || Math.abs(lateralSpeed) > 36) {
          if (s.hadPrevSkid) {
            s.skids.push({
              x1: s.prevLeftWheel.x,
              y1: s.prevLeftWheel.y,
              x2: leftWheel.x,
              y2: leftWheel.y,
              alpha: 0.42,
            });
            s.skids.push({
              x1: s.prevRightWheel.x,
              y1: s.prevRightWheel.y,
              x2: rightWheel.x,
              y2: rightWheel.y,
              alpha: 0.42,
            });
            if (s.skids.length > 420) {
              s.skids.splice(0, s.skids.length - 420);
            }
          }
          s.prevLeftWheel = leftWheel;
          s.prevRightWheel = rightWheel;
          s.hadPrevSkid = true;
        } else {
          s.hadPrevSkid = false;
        }

        // Sample ghost keyframes every ~250ms (capped <= 160)
        s.sampleAccumMs += dt * 1000;
        if (s.sampleAccumMs >= SAMPLE_INTERVAL_MS && s.currentLapPath.length < MAX_GHOST_SAMPLES) {
          s.sampleAccumMs -= SAMPLE_INTERVAL_MS;
          s.currentLapPath.push([
            Math.max(0, Math.min(MAX_VALID_LAP_MS, Math.round(s.lapElapsedMs))),
            clampGhostCoord(s.x),
            clampGhostCoord(s.y),
            wrapAngle(s.angle),
          ]);
        }

        // Checkpoint progression
        const currIdx = postNearest.idx;
        const nSamples = tr.samples.length;
        const nextCpIdx = tr.checkpointIndices[s.nextCheckpoint];
        if (s.nextCheckpoint < 4 && nextCpIdx !== undefined) {
          const cpSample = tr.samples[nextCpIdx]!;
          if (Math.hypot(s.x - cpSample.x, s.y - cpSample.y) <= tr.roadHalfWidth + 24) {
            s.nextCheckpoint += 1;
            const ghost = bestGhostRef.current;
            if (ghost && ghost.track_id === tr.id) {
              const expectedMs = ghost.lap_ms * (s.nextCheckpoint / 5);
              s.splitDeltaMs = Math.round(s.lapElapsedMs - expectedMs);
            } else if (Number.isFinite(s.bestLapMs)) {
              const expectedMs = s.bestLapMs * (s.nextCheckpoint / 5);
              s.splitDeltaMs = Math.round(s.lapElapsedMs - expectedMs);
            }
          }
        }

        // Start/finish lap crossing after clearing all 4 checkpoints
        const crossedStart =
          s.nextCheckpoint === 4 && s.lastProgressIdx > nSamples * 0.72 && currIdx < nSamples * 0.16;
        if (crossedStart) {
          const lapMs = Math.round(s.lapElapsedMs);
          s.lapTimesMs.push(lapMs);
          const finalPath = s.currentLapPath.slice(0, MAX_GHOST_SAMPLES);
          if (
            finalPath.length < MAX_GHOST_SAMPLES &&
            lapMs >= MIN_VALID_LAP_MS &&
            lapMs <= MAX_VALID_LAP_MS
          ) {
            finalPath.push([
              lapMs,
              clampGhostCoord(s.x),
              clampGhostCoord(s.y),
              wrapAngle(s.angle),
            ]);
          }

          if (lapMs < s.bestLapMs) {
            s.bestLapMs = lapMs;
            s.bestLapPath = finalPath;
            if (
              lapMs >= MIN_VALID_LAP_MS &&
              lapMs <= MAX_VALID_LAP_MS &&
              finalPath.length >= 10
            ) {
              onGhostCompleteRef.current?.(tr.id, lapMs, finalPath);
            }
          }

          if (s.lap >= TOTAL_LAPS) {
            finishRace(s, tr);
          } else {
            s.lap += 1;
            s.nextCheckpoint = 0;
            s.lapElapsedMs = 0;
            s.sampleAccumMs = 0;
            s.currentLapPath = [
              [0, clampGhostCoord(s.x), clampGhostCoord(s.y), wrapAngle(s.angle)],
            ];
          }
        }
        s.lastProgressIdx = currIdx;

        // Live rolling score preview
        const progressScore = Math.max(
          0,
          Math.min(50000, Math.round((s.lap - 1) * 11000 + s.nextCheckpoint * 2200 + s.maxDriftBoosts * 350)),
        );
        onScoreChangeRef.current?.(progressScore);
      }

      // Fade boost flares
      for (let i = s.flares.length - 1; i >= 0; i--) {
        const fl = s.flares[i]!;
        fl.ttl -= dt;
        fl.x += fl.vx * dt;
        fl.y += fl.vy * dt;
        if (fl.ttl <= 0) s.flares.splice(i, 1);
      }

      s.hudSyncTimer += dt;
      if (s.hudSyncTimer >= 0.08) {
        s.hudSyncTimer = 0;
        setHud(makeHud(s, tr.id));
      }
    };

    const drawKart = (
      x: number,
      y: number,
      angle: number,
      bodyColor: string,
      accentColor: string,
      alpha: number,
    ) => {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(x, y);
      ctx.rotate(angle);

      // Tires
      ctx.fillStyle = '#090a0c';
      ctx.fillRect(-12, -10, 7, 4);
      ctx.fillRect(-12, 6, 7, 4);
      ctx.fillRect(5, -9, 6, 4);
      ctx.fillRect(5, 5, 6, 4);

      // Chassis chevron
      ctx.fillStyle = bodyColor;
      ctx.strokeStyle = '#0b0c0e';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(15, 0);
      ctx.lineTo(4, -7.5);
      ctx.lineTo(-13, -7);
      ctx.lineTo(-10, 0);
      ctx.lineTo(-13, 7);
      ctx.lineTo(4, 7.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Cockpit stripe
      ctx.fillStyle = accentColor;
      ctx.fillRect(-6, -2.5, 13, 5);
      ctx.restore();
    };

    const draw = () => {
      const s = stateRef.current;
      const tr = trackRef.current;

      ctx.fillStyle = PALETTE.bg;
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

      // Subtle architectural backdrop grid
      ctx.strokeStyle = '#14171d';
      ctx.lineWidth = 1;
      for (let gx = 0; gx < CANVAS_W; gx += 48) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, CANVAS_H);
        ctx.stroke();
      }
      for (let gy = 0; gy < CANVAS_H; gy += 48) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(CANVAS_W, gy);
        ctx.stroke();
      }

      const samples = tr.samples;
      const traceLoop = () => {
        ctx.beginPath();
        ctx.moveTo(samples[0]!.x, samples[0]!.y);
        for (let i = 1; i < samples.length; i++) {
          ctx.lineTo(samples[i]!.x, samples[i]!.y);
        }
        ctx.closePath();
      };

      // Runoff gravel border
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      traceLoop();
      ctx.strokeStyle = '#252a34';
      ctx.lineWidth = tr.roadHalfWidth * 2 + 28;
      ctx.stroke();

      traceLoop();
      ctx.strokeStyle = PALETTE.runoff;
      ctx.lineWidth = tr.roadHalfWidth * 2 + 22;
      ctx.stroke();

      // Painted apex curbs along tight curves
      for (let i = 0; i < samples.length; i++) {
        const cur = samples[i]!;
        if (cur.curvature < 0.042) continue;
        const nxt = samples[(i + 1) % samples.length]!;
        const offset = tr.roadHalfWidth + 3;
        const isRed = i % 2 === 0;
        ctx.strokeStyle = isRed ? PALETTE.vermilion : '#d8dce3';
        ctx.lineWidth = 6;

        ctx.beginPath();
        ctx.moveTo(cur.x + cur.nx * offset, cur.y + cur.ny * offset);
        ctx.lineTo(nxt.x + nxt.nx * offset, nxt.y + nxt.ny * offset);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(cur.x - cur.nx * offset, cur.y - cur.ny * offset);
        ctx.lineTo(nxt.x - nxt.nx * offset, nxt.y - nxt.ny * offset);
        ctx.stroke();
      }

      // Main asphalt road
      traceLoop();
      ctx.strokeStyle = PALETTE.asphalt;
      ctx.lineWidth = tr.roadHalfWidth * 2;
      ctx.stroke();

      // Center racing dashed guide
      traceLoop();
      ctx.setLineDash([10, 16]);
      ctx.strokeStyle = PALETTE.asphaltLine;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.setLineDash([]);

      // Tire skid marks
      ctx.lineWidth = 3;
      for (const sk of s.skids) {
        ctx.strokeStyle = `rgba(9, 10, 12, ${sk.alpha})`;
        ctx.beginPath();
        ctx.moveTo(sk.x1, sk.y1);
        ctx.lineTo(sk.x2, sk.y2);
        ctx.stroke();
      }

      // Numbered checkpoints (1..4)
      for (let c = 0; c < tr.checkpointIndices.length; c++) {
        const cp = tr.samples[tr.checkpointIndices[c]!]!;
        const isNext = c === s.nextCheckpoint && s.phase === 'racing';
        ctx.save();
        ctx.translate(cp.x, cp.y);
        ctx.rotate(Math.atan2(cp.ty, cp.tx));
        ctx.strokeStyle = isNext ? PALETTE.amber : 'rgba(154, 161, 173, 0.28)';
        ctx.lineWidth = isNext ? 3 : 1.5;
        ctx.beginPath();
        ctx.moveTo(0, -tr.roadHalfWidth);
        ctx.lineTo(0, tr.roadHalfWidth);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = isNext ? PALETTE.amber : PALETTE.muted;
        ctx.font = "600 10px 'JetBrains Mono', monospace";
        ctx.textAlign = 'center';
        ctx.fillText(`CP${c + 1}`, cp.x + cp.nx * (tr.roadHalfWidth + 14), cp.y + cp.ny * (tr.roadHalfWidth + 14) + 3);
      }

      // Start / Finish checkered line
      const st = tr.samples[0]!;
      ctx.save();
      ctx.translate(st.x, st.y);
      ctx.rotate(Math.atan2(st.ty, st.tx));
      const squares = 8;
      const sqSize = (tr.roadHalfWidth * 2) / squares;
      for (let row = 0; row < 2; row++) {
        for (let col = 0; col < squares; col++) {
          ctx.fillStyle = (row + col) % 2 === 0 ? PALETTE.ink : '#101216';
          ctx.fillRect(-sqSize + row * sqSize, -tr.roadHalfWidth + col * sqSize, sqSize, sqSize);
        }
      }
      ctx.restore();

      // Ghost playback (if matching track)
      const ghost = bestGhostRef.current;
      if (ghost && ghost.track_id === tr.id && ghost.path.length > 1) {
        const ghostPoint = sampleGhostAt(ghost.path, s.lapElapsedMs);
        if (ghostPoint) {
          drawKart(ghostPoint.x, ghostPoint.y, ghostPoint.angle, PALETTE.slate, PALETTE.ink, 0.48);
          ctx.fillStyle = PALETTE.slate;
          ctx.font = "600 10px 'JetBrains Mono', monospace";
          ctx.textAlign = 'center';
          ctx.fillText(ghost.player_handle, ghostPoint.x, ghostPoint.y - 16);
        }
      }

      // Boost flares
      for (const fl of s.flares) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, fl.ttl / fl.maxTtl);
        ctx.fillStyle = fl.color;
        ctx.fillRect(fl.x - 3, fl.y - 3, 6, 6);
        ctx.restore();
      }

      // Player kart
      const kartAccent =
        s.boostTimer > 0
          ? s.boostColor
          : s.driftTier === 3
            ? PALETTE.vermilion
            : s.driftTier === 2
              ? PALETTE.amber
              : s.driftTier === 1
                ? PALETTE.slate
                : PALETTE.ink;

      drawKart(s.x, s.y, s.angle, '#f2f3f5', kartAccent, 1);

      // Drift charge indicator arc under kart when charging
      if (s.drifting && s.driftCharge > 0.1) {
        ctx.beginPath();
        ctx.arc(s.x, s.y, 20, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, s.driftCharge / 2.1));
        ctx.strokeStyle = kartAccent;
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
    };

    const tick = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      step(dt);
      draw();
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [makeHud]);

  const bindTouchKey = (key: keyof typeof touchRef.current) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      touchRef.current[key] = true;
    },
    onPointerUp: () => {
      touchRef.current[key] = false;
    },
    onPointerCancel: () => {
      touchRef.current[key] = false;
    },
    onPointerLeave: () => {
      touchRef.current[key] = false;
    },
  });

  const activeGhost = bestGhost && bestGhost.track_id === trackId ? bestGhost : null;
  const driftTierLabel =
    hud.driftTier === 3 ? 'T3 RED' : hud.driftTier === 2 ? 'T2 AMB' : hud.driftTier === 1 ? 'T1 SLT' : 'IDLE';

  return (
    <div className="game-root">
      <div className="game-toolbar">
        <div className="game-hud-row">
          <button
            type="button"
            className={`game-chip ${trackId === 'ridge-hairpin' ? 'game-chip-active' : ''}`}
            onClick={() => selectTrack('ridge-hairpin')}
          >
            Ridge Hairpin
          </button>
          <button
            type="button"
            className={`game-chip ${trackId === 'canyon-switchback' ? 'game-chip-active' : ''}`}
            onClick={() => selectTrack('canyon-switchback')}
          >
            Canyon Switchback
          </button>
        </div>

        <div className="game-hud-row">
          <span className="game-badge">
            LAP {hud.lap}/{hud.totalLaps}
          </span>
          <span className="game-badge">{formatMs(hud.lapMs)}</span>
          <span className="game-badge">
            {hud.splitDeltaMs === null
              ? 'DELTA --'
              : `${hud.splitDeltaMs <= 0 ? '-' : '+'}${(Math.abs(hud.splitDeltaMs) / 1000).toFixed(2)}s`}
          </span>
          <span className="game-badge">{hud.speedKmh} KM/H</span>
          <span className="game-badge">
            DRIFT {hud.boostActive ? 'BOOST' : `${driftTierLabel} ${hud.driftPct}%`}
          </span>
          <span className="game-badge">BOOSTS {hud.boostsUsed}</span>
          <button type="button" className="arcade-btn arcade-btn-ghost" onClick={() => resetRace()}>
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
          aria-label={`Ridge Rush drift time trial on ${track.label}`}
        />

        {hud.phase === 'finished' ? (
          <div className="game-overlay">
            <h3>{track.label} Complete</h3>
            <p className="mono">
              Total {formatMs(hud.totalMs)} · Best Lap{' '}
              {hud.bestLapMs ? formatMs(hud.bestLapMs) : '--'} · Drift Boosts {hud.boostsUsed}
            </p>
            <button
              type="button"
              className="arcade-btn arcade-btn-primary"
              onClick={() => resetRace()}
            >
              Run Again [R]
            </button>
          </div>
        ) : null}
      </div>

      <div className="touch-controls">
        <div className="touch-dpad">
          <button type="button" className="touch-btn" {...bindTouchKey('left')}>
            LEFT
          </button>
          <button type="button" className="touch-btn" {...bindTouchKey('right')}>
            RIGHT
          </button>
        </div>

        <span className="controls-note">
          WASD / Arrows steer · Hold Shift / Space to drift-charge 3-tier boost
          {activeGhost ? ` · Ghost: ${activeGhost.player_handle} (${formatMs(activeGhost.lap_ms)})` : ''}
        </span>

        <div className="touch-dpad">
          <button type="button" className="touch-btn" {...bindTouchKey('down')}>
            BRAKE
          </button>
          <button type="button" className="touch-btn arcade-btn-primary" {...bindTouchKey('up')}>
            GAS
          </button>
          <button type="button" className="touch-btn" {...bindTouchKey('drift')}>
            DRIFT
          </button>
        </div>
      </div>
    </div>
  );
}
