import { useCallback, useEffect, useRef, useState } from 'react';
import type { PongMasterMetadata } from '../../shared/types.ts';
import type { GameComponentProps } from './registry.ts';

type ControlMode = PongMasterMetadata['controlMode'];
type GamePhase = 'ready' | 'playing' | 'ended';

const CANVAS_W = 960;
const CANVAS_H = 540;
const MAX_SCORE = 25000;
const WIN_POINTS = 7;
const CAM_W = 160;
const CAM_H = 120;

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
}

interface HudState {
  phase: GamePhase;
  playerPoints: number;
  aiPoints: number;
  rally: number;
  maxRally: number;
  score: number;
  controlMode: ControlMode;
  webcamActive: boolean;
  webcamStatus: string;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * 2.5D perspective table projection:
 * u in [-1, 1] left-to-right across table width
 * v in [0, 1] near edge (player v=0) to far edge (AI v=1)
 * z >= 0 height above table plane
 */
function projectTable(u: number, v: number, z: number): { x: number; y: number; scale: number } {
  const nearY = 472;
  const farY = 126;
  const nearHalfW = 368;
  const farHalfW = 196;
  const depthCurve = Math.pow(v, 0.88);
  const yPlane = nearY + (farY - nearY) * depthCurve;
  const halfW = nearHalfW + (farHalfW - nearHalfW) * depthCurve;
  const scale = 1 - 0.44 * depthCurve;
  return {
    x: CANVAS_W * 0.5 + u * halfW,
    y: yPlane - z * 118 * scale,
    scale,
  };
}

function computeScore(playerPoints: number, aiPoints: number, maxRally: number): number {
  const winBonus = playerPoints >= WIN_POINTS ? 2400 + Math.max(0, WIN_POINTS - aiPoints) * 280 : 0;
  return clamp(playerPoints * 750 + maxRally * 140 + winBonus, 0, MAX_SCORE);
}

export function PongMaster({ onRunComplete, onScoreChange }: GameComponentProps<PongMasterMetadata>) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);
  const prevLumaRef = useRef<Uint8Array | null>(null);
  const webcamTargetRef = useRef<{ u: number; energy: number }>({ u: 0, energy: 0 });
  const webcamActiveRef = useRef(false);
  const controlModeRef = useRef<ControlMode>('mouse');

  const [hud, setHud] = useState<HudState>({
    phase: 'ready',
    playerPoints: 0,
    aiPoints: 0,
    rally: 0,
    maxRally: 0,
    score: 0,
    controlMode: 'mouse',
    webcamActive: false,
    webcamStatus: 'Off — using mouse / keyboard',
  });

  const callbacksRef = useRef({ onRunComplete, onScoreChange });
  callbacksRef.current = { onRunComplete, onScoreChange };

  const keysRef = useRef<Set<string>>(new Set());
  const touchDirRef = useRef({ left: false, right: false });
  const startGameRef = useRef<(() => void) | null>(null);

  const stopWebcam = useCallback((nextStatus = 'Off — using mouse / keyboard') => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    const video = videoRef.current;
    if (video) {
      video.srcObject = null;
    }
    prevLumaRef.current = null;
    webcamActiveRef.current = false;
    webcamTargetRef.current = { u: 0, energy: 0 };
    if (controlModeRef.current === 'webcam') {
      controlModeRef.current = 'mouse';
    }
    setHud((prev) => ({
      ...prev,
      webcamActive: false,
      controlMode: prev.controlMode === 'webcam' ? 'mouse' : prev.controlMode,
      webcamStatus: nextStatus,
    }));
  }, []);

  const toggleWebcam = useCallback(async () => {
    if (webcamActiveRef.current) {
      stopWebcam('Stopped — local camera tracks released.');
      return;
    }
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      stopWebcam('Camera API unavailable — using mouse/keyboard.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: CAM_W, height: CAM_H },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) {
        for (const track of stream.getTracks()) track.stop();
        streamRef.current = null;
        return;
      }
      video.srcObject = stream;
      await video.play();
      prevLumaRef.current = new Uint8Array(CAM_W * CAM_H);
      webcamActiveRef.current = true;
      controlModeRef.current = 'webcam';
      setHud((prev) => ({
        ...prev,
        webcamActive: true,
        controlMode: 'webcam',
        webcamStatus: 'Local motion only — zero upload',
      }));
    } catch {
      stopWebcam('Camera denied or unavailable — fallback active.');
    }
  }, [stopWebcam]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!offscreenRef.current) {
      const off = document.createElement('canvas');
      off.width = CAM_W;
      off.height = CAM_H;
      offscreenRef.current = off;
    }

    let rafId = 0;
    let lastTime = performance.now();
    let hudAccum = 0;
    let phase: GamePhase = 'ready';
    let endSubmitted = false;
    let simTime = 0;

    let playerU = 0;
    let playerTargetU = 0;
    let playerVelU = 0;
    let playerRecoil = 0;

    let aiU = 0;
    let aiRecoil = 0;

    let ball = {
      u: 0,
      v: 0.45,
      z: 0.35,
      vu: 0.32,
      vv: -0.9,
      vz: 0.4,
    };

    let playerPoints = 0;
    let aiPoints = 0;
    let rally = 0;
    let maxRally = 0;
    let serveTimer = 0;
    let serveToPlayer = true;
    let pointBanner = '';
    let pointBannerTimer = 0;
    let sparks: Spark[] = [];
    let trail: Array<{ u: number; v: number; z: number }> = [];

    function sampleWebcamMotion() {
      if (!webcamActiveRef.current) return;
      const video = videoRef.current;
      const off = offscreenRef.current;
      const prev = prevLumaRef.current;
      if (!video || !off || !prev || video.readyState < 2) return;

      const octx = off.getContext('2d', { willReadFrequently: true });
      if (!octx) return;
      octx.drawImage(video, 0, 0, CAM_W, CAM_H);
      const data = octx.getImageData(0, 0, CAM_W, CAM_H).data;

      let weightedX = 0;
      let totalWeight = 0;
      const threshold = 26;

      for (let y = 0; y < CAM_H; y += 2) {
        for (let x = 0; x < CAM_W; x += 2) {
          const pxIdx = y * CAM_W + x;
          const idx = pxIdx * 4;
          const r = data[idx] ?? 0;
          const g = data[idx + 1] ?? 0;
          const b = data[idx + 2] ?? 0;
          const luma = (r * 3 + g * 6 + b) / 10;
          const old = prev[pxIdx] ?? luma;
          const diff = Math.abs(luma - old);
          prev[pxIdx] = luma;

          if (diff > threshold) {
            // Mirror X so physical right hand motion tracks paddle right
            const mirroredX = CAM_W - 1 - x;
            weightedX += mirroredX * diff;
            totalWeight += diff;
          }
        }
      }

      const normEnergy = clamp(totalWeight / 38000, 0, 1);
      webcamTargetRef.current.energy = normEnergy;
      if (totalWeight > 2800) {
        const cx = weightedX / totalWeight;
        const mappedU = clamp((cx / CAM_W) * 2 - 1, -0.92, 0.92);
        webcamTargetRef.current.u = mappedU * 1.15;
        playerTargetU = clamp(webcamTargetRef.current.u, -0.86, 0.86);
      }
    }

    function spawnSparks(u: number, v: number, z: number, color: string, count: number) {
      const pt = projectTable(u, v, z);
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 60 + Math.random() * 140;
        const maxLife = 0.18 + Math.random() * 0.22;
        sparks.push({
          x: pt.x,
          y: pt.y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          life: maxLife,
          maxLife,
          color,
        });
      }
    }

    function syncHud(force = false) {
      if (!force && hudAccum < 0.08) return;
      hudAccum = 0;
      const sc = computeScore(playerPoints, aiPoints, maxRally);
      setHud((prev) => ({
        ...prev,
        phase,
        playerPoints,
        aiPoints,
        rally,
        maxRally,
        score: sc,
        controlMode: controlModeRef.current,
        webcamActive: webcamActiveRef.current,
      }));
    }

    function resetBall(toPlayer: boolean) {
      ball = {
        u: (Math.random() - 0.5) * 0.4,
        v: 0.5,
        z: 0.42,
        vu: (Math.random() - 0.5) * 0.48,
        vv: toPlayer ? -0.96 : 0.96,
        vz: 0.55,
      };
      trail = [];
      rally = 0;
      serveTimer = 0.72;
    }

    function finishMatch() {
      if (phase === 'ended' || endSubmitted) return;
      phase = 'ended';
      endSubmitted = true;
      const finalScore = computeScore(playerPoints, aiPoints, maxRally);
      const usedMode = controlModeRef.current;
      stopWebcam('Off — match complete, camera stopped.');
      const metadata: PongMasterMetadata = {
        controlMode: usedMode,
        maxRally: Math.min(500, maxRally),
        playerPoints: Math.min(50, playerPoints),
        aiPoints: Math.min(50, aiPoints),
      };
      callbacksRef.current.onScoreChange?.(finalScore);
      callbacksRef.current.onRunComplete(finalScore, metadata);
      syncHud(true);
    }

    function startNewMatch() {
      phase = 'playing';
      endSubmitted = false;
      playerPoints = 0;
      aiPoints = 0;
      rally = 0;
      maxRally = 0;
      playerU = 0;
      playerTargetU = 0;
      aiU = 0;
      pointBanner = '';
      pointBannerTimer = 0;
      sparks = [];
      serveToPlayer = true;
      resetBall(true);
      callbacksRef.current.onScoreChange?.(0);
      syncHud(true);
    }

    startGameRef.current = startNewMatch;

    function update(dt: number) {
      simTime += dt;
      sampleWebcamMotion();

      playerRecoil = Math.max(0, playerRecoil - dt * 5);
      aiRecoil = Math.max(0, aiRecoil - dt * 5);
      pointBannerTimer = Math.max(0, pointBannerTimer - dt);

      // Sparks decay
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        if (!s) continue;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.life -= dt;
        if (s.life <= 0) sparks.splice(i, 1);
      }

      if (phase !== 'playing') return;

      // Keyboard steering (Left/Right + A/D + W/S + Up/Down all supported smoothly)
      const keys = keysRef.current;
      const td = touchDirRef.current;
      let moveDir = 0;
      if (keys.has('ArrowLeft') || keys.has('KeyA') || keys.has('ArrowUp') || keys.has('KeyW') || td.left) {
        moveDir -= 1;
      }
      if (keys.has('ArrowRight') || keys.has('KeyD') || keys.has('ArrowDown') || keys.has('KeyS') || td.right) {
        moveDir += 1;
      }
      if (moveDir !== 0) {
        playerTargetU = clamp(playerTargetU + moveDir * dt * 2.15, -0.86, 0.86);
        if (!webcamActiveRef.current) {
          controlModeRef.current = td.left || td.right ? 'touch' : 'keyboard';
        }
      }

      const prevU = playerU;
      const followRate = webcamActiveRef.current ? 11 : 18;
      playerU += (playerTargetU - playerU) * Math.min(1, dt * followRate);
      playerVelU = (playerU - prevU) / Math.max(dt, 0.001);

      // AI tracking (responsive yet fair & beatable)
      const aiMaxSpeed = 1.05 + Math.min(0.45, playerPoints * 0.06);
      const aiTarget = ball.vv > 0 ? clamp(ball.u + ball.vu * 0.14, -0.82, 0.82) : 0;
      const aiDiff = aiTarget - aiU;
      aiU += clamp(aiDiff, -aiMaxSpeed * dt, aiMaxSpeed * dt);

      if (serveTimer > 0) {
        serveTimer -= dt;
        return;
      }

      // Ball physics with table bounce
      ball.u += ball.vu * dt;
      ball.v += ball.vv * dt;
      ball.vz -= 2.95 * dt;
      ball.z += ball.vz * dt;

      if (ball.z <= 0) {
        ball.z = 0;
        ball.vz = Math.max(0.72, Math.abs(ball.vz) * 0.86);
        spawnSparks(ball.u, ball.v, 0, '#9aa1ad', 3);
      }

      // Side rail guard
      if (ball.u < -0.98) {
        ball.u = -0.98;
        ball.vu = Math.abs(ball.vu);
      } else if (ball.u > 0.98) {
        ball.u = 0.98;
        ball.vu = -Math.abs(ball.vu);
      }

      trail.push({ u: ball.u, v: ball.v, z: ball.z });
      if (trail.length > 10) trail.shift();

      const paddleHalfWidth = 0.24;

      // Player paddle hit check (near edge v <= 0.04)
      if (ball.vv < 0 && ball.v <= 0.05 && ball.v >= -0.06) {
        if (Math.abs(ball.u - playerU) <= paddleHalfWidth + 0.05) {
          const offset = clamp((ball.u - playerU) / paddleHalfWidth, -1, 1);
          const speedBoost = Math.min(1.85, Math.abs(ball.vv) * 1.06 + 0.06);
          ball.v = 0.055;
          ball.vv = speedBoost;
          ball.vu = clamp(offset * 1.25 + playerVelU * 0.16, -1.65, 1.65);
          ball.vz = 0.88 + Math.random() * 0.12;
          playerRecoil = 1;
          rally += 1;
          if (rally > maxRally) maxRally = rally;
          spawnSparks(ball.u, ball.v, ball.z, '#5c8ec4', 9);
          callbacksRef.current.onScoreChange?.(computeScore(playerPoints, aiPoints, maxRally));
        }
      }

      // AI paddle hit check (far edge v >= 0.95)
      if (ball.vv > 0 && ball.v >= 0.95 && ball.v <= 1.07) {
        if (Math.abs(ball.u - aiU) <= paddleHalfWidth + 0.04) {
          const offset = clamp((ball.u - aiU) / paddleHalfWidth, -1, 1);
          const speedBoost = Math.min(1.85, Math.abs(ball.vv) * 1.05 + 0.05);
          ball.v = 0.945;
          ball.vv = -speedBoost;
          ball.vu = clamp(offset * 1.1 + (Math.random() - 0.5) * 0.24, -1.55, 1.55);
          ball.vz = 0.86;
          aiRecoil = 1;
          rally += 1;
          if (rally > maxRally) maxRally = rally;
          spawnSparks(ball.u, ball.v, ball.z, '#e09f3e', 8);
          callbacksRef.current.onScoreChange?.(computeScore(playerPoints, aiPoints, maxRally));
        }
      }

      // Scoring
      if (ball.v < -0.14) {
        aiPoints += 1;
        pointBanner = 'AI POINT';
        pointBannerTimer = 0.9;
        serveToPlayer = false;
        callbacksRef.current.onScoreChange?.(computeScore(playerPoints, aiPoints, maxRally));
        if (aiPoints >= WIN_POINTS) {
          finishMatch();
          return;
        }
        resetBall(serveToPlayer);
      } else if (ball.v > 1.14) {
        playerPoints += 1;
        pointBanner = 'PLAYER POINT';
        pointBannerTimer = 0.9;
        serveToPlayer = true;
        callbacksRef.current.onScoreChange?.(computeScore(playerPoints, aiPoints, maxRally));
        if (playerPoints >= WIN_POINTS) {
          finishMatch();
          return;
        }
        resetBall(serveToPlayer);
      }

      hudAccum += dt;
      syncHud(false);
    }

    function render() {
      const c = ctx!;
      c.fillStyle = '#0b0c0e';
      c.fillRect(0, 0, CANVAS_W, CANVAS_H);

      // Subtle arena floor bands
      c.fillStyle = '#121418';
      c.fillRect(0, 260, CANVAS_W, CANVAS_H - 260);
      c.strokeStyle = '#1f232b';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(0, 260);
      c.lineTo(CANVAS_W, 260);
      c.stroke();

      // Backdrop scoreboard painted directly on studio wall
      c.fillStyle = '#121418';
      c.strokeStyle = '#262b34';
      c.lineWidth = 1.5;
      c.fillRect(CANVAS_W * 0.5 - 160, 24, 320, 62);
      c.strokeRect(CANVAS_W * 0.5 - 160, 24, 320, 62);

      c.font = '700 11px "JetBrains Mono", monospace';
      c.fillStyle = '#9aa1ad';
      c.textAlign = 'center';
      c.fillText('YOU', CANVAS_W * 0.5 - 88, 43);
      c.fillText('RALLY', CANVAS_W * 0.5, 43);
      c.fillText('AI', CANVAS_W * 0.5 + 88, 43);

      c.font = '700 28px "JetBrains Mono", monospace';
      c.fillStyle = '#5c8ec4';
      c.fillText(String(playerPoints), CANVAS_W * 0.5 - 88, 74);
      c.fillStyle = '#f2f3f5';
      c.fillText(String(rally), CANVAS_W * 0.5, 74);
      c.fillStyle = '#e09f3e';
      c.fillText(String(aiPoints), CANVAS_W * 0.5 + 88, 74);
      c.textAlign = 'left';

      // Table legs / pedestal shadow
      const fl = projectTable(-1, 0, 0);
      const fr = projectTable(1, 0, 0);
      const bl = projectTable(-1, 1, 0);
      const br = projectTable(1, 1, 0);

      c.fillStyle = 'rgba(0,0,0,0.45)';
      c.beginPath();
      c.moveTo(fl.x - 16, fl.y + 52);
      c.lineTo(fr.x + 16, fr.y + 52);
      c.lineTo(br.x + 10, br.y + 38);
      c.lineTo(bl.x - 10, bl.y + 38);
      c.closePath();
      c.fill();

      // Table thick wooden rim side
      c.fillStyle = '#2b241c';
      c.beginPath();
      c.moveTo(fl.x, fl.y);
      c.lineTo(fr.x, fr.y);
      c.lineTo(fr.x, fr.y + 18);
      c.lineTo(fl.x, fl.y + 18);
      c.closePath();
      c.fill();
      c.strokeStyle = '#3b3024';
      c.lineWidth = 1;
      c.stroke();

      // Table top surface (matte slate-blue tournament surface)
      const grad = c.createLinearGradient(0, bl.y, 0, fl.y);
      grad.addColorStop(0, '#132231');
      grad.addColorStop(0.5, '#193044');
      grad.addColorStop(1, '#1c364d');
      c.fillStyle = grad;
      c.beginPath();
      c.moveTo(fl.x, fl.y);
      c.lineTo(fr.x, fr.y);
      c.lineTo(br.x, br.y);
      c.lineTo(bl.x, bl.y);
      c.closePath();
      c.fill();

      // Outer white lines
      c.strokeStyle = '#f2f3f5';
      c.lineWidth = 3;
      c.stroke();

      // Center line
      const midNear = projectTable(0, 0, 0);
      const midFar = projectTable(0, 1, 0);
      c.lineWidth = 2;
      c.strokeStyle = 'rgba(242, 243, 245, 0.72)';
      c.beginPath();
      c.moveTo(midNear.x, midNear.y);
      c.lineTo(midFar.x, midFar.y);
      c.stroke();

      // Net shadow
      const nl = projectTable(-1.05, 0.5, 0);
      const nr = projectTable(1.05, 0.5, 0);
      const nlTop = projectTable(-1.05, 0.5, 0.34);
      const nrTop = projectTable(1.05, 0.5, 0.34);
      c.fillStyle = 'rgba(0,0,0,0.32)';
      c.beginPath();
      c.moveTo(nl.x, nl.y);
      c.lineTo(nr.x, nr.y);
      c.lineTo(nr.x, nr.y + 12);
      c.lineTo(nl.x, nl.y + 12);
      c.closePath();
      c.fill();

      // AI Paddle (far side)
      const aiL = projectTable(aiU - 0.24, 0.99 + aiRecoil * 0.03, 0.14);
      const aiR = projectTable(aiU + 0.24, 0.99 + aiRecoil * 0.03, 0.14);
      c.fillStyle = '#e09f3e';
      c.strokeStyle = '#0b0c0e';
      c.lineWidth = 2;
      c.beginPath();
      c.roundRect(aiL.x, aiL.y - 12, aiR.x - aiL.x, 16, 4);
      c.fill();
      c.stroke();

      // Net mesh & white tape (drawn after far paddle, before near ball when near)
      c.fillStyle = 'rgba(242, 243, 245, 0.14)';
      c.beginPath();
      c.moveTo(nl.x, nl.y);
      c.lineTo(nr.x, nr.y);
      c.lineTo(nrTop.x, nrTop.y);
      c.lineTo(nlTop.x, nlTop.y);
      c.closePath();
      c.fill();

      c.strokeStyle = 'rgba(242,243,245,0.22)';
      c.lineWidth = 1;
      for (let i = 1; i < 18; i++) {
        const t = i / 18;
        const bx = nl.x + (nr.x - nl.x) * t;
        const by = nl.y + (nr.y - nl.y) * t;
        const tx = nlTop.x + (nrTop.x - nlTop.x) * t;
        const ty = nlTop.y + (nrTop.y - nlTop.y) * t;
        c.beginPath();
        c.moveTo(bx, by);
        c.lineTo(tx, ty);
        c.stroke();
      }
      c.strokeStyle = '#f2f3f5';
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(nlTop.x, nlTop.y);
      c.lineTo(nrTop.x, nrTop.y);
      c.stroke();

      // Ball trail
      for (let i = 0; i < trail.length; i++) {
        const pt = trail[i];
        if (!pt) continue;
        const proj = projectTable(pt.u, pt.v, pt.z);
        const alpha = (i + 1) / (trail.length * 3.4);
        c.fillStyle = `rgba(242, 243, 245, ${alpha})`;
        c.beginPath();
        c.arc(proj.x, proj.y, Math.max(2, 7.5 * proj.scale * (i / trail.length)), 0, Math.PI * 2);
        c.fill();
      }

      // Ball shadow directly on table plane
      const bShadow = projectTable(ball.u, clamp(ball.v, 0, 1), 0);
      const shadowScale = clamp(1 - ball.z * 0.45, 0.45, 1) * bShadow.scale;
      c.fillStyle = 'rgba(0, 0, 0, 0.42)';
      c.beginPath();
      c.ellipse(bShadow.x, bShadow.y, 11 * shadowScale, 5 * shadowScale, 0, 0, Math.PI * 2);
      c.fill();

      // Ball body
      const bPos = projectTable(ball.u, ball.v, ball.z);
      const bRadius = Math.max(4, 10.5 * bPos.scale);
      c.fillStyle = '#f2f3f5';
      c.strokeStyle = '#121418';
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(bPos.x, bPos.y, bRadius, 0, Math.PI * 2);
      c.fill();
      c.stroke();

      // Player Paddle (front edge)
      const pL = projectTable(playerU - 0.24, -0.01 - playerRecoil * 0.03, 0.14);
      const pR = projectTable(playerU + 0.24, -0.01 - playerRecoil * 0.03, 0.14);
      c.fillStyle = '#5c8ec4';
      c.strokeStyle = '#0b0c0e';
      c.lineWidth = 2;
      c.beginPath();
      c.roundRect(pL.x, pL.y - 16, pR.x - pL.x, 22, 5);
      c.fill();
      c.stroke();

      // Hit sparks
      for (const s of sparks) {
        c.globalAlpha = clamp(s.life / s.maxLife, 0, 1);
        c.fillStyle = s.color;
        c.fillRect(s.x - 2, s.y - 2, 4, 4);
      }
      c.globalAlpha = 1;

      // In-canvas local webcam motion radar (when camera active)
      if (webcamActiveRef.current) {
        c.fillStyle = 'rgba(18, 20, 24, 0.9)';
        c.strokeStyle = '#5fa87b';
        c.lineWidth = 1.5;
        c.fillRect(24, 456, 176, 56);
        c.strokeRect(24, 456, 176, 56);
        c.fillStyle = '#5fa87b';
        c.font = '600 10px "JetBrains Mono", monospace';
        c.fillText('LOCAL MOTION CENTROID', 34, 472);
        c.fillStyle = '#262b34';
        c.fillRect(34, 482, 156, 8);
        const blipX = 34 + ((clamp(webcamTargetRef.current.u, -1, 1) + 1) * 0.5) * 156;
        c.fillStyle = '#5fa87b';
        c.fillRect(blipX - 4, 479, 8, 14);
        c.fillStyle = '#9aa1ad';
        c.fillText(`MOTION ${Math.round(webcamTargetRef.current.energy * 100)}%`, 34, 504);
      }

      // Point banner
      if (pointBannerTimer > 0 && pointBanner) {
        c.fillStyle = 'rgba(11, 12, 14, 0.85)';
        c.fillRect(CANVAS_W * 0.5 - 120, 210, 240, 42);
        c.strokeStyle = pointBanner.startsWith('PLAYER') ? '#5fa87b' : '#d64545';
        c.lineWidth = 2;
        c.strokeRect(CANVAS_W * 0.5 - 120, 210, 240, 42);
        c.fillStyle = '#f2f3f5';
        c.font = '700 16px "Space Grotesk", sans-serif';
        c.textAlign = 'center';
        c.fillText(pointBanner, CANVAS_W * 0.5, 237);
        c.textAlign = 'left';
      } else if (phase === 'playing' && serveTimer > 0) {
        const pulse = 0.5 + 0.5 * Math.sin(simTime * 14);
        c.fillStyle = `rgba(224, 159, 62, ${0.45 + pulse * 0.5})`;
        c.beginPath();
        c.arc(bPos.x, bPos.y, bRadius + 5, 0, Math.PI * 2);
        c.strokeStyle = '#e09f3e';
        c.lineWidth = 2;
        c.stroke();
      }
    }

    function loop(now: number) {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      update(dt);
      render();
      rafId = requestAnimationFrame(loop);
    }

    const updatePointerU = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const normX = (e.clientX - rect.left) / rect.width;
      const mapped = clamp((normX - 0.5) * 2.45, -0.86, 0.86);
      playerTargetU = mapped;
      if (!webcamActiveRef.current) {
        controlModeRef.current = e.pointerType === 'touch' ? 'touch' : 'mouse';
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      keysRef.current.add(e.code);
      if (e.code === 'KeyR') {
        startNewMatch();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (phase === 'playing') updatePointerU(e);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (phase === 'playing') updatePointerU(e);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerdown', onPointerDown);

    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerdown', onPointerDown);
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
      webcamActiveRef.current = false;
    };
  }, [stopWebcam]);

  const setTouchKey = (dir: 'left' | 'right', active: boolean) => {
    touchDirRef.current[dir] = active;
  };

  return (
    <div className="game-root">
      <video ref={videoRef} className="hidden-media" muted playsInline autoPlay />

      <div className="game-toolbar">
        <div className="game-hud-row">
          <span className="game-badge">YOU {hud.playerPoints}</span>
          <span className="game-badge">AI {hud.aiPoints}</span>
          <span className="game-badge">MAX RALLY {hud.maxRally}</span>
          <span className="game-badge">SCORE {hud.score}</span>
          <span className="game-badge">MODE {hud.controlMode.toUpperCase()}</span>
        </div>

        <div className="game-hud-row">
          <button
            type="button"
            className={`arcade-btn ${hud.webcamActive ? 'arcade-btn-danger' : 'arcade-btn-ghost'}`}
            onClick={() => void toggleWebcam()}
          >
            {hud.webcamActive ? 'Disable Webcam' : 'Enable Webcam Tracking'}
          </button>
          <button
            type="button"
            className="arcade-btn arcade-btn-ghost"
            onClick={() => startGameRef.current?.()}
          >
            Restart (R)
          </button>
        </div>
      </div>

      <div className="webcam-note">
        {hud.webcamActive ? 'Local motion only — zero upload · ' : ''}
        {hud.webcamStatus}
      </div>

      <div className="game-canvas-wrap">
        <canvas ref={canvasRef} width={CANVAS_W} height={CANVAS_H} className="game-canvas" />

        {hud.phase === 'ready' && (
          <div className="game-overlay">
            <h3>Pong Master</h3>
            <p>
              First to {WIN_POINTS} points wins the match. Move with mouse, touch drag, keyboard
              (A/D, Arrows, or W/S), or enable optional local webcam motion tracking above.
            </p>
            <button
              type="button"
              className="arcade-btn arcade-btn-primary"
              onClick={() => startGameRef.current?.()}
            >
              Start Match
            </button>
          </div>
        )}

        {hud.phase === 'ended' && (
          <div className="game-overlay">
            <h3>{hud.playerPoints >= WIN_POINTS ? 'Match Won' : 'Match Over'}</h3>
            <p>
              Final set {hud.playerPoints}–{hud.aiPoints} · Longest rally {hud.maxRally} hits.
            </p>
            <div className="game-hud-row">
              <span className="game-badge">SCORE {hud.score}</span>
              <span className="game-badge">MODE {hud.controlMode.toUpperCase()}</span>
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
            aria-label="Paddle Left"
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
            aria-label="Paddle Right"
            onPointerDown={() => setTouchKey('right', true)}
            onPointerUp={() => setTouchKey('right', false)}
            onPointerCancel={() => setTouchKey('right', false)}
            onPointerLeave={() => setTouchKey('right', false)}
          >
            RIGHT
          </button>
        </div>
        <span className="game-badge">FIRST TO {WIN_POINTS}</span>
      </div>
    </div>
  );
}
