import type { MatchedTerm, TranslationResult } from './types.ts';

interface LexiconRule {
  patterns: RegExp[];
  casual: string;
  technical: string;
  tag: string;
  explanation: string;
  specLine: string;
}

const LEXICON: LexiconRule[] = [
  {
    patterns: [/lighting\s+look\s+real/i, /realistic\s+light/i, /bounce\s+light/i, /good\s+lighting/i, /better\s+shadows/i],
    casual: 'realistic lighting',
    technical: 'Global Illumination & Physically Based Shading (PBR)',
    tag: 'global-illumination',
    explanation: 'Use indirect bounce lighting, ambient occlusion, and calibrated roughness/metalness values instead of flat directional fills.',
    specLine: 'Lighting: Implement baked/screen-space Global Illumination with directional shadow maps, contact AO, and PBR material roughness response.',
  },
  {
    patterns: [/jump.*forgiving/i, /late\s+jump/i, /edge\s+jump/i, /coyote/i],
    casual: 'forgiving jump',
    technical: 'Coyote Time (90–140ms Grace Window)',
    tag: 'coyote-time',
    explanation: 'Allow jump input to fire briefly after walking off a ledge so controls feel responsive rather than finicky.',
    specLine: 'Jump Feel: Add Coyote Time (110ms post-ledge grace window) plus variable jump height driven by release velocity clamping.',
  },
  {
    patterns: [/jump.*early/i, /press\s+early/i, /responsive\s+jump/i, /input\s+buffer/i],
    casual: 'early jump trigger',
    technical: 'Input Buffering (100ms Queue)',
    tag: 'input-buffering',
    explanation: 'Buffer action inputs pressed just before landing or cooldown completion and consume them on the first valid frame.',
    specLine: 'Controls: Maintain a 100ms Input Buffer for jump, fire, and drift actions to prevent dropped presses across frame boundaries.',
  },
  {
    patterns: [/freeze.*hit/i, /punch.*heavy/i, /juicy\s+hit/i, /impact\s+feel/i, /hitstop/i, /pause\s+on\s+hit/i],
    casual: 'freeze on impact',
    technical: 'Hitstop (40–90ms Simulation Pause)',
    tag: 'hitstop',
    explanation: 'Briefly freeze entity simulation frames on heavy contact while keeping visual recoil and particles active.',
    specLine: 'Combat Juice: Trigger 55ms Hitstop on critical impacts alongside 1-frame luminance flash and decaying positional impulse.',
  },
  {
    patterns: [/box\s+hit/i, /hitbox/i, /hit.*fair/i, /collision/i, /clip\s+through/i, /stuck\s+in\s+wall/i],
    casual: 'fair hitboxes / no wall clipping',
    technical: 'AABB Collision Resolution & Swept Checks',
    tag: 'aabb-collision',
    explanation: 'Separate X/Y axis resolution with inset hurtboxes and swept substepping for fast projectiles.',
    specLine: 'Physics: Use decoupled X/Y AABB Collision resolution with 10% forgiving player hurtboxes and swept ray checks for high-velocity projectiles.',
  },
  {
    patterns: [/enemy\s+smart/i, /ai\s+behavior/i, /patrol/i, /chase\s+and\s+shoot/i, /boss\s+phases/i, /state\s+machine/i],
    casual: 'smart enemies / patrol-chase logic',
    technical: 'Finite State Machine (FSM)',
    tag: 'state-machine',
    explanation: 'Model discrete enemy behaviors (PATROL, ALERT, CHASE, ATTACK, RECOVER) with deterministic transitions and cooldown timers.',
    specLine: 'AI Architecture: Implement explicit Finite State Machine (FSM) controllers per unit with line-of-sight hysteresis and attack telegraph windows.',
  },
  {
    patterns: [/smooth\s+60/i, /no\s+lag/i, /steady\s+fps/i, /different\s+monitors/i, /speed\s+varies/i, /delta\s+time/i],
    casual: 'smooth 60fps across monitors',
    technical: 'Fixed-Timestep Accumulator & Delta-Time Clamping',
    tag: 'fixed-timestep',
    explanation: 'Advance simulation using clamped dt (<= 0.05s) or fixed 1/60s ticks so physics stays deterministic at 60Hz, 144Hz, or throttled tabs.',
    specLine: 'Game Loop: Run requestAnimationFrame with delta-time clamping (dt <= 0.05s) and fixed 1/60s physics accumulator for frame-rate independence.',
  },
  {
    patterns: [/drift/i, /skid/i, /boost.*turn/i, /kart\s+feel/i, /traction/i],
    casual: 'snappy drifting with turn boost',
    technical: 'Lateral Friction Slip Model & 3-Tier Drift Charge',
    tag: 'drift-physics',
    explanation: 'Split velocity into forward and lateral components, lowering lateral grip during drift to accumulate mini-turbo charge.',
    specLine: 'Vehicle Dynamics: Decompose velocity into forward/lateral vectors; modulate lateral grip during drift and emit 3-tier boost impulses on release.',
  },
  {
    patterns: [/ghost/i, /replay/i, /beat\s+my\s+time/i, /best\s+lap/i],
    casual: 'race against best run',
    technical: 'Sampled Transform Telemetry Playback',
    tag: 'ghost-telemetry',
    explanation: 'Sample [timestamp, x, y, angle] keyframes every ~250ms, validate bounds server-side, and interpolate linearly on playback.',
    specLine: 'Telemetry: Record capped [t_ms, x, y, angle] ghost keyframes (max 180 samples), persist in D1, and render with linear interpolation.',
  },
  {
    patterns: [/webcam/i, /camera\s+control/i, /hand\s+move/i, /motion\s+track/i],
    casual: 'webcam hand controls',
    technical: 'Client-Side Frame-Difference Optical Flow',
    tag: 'motion-diff',
    explanation: 'Compute horizontal/vertical motion centroid across downscaled 160x120 frames in browser memory with zero network upload.',
    specLine: 'Input Vision: Sample 160x120 getUserMedia frames (audio:false) locally, compute luminance delta centroid, and stop tracks on unmount.',
  },
  {
    patterns: [/camera\s+shake/i, /screen\s+shake/i, /boom/i, /explod/i],
    casual: 'punchy explosions / shake',
    technical: 'Trauma-Based Camera Shake & Pooled Particles',
    tag: 'camera-shake',
    explanation: 'Square a decaying trauma scalar (0..1) for smooth rotational/translational micro-shake without nauseating jitter.',
    specLine: 'Feedback: Apply squared-trauma camera shake (capped <= 6px) and object-pooled radial sparks with linear alpha decay.',
  },
  {
    patterns: [/scary/i, /creepy/i, /horror/i, /severance/i, /cctv/i, /monitor/i, /anomaly/i],
    casual: 'creepy office CCTV vibe',
    technical: 'Diegetic Multi-Feed Surveillance Loop & Scanline Overlay',
    tag: 'diegetic-cctv',
    explanation: 'Build tension through procedural camera noise, fluorescent color desaturation, limited power budget, and rapid anomaly checks.',
    specLine: 'Atmosphere: Render procedural surveillance feeds with subtle horizontal scanlines, timestamp drift, power-drain economy, and instant keyboard feed swaps.',
  },
  {
    patterns: [/wave/i, /tower/i, /upgrade/i, /boss/i, /defense/i, /lane/i],
    casual: 'waves with upgrades and bosses',
    technical: 'Path-Waypoint TD Economy & Wave Escalation Curve',
    tag: 'tower-defense-economy',
    explanation: 'Scale enemy HP geometrically per wave while pairing distinct tower DPS archetypes (single, splash, slow, sniper).',
    specLine: 'Economy & Balance: Define spline/waypoint paths, 4 orthogonal tower archetypes with 3 upgrade tiers, and geometric HP scaling with boss checkpoints every 5 waves.',
  },
  {
    patterns: [/feel\s+snappy/i, /snappy/i, /fast\s+ui/i, /no\s+sluggish/i, /instant/i],
    casual: 'snappy UI controls',
    technical: 'Compositor-Only Micro-Interactions (140–220ms ease-out)',
    tag: 'compositor-motion',
    explanation: 'Animate only transform and opacity with strong cubic-bezier(0.23, 1, 0.32, 1), never animate keyboard shortcuts.',
    specLine: 'Motion Budget: Restrict UI transitions to transform/opacity at 140–220ms ease-out; honor prefers-reduced-motion and disable animation on keyboard toggles.',
  },
  {
    patterns: [/mobile/i, /phone/i, /touch/i, /thumb/i, /responsive/i],
    casual: 'works on phone',
    technical: 'Pointer-Event Touch Parity & Safe-Area Controls',
    tag: 'touch-parity',
    explanation: 'Unify mouse/touch via Pointer Events, enforce 44x44px tap targets, and disable accidental page scroll via touch-action: none.',
    specLine: 'Input Parity: Expose 44px+ on-screen touch controls alongside keyboard/mouse bindings and set touch-action: none on active game canvases.',
  },
  {
    patterns: [/save\s+score/i, /leaderboard/i, /high\s+score/i, /online/i, /rank/i],
    casual: 'online high scores',
    technical: 'Schema-Validated Edge Persistence & Sanity Bounds',
    tag: 'edge-leaderboard',
    explanation: 'Persist scores through parameterized D1 prepared statements with strict Zod validation, rate limiting, and max-score caps.',
    specLine: 'Backend Persistence: Submit scores via rate-limited Cloudflare Worker endpoint using Zod .strict() validation, per-game sanity caps, and parameterized D1 SQL.',
  },
  {
    patterns: [/loot/i, /heist/i, /steal/i, /extract/i, /escape/i, /western/i, /sheriff/i],
    casual: 'grab loot and escape timer',
    technical: 'Risk-Reward Extraction Loop & Sight-Cone Patrols',
    tag: 'extraction-loop',
    explanation: 'Combine escalating loot carry value, countdown extraction pressure, and visible patrol detection cones for readable stealth/action choices.',
    specLine: 'Core Loop: Implement escalating loot-bag extraction zones with countdown urgency, 3 selectable weapon loadouts, and readable patrol sight-cone telegraphs.',
  },
  {
    patterns: [/no\s+lag.*many/i, /hundreds/i, /pool/i, /garbage/i, /memory/i],
    casual: 'many bullets without lag',
    technical: 'Fixed-Size Object Pooling & Spatial Partitioning',
    tag: 'object-pooling',
    explanation: 'Pre-allocate projectile and particle arrays to avoid GC pauses during intense combat spikes.',
    specLine: 'Performance: Pre-allocate fixed-capacity pools for projectiles/particles and prune out-of-bounds entities in-place with zero per-frame allocations.',
  },
  {
    patterns: [/clean\s+look/i, /not\s+slop/i, /no\s+neon/i, /minimal/i, /sharp/i, /crisp/i],
    casual: 'clean non-slop look',
    technical: 'High-Contrast Architectural Palette & Tabular Monospace HUD',
    tag: 'editorial-ui',
    explanation: 'Eliminate neon glows, decorative blobs, and stacked blur panels in favor of 2 fonts, hairline borders, and strong figure-ground contrast.',
    specLine: 'Visual Direction: Use matte dark-studio surfaces, 1px hairline structure, max 2 self-hosted fonts, tabular-nums monospace telemetry, and zero neon glow.',
  },
  {
    patterns: [/sound/i, /audio/i, /sfx/i, /beep/i, /music/i],
    casual: 'retro sound effects',
    technical: 'Procedural Web Audio API Synthesizer (Zero External Assets)',
    tag: 'procedural-audio',
    explanation: 'Generate crisp blips, hit clicks, and alarms using OscillatorNode envelopes gated behind first user gesture.',
    specLine: 'Audio: Synthesize optional muted-by-default SFX via Web Audio API oscillators unlocked on user interaction, avoiding external MP3 downloads.',
  },
  {
    patterns: [/fair\s+spawn/i, /balanced/i, /pacing/i, /difficulty/i, /ramp/i],
    casual: 'gets harder smoothly',
    technical: 'Piecewise Difficulty Curve & Telegraph Windows',
    tag: 'difficulty-pacing',
    explanation: 'Increase hazard speed and density smoothly across stages while preserving minimum reaction gaps.',
    specLine: 'Pacing: Apply bounded difficulty scaling curves with guaranteed minimum reaction intervals (>= 350ms) before lethal threats.',
  },
  {
    patterns: [/grid/i, /snap/i, /tile/i, /place\s+tower/i],
    casual: 'snap things to grid',
    technical: 'Integer Tile Occupancy Grid & Ghost Preview',
    tag: 'tile-occupancy',
    explanation: 'Store walkable/path/occupied states in a flat typed grid and preview valid placement cells before click confirmation.',
    specLine: 'Placement UX: Map pointer coordinates to integer tile cells backed by an occupancy lookup matrix with explicit valid/invalid preview states.',
  },
  {
    patterns: [/restart/i, /quick\s+retry/i, /instant\s+reset/i],
    casual: 'instant restart',
    technical: 'Zero-Reload Deterministic State Reset',
    tag: 'instant-reset',
    explanation: 'Reset entity pools, timers, RNG seeds, and scores in a single synchronous state reducer with zero page reload.',
    specLine: 'Iteration Loop: Provide single-key (R) and one-tap deterministic state reset clearing timers, projectiles, and input buffers immediately.',
  },
  {
    patterns: [/cheat/i, /hack/i, /spam/i, /exploit/i, /secure/i],
    casual: 'stop score cheaters',
    technical: 'Server-Side Bounds Validation & Rate Limiting',
    tag: 'anti-cheat-bounds',
    explanation: 'Never trust client payloads: verify schema, numeric bounds, JSON byte limits, and per-IP write quotas at the edge.',
    specLine: 'Hardening: Reject out-of-range scores, malformed metadata, oversized JSON payloads, and burst traffic at the Worker edge before D1 writes.',
  },
];

