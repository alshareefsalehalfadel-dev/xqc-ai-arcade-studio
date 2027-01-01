# 04 — Threat Map (Phase 1 Red Team Architecture Model)

**Project:** XQC AI Arcade & Swarm Studio  
**Branch:** `feat/xqc-arcade-initial`  
**Date:** 2027-01-01  
**Mandatory Sequence:** `Threat Map -> Build & Harden -> Adversarial Re-Audit (Localhost) -> Remediation & QA -> Launch`

| ID | Asset / Route | Threat / Abuse Case | Risk | Planned Mitigation |
| --- | --- | --- | --- | --- |
| T1 | `POST /api/leaderboard`, `POST /api/ghosts` | Score/lap spoofing, oversized JSON payload, D1 storage exhaustion | High | Pre-parse byte-size caps (`8KB`/`32KB`), strict Zod `.strict()` schemas, per-game server-side sanity bounds, D1 `CHECK` constraints |
| T2 | All `/api/*` D1 routes | SQL injection via query params or body fields | Critical | 100% parameterized `env.DB.prepare(...).bind(...)`, strict enum validation for `game_slug` / `track_id` |
| T3 | Frontend DOM + API strings | Stored/reflected XSS via handles, swarm titles, or prompts | High | React auto-escaping, zero `dangerouslySetInnerHTML`/`innerHTML`/`eval`, strict `Content-Security-Policy` without `'unsafe-inline'` or `'unsafe-eval'`, handle regex |
| T4 | All write routes | Rate-limit bypass via spoofed `X-Forwarded-For` / `X-Real-IP` headers | High | Derive IP exclusively from `CF-Connecting-IP` (local fallback `127.0.0.1`), SHA-256 hash bucket in D1 `rate_limits`, `429` + `Retry-After` |
| T5 | Pong Master webcam | Privacy leak / lingering active camera LED | Medium | Opt-in button only, `audio: false`, 160x120 local Canvas diff, zero upload, `Permissions-Policy: camera=(self), microphone=()`, guaranteed `track.stop()` cleanup |
| T6 | `POST /api/translations` | SSRF or third-party secret exposure | Medium | Deterministic local lexicon engine with zero outbound fetches and zero user-supplied URLs or API keys |
| T7 | Static asset serving (`ASSETS`) | Fetching `/.env`, `/.git/HEAD`, `*.map`, `*.sql`, `*.db`, `wrangler.jsonc` | High | `build.sourcemap: false`, Worker `run_worker_first: true` explicit path blocker returning `404` |
| T8 | Cross-origin requests | CSRF / permissive CORS data write abuse | Medium | Explicit Origin allowlist (never `*` reflecting Origin), require `Content-Type: application/json` on mutating endpoints |
| T9 | Fonts & third-party assets | GDPR IP leak via Google Fonts CDN | Medium | Self-hosted `@fontsource/space-grotesk` + `@fontsource/jetbrains-mono` bundled locally |

## Pen Test Schedule
- **Owner:** Automated Red Team agent pass (Phase 3) against local preview `http://127.0.0.1:8787` ONLY.
- **Scope:** Header verification, exposed-file probes, SQLi/XSS/spoofed-score/oversized-body negative tests, spoofed `X-Forwarded-For` rate-limit bypass test, Semgrep, Gitleaks, `npm audit`, GitHub Actions audit, Playwright desktop + mobile smoke tests.
- **Hard Rule:** Zero unfixed Critical/High findings allowed before pushing/deploying.
