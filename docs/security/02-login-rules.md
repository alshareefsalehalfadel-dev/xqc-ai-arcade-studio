# 02 — Login & Access Rules

**Project:** XQC AI Arcade & Swarm Studio  
**Branch:** `feat/xqc-arcade-initial`  
**Date:** 2027-01-01  

## Authentication Posture
- **Zero-account public arcade & studio:** This platform intentionally collects **no accounts, no emails, no passwords, no OAuth tokens, and no session cookies**.
- All routes are intentionally public arcade gameplay and non-PII telemetry submission guarded by strict Origin checks, JSON Content-Type validation, per-IP SHA-256 rate limiting, and server-side score sanity caps.

## Mapped Controls Status
- Password hashing (`Argon2id` / `bcrypt`): `N/A (justified — zero passwords stored or accepted)`
- Session cookies (`HttpOnly`/`Secure`/`SameSite`) & server-side logout: `N/A (justified — stateless, zero auth sessions)`
- Individual sign-ins & RBAC table: `N/A (justified — single public arcade tier; no admin mutation endpoints exposed)`
- IDOR / BOLA (`102`): `N/A (justified — public shared leaderboard/studio boards with zero private user-owned resources; PATCH /api/swarms/:id restricts updates strictly to status + lane task status transitions with UUID validation and rate limiting)`
