import { useEffect, useRef, useState } from 'react';
import type { HankCctvMetadata } from '../../shared/types.ts';
import type { GameComponentProps } from './registry.ts';

type GamePhase = 'ready' | 'playing' | 'ended';
type AnomalyKind = 'silhouette' | 'blackout' | 'red_door' | 'displaced_terminal' | 'static_surge';

interface RoomDef {
  id: number;
  short: string;
  name: string;
  wing: 'left' | 'right';
}

interface ActiveAnomaly {
  roomId: number;
  kind: AnomalyKind;
  ageSec: number;
}

interface HudSnapshot {
  phase: GamePhase;
  activeCam: number;
  powerPct: number;
  hourReached: number;
  clockLabel: string;
  anomaliesCleared: number;
  leftSealed: boolean;
  rightSealed: boolean;
  breachPct: number;
  score: number;
  alertCams: number[];
  survivedTo6AM: boolean;
  endReason: string;
  statusMsg: string;
}

const CANVAS_W = 960;
const CANVAS_H = 540;
const MAX_SCORE = 30000;
const SHIFT_DURATION_SEC = 75; // 12:00 AM -> 6:00 AM (~12.5s per hour)

const ROOMS: ReadonlyArray<RoomDef> = [
  { id: 0, short: 'CAM 1', name: 'Macrodata Hall', wing: 'left' },
  { id: 1, short: 'CAM 2', name: 'Break Room', wing: 'left' },
  { id: 2, short: 'CAM 3', name: 'Wellness Corridor', wing: 'left' },
  { id: 3, short: 'CAM 4', name: 'Elevator Bay', wing: 'right' },
  { id: 4, short: 'CAM 5', name: 'Server Alcove', wing: 'right' },
  { id: 5, short: 'CAM 6', name: 'Director Office', wing: 'right' },
];

const ANOMALY_KINDS: ReadonlyArray<AnomalyKind> = [
  'silhouette',
  'blackout',
  'red_door',
  'displaced_terminal',
  'static_surge',
];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function formatShiftClock(elapsedSec: number): string {
  const ratio = clamp(elapsedSec / SHIFT_DURATION_SEC, 0, 1);
  const totalMinutes = Math.floor(ratio * 360);
  const hour24 = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  const displayHour = hour24 === 0 ? 12 : hour24;
  return `${String(displayHour).padStart(2, '0')}:${String(mins).padStart(2, '0')} AM`;
}

function computeScore(
  anomaliesCleared: number,
  hourReached: number,
  survivedTo6AM: boolean,
  powerPct: number,
): number {
  const clearBonus = anomaliesCleared * 1250;
  const timeBonus = hourReached * 1500;
  const surviveBonus = survivedTo6AM ? 5000 + Math.round(powerPct) * 40 : 0;
  return clamp(clearBonus + timeBonus + surviveBonus, 0, MAX_SCORE);
}

