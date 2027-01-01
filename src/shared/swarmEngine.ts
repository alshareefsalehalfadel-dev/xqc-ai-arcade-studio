import type { SwarmLane, SwarmPreset, SwarmSession, SwarmTask } from './types.ts';

function makeId(prefix: string): string {
  const randomBytes = new Uint8Array(6);
  crypto.getRandomValues(randomBytes);
  const hex = Array.from(randomBytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}-${hex}`;
}

function summarizeFocus(idea: string): string {
  const clean = idea.replace(/\s+/g, ' ').trim();
  return clean.length > 56 ? `${clean.slice(0, 53)}...` : clean;
}

function task(id: string, title: string, owner: string, estimateMin: number, status: SwarmTask['status'] = 'todo'): SwarmTask {
  return { id, title, owner, status, estimateMin };
}

export function generateSwarmSession(input: {
  title: string;
  preset: SwarmPreset;
  idea: string;
}): SwarmSession {
  const focus = summarizeFocus(input.idea);
  const extraTask = input.preset === 'megacook';
  const aggressiveSpeed = input.preset === 'zerg';

  const mult = aggressiveSpeed ? 0.65 : extraTask ? 1.25 : 1;
  const est = (n: number) => Math.max(5, Math.round(n * mult));

  const mapTasks: SwarmTask[] = [
    task('map-1', `Block out core arena & sightlines for "${focus}"`, 'Cartographer', est(18), 'active'),
    task('map-2', 'Define collision bounds, spawn safes, and extraction/waypoint nodes', 'Spatial-Agent', est(15), 'todo'),
  ];
  if (extraTask) {
    mapTasks.push(task('map-3', 'Build secondary layout variant & balance choke-point timings', 'Cartographer', est(22), 'todo'));
  }

  const gameplayTasks: SwarmTask[] = [
    task('gp-1', 'Implement fixed-timestep loop (dt <= 0.05s) and core win/loss state machine', 'Gameplay-Lead', est(24), 'active'),
    task('gp-2', 'Wire keyboard + mouse + 44px touch parity and instant R-key reset', 'Input-Agent', est(16), 'todo'),
  ];
  if (extraTask) {
    gameplayTasks.push(task('gp-3', 'Tune difficulty ramp, score sanity caps, and hitstop feedback', 'Balance-Agent', est(20), 'todo'));
  }

  const visualsTasks: SwarmTask[] = [
    task('vis-1', 'Apply matte dark-studio palette, 1px hairline framing, zero neon glow', 'Art-Director', est(14), 'todo'),
    task('vis-2', 'Author tabular-nums monospace HUD, telegraphs, and 140-220ms UI states', 'Motion-Agent', est(12), 'todo'),
  ];
  if (extraTask) {
    visualsTasks.push(task('vis-3', 'Add pooled particle accents & reduced-motion parity pass', 'Shader-Agent', est(18), 'todo'));
  }

  const qaTasks: SwarmTask[] = [
    task('qa-1', 'Verify Zod bounds, parameterized D1 writes, and zero XSS sinks', 'Sec-Auditor', est(15), 'todo'),
    task('qa-2', 'Run Playwright 1440x900 + 390x844 smoke check (0 console/CSP errors)', 'QA-Runner', est(18), 'todo'),
  ];
  if (extraTask) {
    qaTasks.push(task('qa-3', 'Run Semgrep, Gitleaks, and rate-limit burst replay against localhost', 'Red-Team', est(20), 'todo'));
  }

  const lanes: SwarmLane[] = [
    { key: 'map', label: 'Map & Layout', agentRole: 'Level Architect', tasks: mapTasks },
    { key: 'gameplay', label: 'Gameplay & Loop', agentRole: 'Systems Engineer', tasks: gameplayTasks },
    { key: 'visuals', label: 'Visuals & HUD', agentRole: 'Design Engineer', tasks: visualsTasks },
    { key: 'qa', label: 'QA & Security', agentRole: 'Verifier & Red Team', tasks: qaTasks },
  ];

  return {
    id: makeId(input.preset),
    title: input.title.trim(),
    preset: input.preset,
    lanes,
    status: 'running',
    created_at: new Date().toISOString(),
  };
}