function sanitizeDisplayText(input: string): string {
  return input.replace(/[\r\n\t]+/g, ' ').trim();
}

export function translatePrompt(rawInput: string): TranslationResult {
  const cleaned = sanitizeDisplayText(rawInput);
  const matchedTerms: MatchedTerm[] = [];
  const specLines: string[] = [];
  const tagSet = new Set<string>();

  for (const rule of LEXICON) {
    if (rule.patterns.some((rx) => rx.test(cleaned))) {
      matchedTerms.push({
        casual: rule.casual,
        technical: rule.technical,
        tag: rule.tag,
        explanation: rule.explanation,
      });
      specLines.push(`- ${rule.specLine}`);
      tagSet.add(rule.tag);
    }
  }

  // Always add foundational engineering specs so short/generic prompts still produce actionable output.
  if (matchedTerms.length === 0) {
    const fallbackTerms: MatchedTerm[] = [
      {
        casual: 'playable arcade loop',
        technical: 'Fixed-Timestep Simulation & Deterministic State Reset',
        tag: 'fixed-timestep',
        explanation: 'Keep frame timing clamped (<= 0.05s) and support instant zero-reload restarts.',
      },
      {
        casual: 'clean controls',
        technical: 'AABB Collision & Input Parity (Keyboard + Mouse + Touch)',
        tag: 'aabb-collision',
        explanation: 'Separate X/Y collision resolution and mirror keyboard bindings onto 44px+ touch targets.',
      },
    ];
    matchedTerms.push(...fallbackTerms);
    tagSet.add('fixed-timestep');
    tagSet.add('aabb-collision');
    specLines.push(
      '- Game Loop: Run requestAnimationFrame with delta-time clamping (dt <= 0.05s) and synchronous state resets on restart.',
      '- Physics & Controls: Use decoupled AABB Collision checks with unified keyboard, pointer, and 44px+ touch controls.',
      '- HUD & Visuals: Keep interface legible with crisp contrast, tabular-nums monospace telemetry, and zero decorative clutter.',
    );
  } else if (!tagSet.has('fixed-timestep')) {
    specLines.push(
      '- Game Loop: Clamp delta-time (dt <= 0.05s) inside requestAnimationFrame and guarantee full listener/track teardown on unmount.',
    );
  }

  const header = [
    '## Engineering Specification Brief',
    `Objective: ${cleaned}`,
    '',
    '### Technical Requirements',
    ...specLines,
    '',
    '### Acceptance Criteria',
    '- Maintain 60fps steady loop on desktop (1440x900) and mobile (390x844) with zero console or CSP errors.',
    '- Validate all persisted telemetry server-side with strict Zod schemas, parameterized D1 SQL, and per-IP rate limits.',
    '- Verify restart, pause, and unmount cleanup (cancelAnimationFrame, event listeners, active media streams).',
  ];

  return {
    rawInput: cleaned,
    translatedSpec: header.join('\n'),
    tags: Array.from(tagSet).slice(0, 12),
    matchedTerms,
    engine: 'local-lexicon',
  };
}
