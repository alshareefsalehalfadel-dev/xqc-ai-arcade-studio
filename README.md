# XQC AI Arcade & Swarm Studio

Browser-native arcade platform and multi-agent game-dev workflow studio built on Vite, React 19, TypeScript, Hono, and Cloudflare Workers + D1.

## Included Modules

### Playable Game Suite (HTML5 Canvas, 60fps, keyboard + mouse + touch)
1. **Western Rob Run** — Top-down heist extraction arena with 3 weapon loadouts, loot bags, sheriff patrols, and extraction timer.
2. **Pong Master** — 2.5D perspective ping-pong with opt-in local-only webcam motion tracking (`getUserMedia` + client-side Canvas diff, zero video upload) and instant mouse/keyboard/touch fallback.
3. **Hank (CCTV Horror)** — 6-feed procedural security camera monitor where you spot anomalies, seal doors, and manage power from 12:00 AM to 6:00 AM.
4. **Asmon TD** — Wave-based tower defense with 4 tower types, 3 upgrade tiers, boss waves, and speed toggle.
5. **Ridge Rush** — Drift kart time trial across 2 tracks with 4 checkpoints, 3-tier drift boosts, and persistent D1 best-lap ghost playback.

### Swarm & Prompt Studio
- **Agent Swarm Orchestrator Board** — Breaks game concepts into 4 parallel workstream lanes (`Map`, `Gameplay`, `Visuals`, `QA`) under `Swarm`, `Zerg`, or `Megacook` presets, persisted to D1.
- **Casual-to-Technical Prompt Translator** — Deterministic local lexicon converting casual game-dev phrasing into concrete engineering specs (optional Cloudflare Workers AI binding), persisted to D1.

## Local Development

```powershell
npm install
node .\node_modules\wrangler\bin\wrangler.js d1 migrations apply xqc-arcade-db --local
npm run build
node .\node_modules\wrangler\bin\wrangler.js dev --port 8787 --local
```

## Testing & Verification

```powershell
npm test
npm run build
```

## Security Controls
See `docs/security/` for the Layer 1 security rules, threat map, data inventory, and 18-point AppSec pre-launch audit. CI security scanning runs via `.github/workflows/ci-blue-team-scan.yml`.