function drawRoomArchitecture(
  c: CanvasRenderingContext2D,
  roomId: number,
  anomaly: ActiveAnomaly | null,
  time: number,
) {
  const isBlackout = anomaly?.kind === 'blackout' && Math.sin(time * 28) > -0.35;
  const isDisplaced = anomaly?.kind === 'displaced_terminal';
  const isRedDoor = anomaly?.kind === 'red_door';

  // Base sterile corporate walls & floor
  c.fillStyle = isBlackout ? '#090a0c' : '#1b1f25';
  c.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // Ceiling slab
  c.fillStyle = isBlackout ? '#07080a' : '#232831';
  c.fillRect(0, 0, CANVAS_W, 112);

  // Floor plane
  c.fillStyle = isBlackout ? '#060708' : '#14171c';
  c.beginPath();
  c.moveTo(0, 388);
  c.lineTo(CANVAS_W, 388);
  c.lineTo(CANVAS_W, CANVAS_H);
  c.lineTo(0, CANVAS_H);
  c.closePath();
  c.fill();

  // Perspective corner lines
  c.strokeStyle = isBlackout ? '#12151a' : '#2c323e';
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(150, 112);
  c.lineTo(150, 388);
  c.lineTo(0, CANVAS_H);
  c.moveTo(CANVAS_W, 0);
  c.lineTo(CANVAS_W - 150, 112);
  c.lineTo(CANVAS_W - 150, 388);
  c.lineTo(CANVAS_W, CANVAS_H);
  c.moveTo(150, 112);
  c.lineTo(CANVAS_W - 150, 112);
  c.moveTo(150, 388);
  c.lineTo(CANVAS_W - 150, 388);
  c.stroke();

  // Overhead fluorescent light strips
  if (!isBlackout) {
    c.fillStyle = '#d8dee8';
    c.fillRect(260, 44, 175, 12);
    c.fillRect(525, 44, 175, 12);
    c.fillStyle = 'rgba(216, 222, 232, 0.08)';
    c.beginPath();
    c.moveTo(260, 56);
    c.lineTo(435, 56);
    c.lineTo(485, 388);
    c.lineTo(210, 388);
    c.closePath();
    c.fill();
    c.beginPath();
    c.moveTo(525, 56);
    c.lineTo(700, 56);
    c.lineTo(750, 388);
    c.lineTo(475, 388);
    c.closePath();
    c.fill();
  }

  // Per-room brutalist furniture
  if (roomId === 0) {
    // Macrodata Hall: 4-desk pod cluster
    const shiftX = isDisplaced ? 64 : 0;
    c.fillStyle = '#2a313c';
    c.fillRect(290, 272, 380, 74);
    c.strokeStyle = '#3f4858';
    c.strokeRect(290, 272, 380, 74);
    // Divider cross
    c.fillStyle = '#343c49';
    c.fillRect(475, 228, 10, 118);
    // Terminals
    for (const dx of [332, 412, 514, 594]) {
      const yOff = isDisplaced && dx === 514 ? -48 : 0;
      c.fillStyle = '#101318';
      c.fillRect(dx + shiftX * (dx === 514 ? 1 : 0), 240 + yOff, 42, 30);
      c.fillStyle = isBlackout ? '#1a1e24' : '#5fa87b';
      c.fillRect(dx + 5 + shiftX * (dx === 514 ? 1 : 0), 245 + yOff, 32, 20);
    }
    // Side door
    c.fillStyle = isRedDoor ? '#d64545' : '#252a33';
    c.fillRect(72, 168, 52, 228);
    c.strokeStyle = '#3a4250';
    c.strokeRect(72, 168, 52, 228);
  } else if (roomId === 1) {
    // Break Room: interrogation table + chair + glass wall
    c.fillStyle = '#262b34';
    c.fillRect(320, 286, 320, 22);
    c.fillRect(344, 308, 18, 96);
    c.fillRect(598, 308, 18, 96);
    // Displaced upside-down chair / floating lamp
    if (isDisplaced) {
      c.fillStyle = '#9aa1ad';
      c.fillRect(452, 178, 56, 86);
      c.strokeStyle = '#d64545';
      c.strokeRect(452, 178, 56, 86);
    } else {
      c.fillStyle = '#323846';
      c.fillRect(456, 240, 48, 46);
    }
    // Wall clock
    c.strokeStyle = '#9aa1ad';
    c.lineWidth = 2;
    c.beginPath();
    c.arc(480, 170, 24, 0, Math.PI * 2);
    c.stroke();
    c.beginPath();
    c.moveTo(480, 170);
    c.lineTo(480, 154);
    c.moveTo(480, 170);
    c.lineTo(494, 174);
    c.stroke();
    // Door
    c.fillStyle = isRedDoor ? '#d64545' : '#20252e';
    c.fillRect(822, 170, 56, 228);
  } else if (roomId === 2) {
    // Wellness Corridor: repeating sterile arches
    for (let i = 1; i <= 4; i++) {
      const inset = 150 + i * 56;
      const top = 112 + i * 24;
      const bottom = 388 - i * 22;
      c.strokeStyle = isBlackout ? '#161a20' : '#313846';
      c.lineWidth = 2;
      c.strokeRect(inset, top, CANVAS_W - inset * 2, bottom - top);
    }
    // Far door
    c.fillStyle = isRedDoor ? '#d64545' : '#181c23';
    c.fillRect(436, 210, 88, 92);
    c.fillStyle = isRedDoor ? '#f2f3f5' : '#5fa87b';
    c.fillRect(458, 192, 44, 12);
    if (isDisplaced) {
      c.fillStyle = '#38404f';
      c.fillRect(408, 294, 144, 46);
    }
  } else if (roomId === 3) {
    // Elevator Bay: twin steel doors + floor counter
    for (const ex of [292, 514]) {
      c.fillStyle = isRedDoor && ex === 514 ? '#7c2121' : '#2d333d';
      c.fillRect(ex, 166, 152, 222);
      c.strokeStyle = '#475061';
      c.strokeRect(ex, 166, 152, 222);
      c.beginPath();
      c.moveTo(ex + 76, 166);
      c.lineTo(ex + 76, 388);
      c.stroke();
      // Status indicator
      c.fillStyle = isRedDoor && ex === 514 ? '#d64545' : '#e09f3e';
      c.fillRect(ex + 54, 140, 44, 14);
    }
    if (isDisplaced) {
      c.fillStyle = '#5fa87b';
      c.fillRect(216, 222, 34, 166);
    }
  } else if (roomId === 4) {
    // Server Alcove: racks with blinking LEDs
    for (let r = 0; r < 4; r++) {
      const rx = 200 + r * 148;
      const offsetY = isDisplaced && r === 2 ? -28 : 0;
      c.fillStyle = '#181b21';
      c.fillRect(rx, 148 + offsetY, 112, 240);
      c.strokeStyle = '#353c48';
      c.strokeRect(rx, 148 + offsetY, 112, 240);
      for (let row = 0; row < 8; row++) {
        const y = 166 + row * 26 + offsetY;
        c.fillStyle = '#252a34';
        c.fillRect(rx + 12, y, 88, 12);
        const blink = (Math.floor(time * 4) + row + r) % 5 === 0;
        c.fillStyle = isRedDoor ? '#d64545' : blink ? '#e09f3e' : '#5fa87b';
        c.fillRect(rx + 84, y + 3, 8, 6);
      }
    }
  } else {
    // Director Office: executive desk, vertical blinds, emblem
    c.fillStyle = '#232830';
    for (let bx = 220; bx < 740; bx += 22) {
      c.fillRect(bx, 134, 10, 126);
    }
    // Desk
    c.fillStyle = '#3a2c20';
    c.fillRect(300, 290, 360, 56);
    c.strokeStyle = '#5c4632';
    c.strokeRect(300, 290, 360, 56);
    // Framed geometric crest
    c.strokeStyle = isDisplaced ? '#d64545' : '#9aa1ad';
    c.lineWidth = 2;
    c.strokeRect(444, 154, 72, 72);
    c.beginPath();
    c.moveTo(480, 166);
    c.lineTo(506, 214);
    c.lineTo(454, 214);
    c.closePath();
    c.stroke();
    // Office door
    c.fillStyle = isRedDoor ? '#d64545' : '#262b34';
    c.fillRect(72, 164, 58, 232);
  }

  // Silhouette anomaly (grows closer as age increases)
  if (anomaly?.kind === 'silhouette') {
    const closeness = clamp(anomaly.ageSec / 14, 0, 1);
    const scale = 0.72 + closeness * 0.72;
    const cx = CANVAS_W * 0.5 + (roomId % 2 === 0 ? -42 : 46);
    const baseY = 398 + closeness * 38;
    c.save();
    c.translate(cx, baseY);
    c.scale(scale, scale);
    c.fillStyle = '#050608';
    c.strokeStyle = 'rgba(214, 69, 69, 0.55)';
    c.lineWidth = 1.5;
    // Shoulders/torso
    c.beginPath();
    c.moveTo(-36, 0);
    c.lineTo(-28, -116);
    c.lineTo(28, -116);
    c.lineTo(36, 0);
    c.closePath();
    c.fill();
    c.stroke();
    // Head
    c.beginPath();
    c.arc(0, -138, 21, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    // Stark pinhole eyes
    c.fillStyle = '#f2f3f5';
    c.fillRect(-8, -142, 4, 4);
    c.fillRect(4, -142, 4, 4);
    c.restore();
  }

  // Static surge tear lines
  if (anomaly?.kind === 'static_surge') {
    for (let i = 0; i < 16; i++) {
      const y = ((Math.floor(time * 90 + i * 37) % CANVAS_H) + CANVAS_H) % CANVAS_H;
      const h = 4 + (i % 4) * 5;
      c.fillStyle = i % 2 === 0 ? 'rgba(242, 243, 245, 0.24)' : 'rgba(214, 69, 69, 0.16)';
      c.fillRect(0, y, CANVAS_W, h);
    }
  }
}

export function HankCctv({ onRunComplete, onScoreChange }: GameComponentProps<HankCctvMetadata>) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hud, setHud] = useState<HudSnapshot>({
    phase: 'ready',
    activeCam: 0,
    powerPct: 100,
    hourReached: 0,
    clockLabel: '12:00 AM',
    anomaliesCleared: 0,
    leftSealed: false,
    rightSealed: false,
    breachPct: 0,
    score: 0,
    alertCams: [],
    survivedTo6AM: false,
    endReason: '',
    statusMsg: 'Standby — select a feed once shift begins.',
  });

  const callbacksRef = useRef({ onRunComplete, onScoreChange });
  callbacksRef.current = { onRunComplete, onScoreChange };

  const actionsRef = useRef<{
    start: () => void;
    selectCam: (cam: number) => void;
    purge: () => void;
    toggleLeft: () => void;
    toggleRight: () => void;
  } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();
    let hudAccum = 0;
    let simTime = 0;
    let phase: GamePhase = 'ready';
    let endSubmitted = false;

    let activeCam = 0;
    let powerPct = 100;
    let elapsedSec = 0;
    let anomaliesCleared = 0;
    let leftSealed = false;
    let rightSealed = false;
    let breachPct = 0;
    let survivedTo6AM = false;
    let endReason = '';
    let statusMsg = 'Standby — all corridors nominal.';
    let statusTimer = 0;
    let purgeSweepTimer = 0;
    let nextSpawnTimer = 4.2;
    let anomalies: ActiveAnomaly[] = [];

    function currentHour(): number {
      return clamp(Math.floor((elapsedSec / SHIFT_DURATION_SEC) * 6), 0, 6);
    }

    function syncHud(force = false) {
      if (!force && hudAccum < 0.08) return;
      hudAccum = 0;
      const hour = currentHour();
      const score = computeScore(anomaliesCleared, hour, survivedTo6AM, powerPct);
      const alertCams = anomalies.filter((a) => a.ageSec >= 3.5).map((a) => a.roomId);
      setHud({
        phase,
        activeCam,
        powerPct: Math.round(powerPct),
        hourReached: hour,
        clockLabel: formatShiftClock(elapsedSec),
        anomaliesCleared,
        leftSealed,
        rightSealed,
        breachPct: Math.round(breachPct),
        score,
        alertCams,
        survivedTo6AM,
        endReason,
        statusMsg,
      });
    }

    function finishShift(won: boolean, reason: string) {
      if (phase === 'ended' || endSubmitted) return;
      phase = 'ended';
      endSubmitted = true;
      survivedTo6AM = won;
      endReason = reason;
      const finalHour = won ? 6 : currentHour();
      const finalPower = clamp(Math.round(powerPct), 0, 100);
      const finalScore = computeScore(anomaliesCleared, finalHour, won, finalPower);
      const metadata: HankCctvMetadata = {
        survivedTo6AM: won,
        hourReached: finalHour,
        anomaliesCleared: clamp(anomaliesCleared, 0, 60),
        powerLeftPct: finalPower,
      };
      callbacksRef.current.onScoreChange?.(finalScore);
      callbacksRef.current.onRunComplete(finalScore, metadata);
      syncHud(true);
    }

    function spawnAnomaly() {
      const occupied = new Set(anomalies.map((a) => a.roomId));
      const freeRooms = ROOMS.filter((r) => !occupied.has(r.id));
      if (freeRooms.length === 0) return;
      const picked = freeRooms[Math.floor(Math.random() * freeRooms.length)];
      if (!picked) return;
      const kind = ANOMALY_KINDS[Math.floor(Math.random() * ANOMALY_KINDS.length)] ?? 'silhouette';
      anomalies.push({ roomId: picked.id, kind, ageSec: 0 });
    }

    function startShift() {
      phase = 'playing';
      endSubmitted = false;
      activeCam = 0;
      powerPct = 100;
      elapsedSec = 0;
      anomaliesCleared = 0;
      leftSealed = false;
      rightSealed = false;
      breachPct = 0;
      survivedTo6AM = false;
      endReason = '';
      anomalies = [];
      nextSpawnTimer = 3.8;
      purgeSweepTimer = 0;
      statusMsg = 'Shift active — cycle CAM 1–6 to verify anomalies.';
      statusTimer = 3;
      callbacksRef.current.onScoreChange?.(0);
      syncHud(true);
    }

    function selectCam(cam: number) {
      if (cam < 0 || cam >= ROOMS.length) return;
      activeCam = cam;
      // Zero animation delay — update immediately
      syncHud(true);
    }

    function purgeActiveCam() {
      if (phase !== 'playing') return;
      const idx = anomalies.findIndex((a) => a.roomId === activeCam);
      purgeSweepTimer = 0.28;
      if (idx !== -1) {
        const cleared = anomalies[idx];
        anomalies.splice(idx, 1);
        anomaliesCleared += 1;
        breachPct = Math.max(0, breachPct - 18);
        powerPct = Math.min(100, powerPct + 2);
        const roomName = ROOMS[activeCam]?.name ?? 'Feed';
        statusMsg = `Purged ${cleared?.kind.replace('_', ' ') ?? 'anomaly'} in ${roomName}.`;
        statusTimer = 2.6;
        callbacksRef.current.onScoreChange?.(
          computeScore(anomaliesCleared, currentHour(), false, powerPct),
        );
      } else {
        powerPct = Math.max(0, powerPct - 4);
        statusMsg = 'False purge logged — -4% reserve power.';
        statusTimer = 2.4;
      }
      syncHud(true);
    }

    function toggleLeft() {
      if (phase !== 'playing') return;
      leftSealed = !leftSealed;
      statusMsg = leftSealed ? 'Left wing blast door SEALED.' : 'Left wing blast door OPEN.';
      statusTimer = 2;
      syncHud(true);
    }

    function toggleRight() {
      if (phase !== 'playing') return;
      rightSealed = !rightSealed;
      statusMsg = rightSealed ? 'Right wing blast door SEALED.' : 'Right wing blast door OPEN.';
      statusTimer = 2;
      syncHud(true);
    }

    actionsRef.current = { start: startShift, selectCam, purge: purgeActiveCam, toggleLeft, toggleRight };

    function update(dt: number) {
      simTime += dt;
      purgeSweepTimer = Math.max(0, purgeSweepTimer - dt);
      if (statusTimer > 0) {
        statusTimer -= dt;
        if (statusTimer <= 0 && phase === 'playing') {
          statusMsg = 'Monitoring feeds — cycle CAM 1–6 to inspect.';
        }
      }
      if (phase !== 'playing') return;

      elapsedSec += dt;
      if (elapsedSec >= SHIFT_DURATION_SEC) {
        elapsedSec = SHIFT_DURATION_SEC;
        finishShift(true, '06:00 AM reached — all corporate feeds handed over safely.');
        return;
      }

      // Power drain: base 0.55%/s + 1.55%/s per sealed door
      const drainRate = 0.55 + (leftSealed ? 1.55 : 0) + (rightSealed ? 1.55 : 0);
      powerPct = Math.max(0, powerPct - drainRate * dt);
      if (powerPct <= 0) {
        finishShift(false, 'Power depleted — emergency darkness took all 6 feeds offline.');
        return;
      }

      // Spawn pacing tightens gently across the night
      nextSpawnTimer -= dt;
      if (nextSpawnTimer <= 0) {
        if (anomalies.length < 3) {
          spawnAnomaly();
        }
        const progress = elapsedSec / SHIFT_DURATION_SEC;
        nextSpawnTimer = Math.max(4.6, 8.8 - progress * 3.8);
      }

      // Advance active anomalies and breach meter
      let pressurePerSec = 0;
      for (const a of anomalies) {
        a.ageSec += dt;
        const wing = ROOMS[a.roomId]?.wing ?? 'left';
        const shielded = (wing === 'left' && leftSealed) || (wing === 'right' && rightSealed);
        pressurePerSec += shielded ? 1.1 : 3.6;
      }

      if (anomalies.length === 0) {
        breachPct = Math.max(0, breachPct - 1.8 * dt);
      } else {
        breachPct = Math.min(100, breachPct + pressurePerSec * dt);
      }

      if (breachPct >= 100) {
        finishShift(false, 'Security breach — uncontained anomaly reached the terminal room.');
        return;
      }

      hudAccum += dt;
      syncHud(false);
    }

    function render() {
      const c = ctx!;
      const activeAnomaly = anomalies.find((a) => a.roomId === activeCam) ?? null;

      if (phase === 'ended' && !survivedTo6AM && powerPct <= 0) {
        c.fillStyle = '#050608';
        c.fillRect(0, 0, CANVAS_W, CANVAS_H);
        c.fillStyle = '#d64545';
        c.font = '700 22px "JetBrains Mono", monospace';
        c.textAlign = 'center';
        c.fillText('NO SIGNAL — POWER DEPLETED', CANVAS_W * 0.5, CANVAS_H * 0.5);
        c.textAlign = 'left';
        return;
      }

      drawRoomArchitecture(c, activeCam, activeAnomaly, simTime);

      // Subtle CRT scanlines
      c.fillStyle = 'rgba(0, 0, 0, 0.16)';
      for (let y = 0; y < CANVAS_H; y += 4) {
        c.fillRect(0, y, CANVAS_W, 1);
      }

      // Film grain flicker specks
      for (let i = 0; i < 65; i++) {
        const gx = ((Math.sin(simTime * 37 + i * 19.3) * 0.5 + 0.5) * CANVAS_W) | 0;
        const gy = ((Math.cos(simTime * 53 + i * 11.7) * 0.5 + 0.5) * CANVAS_H) | 0;
        c.fillStyle = i % 2 === 0 ? 'rgba(242,243,245,0.06)' : 'rgba(0,0,0,0.22)';
        c.fillRect(gx, gy, 3, 2);
      }

      // Purge scanline sweep overlay
      if (purgeSweepTimer > 0) {
        const progress = 1 - purgeSweepTimer / 0.28;
        const sweepY = progress * CANVAS_H;
        c.fillStyle = 'rgba(95, 168, 123, 0.22)';
        c.fillRect(0, sweepY - 30, CANVAS_W, 60);
        c.fillStyle = '#5fa87b';
        c.fillRect(0, sweepY, CANVAS_W, 3);
      }

      // Corner camera brackets
      c.strokeStyle = 'rgba(242, 243, 245, 0.45)';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(24, 52);
      c.lineTo(24, 24);
      c.lineTo(52, 24);
      c.moveTo(CANVAS_W - 52, 24);
      c.lineTo(CANVAS_W - 24, 24);
      c.lineTo(CANVAS_W - 24, 52);
      c.moveTo(24, CANVAS_H - 52);
      c.lineTo(24, CANVAS_H - 24);
      c.lineTo(52, CANVAS_H - 24);
      c.moveTo(CANVAS_W - 52, CANVAS_H - 24);
      c.lineTo(CANVAS_W - 24, CANVAS_H - 24);
      c.lineTo(CANVAS_W - 24, CANVAS_H - 52);
      c.stroke();

      // Top-left live cam OSD
      const room = ROOMS[activeCam];
      c.fillStyle = 'rgba(11, 12, 14, 0.72)';
      c.fillRect(36, 36, 286, 34);
      c.fillStyle = Math.floor(simTime * 2) % 2 === 0 ? '#d64545' : '#631f1f';
      c.beginPath();
      c.arc(54, 53, 5, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#f2f3f5';
      c.font = '700 14px "JetBrains Mono", monospace';
      c.fillText(`${room?.short ?? 'CAM'} · ${room?.name.toUpperCase() ?? ''}`, 68, 58);

      // Top-right timestamp
      c.fillStyle = 'rgba(11, 12, 14, 0.72)';
      c.fillRect(CANVAS_W - 156, 36, 120, 34);
      c.fillStyle = '#f2f3f5';
      c.font = '700 15px "JetBrains Mono", monospace';
      c.textAlign = 'right';
      c.fillText(formatShiftClock(elapsedSec), CANVAS_W - 48, 58);
      c.textAlign = 'left';

      // Bottom-left power + breach bars
      c.fillStyle = 'rgba(11, 12, 14, 0.78)';
      c.fillRect(36, CANVAS_H - 76, 290, 42);
      c.font = '600 11px "JetBrains Mono", monospace';
      c.fillStyle = powerPct < 25 ? '#d64545' : '#5fa87b';
      c.fillText(`PWR ${Math.round(powerPct)}%`, 48, CANVAS_H - 58);
      c.fillStyle = '#262b34';
      c.fillRect(114, CANVAS_H - 68, 198, 10);
      c.fillStyle = powerPct < 25 ? '#d64545' : powerPct < 55 ? '#e09f3e' : '#5fa87b';
      c.fillRect(114, CANVAS_H - 68, Math.round(198 * clamp(powerPct / 100, 0, 1)), 10);

      c.fillStyle = breachPct > 65 ? '#d64545' : '#9aa1ad';
      c.fillText(`RISK ${Math.round(breachPct)}%`, 48, CANVAS_H - 42);
      c.fillStyle = '#262b34';
      c.fillRect(114, CANVAS_H - 52, 198, 10);
      c.fillStyle = breachPct > 65 ? '#d64545' : '#e09f3e';
      c.fillRect(114, CANVAS_H - 52, Math.round(198 * clamp(breachPct / 100, 0, 1)), 10);

      // Bottom-right seal status readout
      c.fillStyle = 'rgba(11, 12, 14, 0.78)';
      c.fillRect(CANVAS_W - 260, CANVAS_H - 66, 224, 32);
      c.font = '600 11px "JetBrains Mono", monospace';
      c.fillStyle = leftSealed ? '#e09f3e' : '#9aa1ad';
      c.fillText(`L-DOOR: ${leftSealed ? 'SEAL' : 'OPEN'}`, CANVAS_W - 246, CANVAS_H - 46);
      c.fillStyle = rightSealed ? '#e09f3e' : '#9aa1ad';
      c.fillText(`R-DOOR: ${rightSealed ? 'SEAL' : 'OPEN'}`, CANVAS_W - 134, CANVAS_H - 46);
    }

    function loop(now: number) {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      update(dt);
      render();
      rafId = requestAnimationFrame(loop);
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        purgeActiveCam();
        return;
      }
      if (e.code === 'KeyQ') {
        toggleLeft();
        return;
      }
      if (e.code === 'KeyE') {
        toggleRight();
        return;
      }
      if (e.code === 'KeyR') {
        startShift();
        return;
      }
      if (e.code.startsWith('Digit')) {
        const digit = Number(e.code.slice(5));
        if (digit >= 1 && digit <= 6) {
          selectCam(digit - 1);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  return (
    <div className="game-root">
      <div className="game-toolbar">
        <div className="game-hud-row">
          <span className="game-badge">{hud.clockLabel}</span>
          <span className="game-badge">PWR {hud.powerPct}%</span>
          <span className="game-badge">RISK {hud.breachPct}%</span>
          <span className="game-badge">PURGED {hud.anomaliesCleared}</span>
          <span className="game-badge">SCORE {hud.score}</span>
        </div>

        <div className="game-hud-row">
          <button
            type="button"
            className={`game-chip ${hud.leftSealed ? 'game-chip-active' : ''}`}
            onClick={() => actionsRef.current?.toggleLeft()}
            disabled={hud.phase !== 'playing'}
          >
            {hud.leftSealed ? 'Left SEALED (Q)' : 'Seal Left (Q)'}
          </button>
          <button
            type="button"
            className={`game-chip ${hud.rightSealed ? 'game-chip-active' : ''}`}
            onClick={() => actionsRef.current?.toggleRight()}
            disabled={hud.phase !== 'playing'}
          >
            {hud.rightSealed ? 'Right SEALED (E)' : 'Seal Right (E)'}
          </button>
          <button
            type="button"
            className="arcade-btn arcade-btn-danger"
            onClick={() => actionsRef.current?.purge()}
            disabled={hud.phase !== 'playing'}
          >
            Log &amp; Purge Anomaly (Space)
          </button>
        </div>
      </div>

      <div className="game-canvas-wrap">
        <canvas ref={canvasRef} width={CANVAS_W} height={CANVAS_H} className="game-canvas" />

        {hud.phase === 'ready' && (
          <div className="game-overlay">
            <h3>Hank CCTV</h3>
            <p>
              Cycle all 6 corporate feeds (keys 1–6) from 12:00 AM to 6:00 AM. Spot visual
              anomalies and trigger Purge before breach risk hits 100%. Seal doors only when needed
              to conserve power.
            </p>
            <button
              type="button"
              className="arcade-btn arcade-btn-primary"
              onClick={() => actionsRef.current?.start()}
            >
              Begin Night Shift
            </button>
          </div>
        )}

        {hud.phase === 'ended' && (
          <div className="game-overlay">
            <h3>{hud.survivedTo6AM ? 'Shift Survived (06:00 AM)' : 'Terminal Offline'}</h3>
            <p>{hud.endReason}</p>
            <div className="game-hud-row">
              <span className="game-badge">SCORE {hud.score}</span>
              <span className="game-badge">HOUR {hud.hourReached}/6</span>
              <span className="game-badge">PURGED {hud.anomaliesCleared}</span>
              <span className="game-badge">PWR {hud.powerPct}%</span>
            </div>
            <button
              type="button"
              className="arcade-btn arcade-btn-primary"
              onClick={() => actionsRef.current?.start()}
            >
              Start New Shift (R)
            </button>
          </div>
        )}
      </div>

      <div className="cctv-grid" role="group" aria-label="CCTV Camera Selector">
        {ROOMS.map((room) => {
          const isActive = hud.activeCam === room.id;
          const isAlert = hud.alertCams.includes(room.id);
          return (
            <button
              key={room.id}
              type="button"
              className={`cctv-btn ${isActive ? 'cctv-btn-active' : ''} ${isAlert ? 'cctv-btn-alert' : ''}`}
              onClick={() => actionsRef.current?.selectCam(room.id)}
            >
              {room.short} · {room.wing === 'left' ? 'L' : 'R'}
            </button>
          );
        })}
      </div>

      <div className="touch-controls">
        <span className="game-badge">{hud.statusMsg}</span>
        <button
          type="button"
          className="touch-btn"
          onClick={() => actionsRef.current?.start()}
        >
          Restart Shift (R)
        </button>
      </div>
    </div>
  );
}
