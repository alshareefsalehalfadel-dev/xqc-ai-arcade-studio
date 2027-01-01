# 03 — Data Rules & Privacy Inventory

**Project:** XQC AI Arcade & Swarm Studio  
**Branch:** `feat/xqc-arcade-initial`  
**Date:** 2027-01-01  

## Data Minimization Inventory (Cloudflare D1 `xqc-arcade-db`)
| Table | Data Stored | PII? | Retention / Limits |
| --- | --- | --- | --- |
| `leaderboard_scores` | `game_slug`, `player_handle` (public alias), `score`, `metadata_json`, `created_at` | No (public gamer handle only) | Capped sizes via CHECK constraints |
| `ghost_runs` | `track_id`, `player_handle`, `lap_ms`, `path_json` (`<= 180` points), `created_at` | No | `path_json <= 28 KB` |
| `swarm_sessions` | `id`, `title`, `preset`, `lanes_json`, `status`, `created_at` | No | `lanes_json <= 16 KB` |
| `prompt_translations` | `id`, `raw_input`, `translated_spec`, `tags_json`, `created_at` | No | `raw_input <= 1200 chars` |
| `rate_limits` | SHA-256 hash of `CF-Connecting-IP` (never raw IP), `window_start`, `request_count` | Pseudonymized hash only | Ephemeral fixed-window counters |

## Local Device Media (Zero Upload)
- **Pong Master webcam mode:** Uses `navigator.mediaDevices.getUserMedia({ video: { width: 160, height: 120 }, audio: false })` strictly on-device in Canvas memory for frame-difference paddle tracking. **Zero frames, images, or video streams ever leave the browser.** All tracks stop immediately on pause, mode switch, game exit, or component unmount.

## PCI / Payment Isolation
- `N/A (justified — zero payments, subscriptions, or checkout flows; no card numbers ever collected)`.

## Encryption & Hosting Region
- Cloudflare D1 managed encryption at rest and TLS in transit (region managed by Cloudflare D1 automatic placement near user account default).

## Offboarding / Deletion SLA
- Owner: `alshareefsalehalfadel-dev`. Requests to remove any public handle entry can be executed via Cloudflare D1 CLI/Console within 72 hours.

## Privacy-Law Matrix (Layer 3 Playbooks `01`–`06`)
- `01-coppa-age-gate`: `N/A (justified — no signup, email, or PII collection)`
- `02-gdpr-google-fonts`: **Implemented** — `@fontsource/space-grotesk` and `@fontsource/jetbrains-mono` self-hosted in `dist/client/assets/`; zero requests to `fonts.googleapis.com` or `fonts.gstatic.com`.
- `03-cipa-session-replay`: `N/A (justified — zero analytics, cookies, or session replay scripts)`
- `04-can-spam-emails`: `N/A (justified — zero outbound emails)`
- `05-california-arl-checkout`: `N/A (justified — zero subscriptions or checkout)`
- `06-dmca-user-uploads`: `N/A (justified — zero file/image/video uploads)`
- **Lawyer-review note:** If accounts, outbound emails, ads, payments, or file uploads are added later, run Layer 3 playbooks `01`–`06` and obtain qualified legal review prior to launch.
