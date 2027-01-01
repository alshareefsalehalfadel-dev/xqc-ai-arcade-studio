# 01 — Security Rules

**Project:** XQC AI Arcade & Swarm Studio  
**Branch:** `feat/xqc-arcade-initial`  
**Owner:** `alshareefsalehalfadel-dev`  
**Date:** 2027-01-01  

## 1. Server-Side Input Validation (OWASP)
- Every API write endpoint parses JSON only after enforcing byte-size limits (`<= 32 KB` on `POST /api/ghosts`, `<= 8 KB` on all other mutating routes; rejects oversized bodies with `413`).
- Every payload is validated with strict Zod `.strict()` schemas in `src/shared/validation.ts` (exact types, allowlisted enums, regex handle rules, max string lengths, per-game score sanity bounds, unknown keys rejected with `400`).

## 2. Sanitization & Output Encoding
- React JSX escapes all dynamic text automatically; zero `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `document.write`, `eval`, or `new Function`.
- Zero inline JSX `style={{...}}` attributes, enabling a strict `Content-Security-Policy` without `'unsafe-inline'` or `'unsafe-eval'`.
- All D1 queries use parameterized prepared statements (`env.DB.prepare(...).bind(...)`).

## 3. Secrets Vault Proof
- The app requires **zero runtime secrets** (no third-party API keys, no DB passwords, no payment credentials).
- D1 is accessed exclusively through the Cloudflare Workers `DB` binding.
- `.env*` and `.dev.vars*` are gitignored; `.env.example` contains variable names only.
- Automated secret scanning runs locally (`gitleaks` + `uvx semgrep --config p/secrets`) and in GitHub Actions (`.github/workflows/ci-blue-team-scan.yml` with Gitleaks + TruffleHog).

## 4. Brute-Force / Abuse Lockout Threshold
- No password login exists (`N/A` for wrong-password lockout).
- All write API routes enforce D1-backed atomic rate limiting (`rate_limits` table) keyed by SHA-256 hash of `CF-Connecting-IP` (never trusting spoofable `X-Forwarded-For` / `X-Real-IP`): **20 write requests per 60 seconds** per IP bucket (`429 Too Many Requests` + `Retry-After`).

## 5. Encryption Status
- **In transit:** Enforced HTTPS via Cloudflare edge + `Strict-Transport-Security: max-age=31536000; includeSubDomains; preload`.
- **At rest:** Cloudflare D1 managed encryption at rest.

## 6. Dependency & Security Update Owner & Cadence
- **Owner:** `alshareefsalehalfadel-dev`
- **Cadence:** Automated `npm audit --audit-level=high` + Semgrep + Gitleaks/TruffleHog run on every push and PR via `.github/workflows/ci-blue-team-scan.yml`. Manual monthly patch review; major/breaking upgrades require explicit approval before execution.
