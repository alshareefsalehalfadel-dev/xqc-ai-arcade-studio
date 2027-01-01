# Blue Team Production Defense Gate (Repo Rule Scaffold)

> **Installation:** Copy this file into your repository at `.agent/rules/blue-team-gate.md` or `.agents/rules/blue-team-gate.md` so every AI agent, contributor, and PR automatically enforces the Blue Team launch gate.

---

## Mandatory Pre-Flight Safety Rules (Every Audit, Edit & PR)

- **3-Line Project Orientation:** Before auditing or making broad changes, state in 3 lines: (1) what this repo is, (2) what stack it's built with, and (3) where user data is stored.
- **Branch & Production Isolation:** Work on a dedicated branch; never touch the live/deployed site or production data/credentials.
- **Zero Secret Echoing:** Never print the value of any API key, token, or password in chat/PR output — report only its key name/type and `file:line`.
- **Minimal Blast Radius:** Do not alter visual UI or unrelated app behavior unless a security fix requires it.
- **Explicit Approval Gates:** Always ask before **(a)** rewriting git history, **(b)** deleting unused packages/dead pages/orphaned API routes/test accounts, or **(c)** applying major/breaking dependency upgrades (`npm audit fix --force`).

## Mandatory Security, Production Defense & Legal-Compliance Gate

Before opening a PR, merging, deploying, or claiming any website, app, API, worker, or build task is "complete", "ready", or "safe to launch":

1. **Invoke `/blue-team-production-defense`** (or follow `C:\Users\ASUS\.gemini\config\skills\blue-team-production-defense\SKILL.md`) using the stack-aware router for this repository (`Static Site`, `Serverless / Cloudflare Workers + D1`, `Node / Next.js Full-Stack`, or `Docker / Kubernetes`).
2. **Ban Vague Answers:** Never accept or write `"we'll sort that out later"`, `"TBD"`, `"coming soon"`, `"probably fine"`, or `"browser validation handles it"`. Every control must be **built, tested, and backed by fresh evidence**.
3. **Layer 1 Foundations Required (Before Launch / First Real Client):**
   - `01-security-rules.md` — server-side validation on every field, sanitization/encoding, secrets vault proof, exact wrong-password brute-force lockout threshold, encryption status, and named patching owner + cadence (`npm audit` / stack equivalent; ask before major upgrades).
   - `02-login-rules.md` — maintained auth library/service preferred, individual accounts (zero shared logins), `HttpOnly`/`Secure`/`SameSite` cookies, server-enforced session expiration + server-side logout invalidation, least-privilege RBAC + cross-tenant IDOR protection, and permission change audit log.
   - `03-data-rules.md` — data minimization inventory, PCI/payment isolation (zero card numbers in DB), E2E encryption + exact DB region, tested client deletion SLA + named owner, and privacy-law matrix (GDPR, UK GDPR, LGPD, PIPEDA, Alberta PIPA, BC PIPA, Québec Law 25).
   - `04-threat-map.md` — risk-rated attack surface (Login, Contact forms, File uploads, Admin panel, API) + pen test schedule strictly enforcing: `Threat Map -> Pen Test -> Launch -> First Clients`.
   - `05-launch-checklist.md` — binary 100% PASS gate before any real client signs in.
   - `06-appsec-prelaunch-audit.md` — 18-point sequential AppSec pre-launch audit (fix-before-next-item ordering) + final 4-state evidence report.
4. **Layer 2 Production Defense (`modules/001`–`108`):** Implement and verify every applicable module for this repo's stack (marking skipped modules `N/A (justified)`). Never skip IDOR/BOLA (`102`), Security Headers (`103`), Password Hashing (`104`), Debug/Error Hygiene (`105`), Exposed Files/Source Maps (`106`), DB Hardening & RLS (`107`), Attack Surface Cleanup (`108`), SSRF, SQLi, XSS, CSRF, CORS, Secrets Management (`067`), IAM, Rate Limiting (`001` incl. AI/SMS/email/paid quotas), Timeouts, Idempotency, Backups, or Logging on internet-facing apps.
5. **Layer 3 Legal Compliance (`legal-compliance/01`–`06`):** If this PR touches signup/OAuth, web fonts, analytics/session replay, outbound email, subscription checkout, or user file uploads:
   - Work on a `compliance-fixes` branch (one issue per commit, user-approved diffs only).
   - Never invent legal copy, postal addresses, or agent details — use explicit `TODO` placeholders.
   - Flag all legal copy/policies/compliance flows for qualified lawyer review before live traffic.
6. **Mandatory Automated Scans (Fresh Output Required):**
   - If `/semgrep` or `semgrep/skills` is installed, invoke it; otherwise run **`uvx semgrep scan --config p/security-audit --config p/secrets --error .`**.
   - Run Trail of Bits attack-surface mapping and `/code-security` automatically **when installed**; otherwise complete `04-threat-map.md` + `06-appsec-prelaunch-audit.md` + Layers 1–3 alongside CI scanning.
   - Ensure `.github/workflows/ci-blue-team-scan.yml` passes on the PR commit with **0 secrets**, **0 blocking Semgrep findings**, and **0 unaddressed Critical/High dependency vulnerabilities**.
7. **Mandatory Audit Output Contract:**
   - Emit the evidence table: `Item | Status | Evidence (file:line or test output) | Change Made`.
   - Allowed statuses: `Clean`, `Fixed`, `Needs User Action`, `N/A`, **`Not Verified`**.
   - **Anti-Hallucination Rule:** Never mark an item `Clean` unless actually inspected or tested; mark uninspected items **`Not Verified`** and state what is missing.
   - Include a **Prioritized User Action List** (highest severity first, starting with any leaked keys to revoke/rotate) and end with **`Ready to Launch`** or **`Not Ready to Launch`** plus exact blocking reasons.
8. **Hard Block:** Do NOT mark a task complete, approve a release PR, or deploy if any applicable check above fails or lacks fresh verification evidence.

---

## PR Checklist (Copy Into Pull Request Description)

- [ ] 3-line project orientation completed on a dedicated non-production branch (zero secret values echoed)
- [ ] Server-side validation & parameterization verified for all new/modified inputs and DB queries
- [ ] Authn/authz & two-account tenant isolation (`102`) verified (zero IDOR, `HttpOnly`/`Secure`/`SameSite`, server-side logout)
- [ ] Rate limiting (`001`) verified on auth, forms, and AI/SMS/email/paid-quota endpoints
- [ ] All 5 security headers (`103`), debug/error hygiene (`105`), exposed files/sourcemaps (`106`), and DB/RLS (`107`) verified
- [ ] Semgrep (`uvx semgrep` or `/semgrep`), full git-history secrets scan (`067`), and dependency audit passed (`0` blocking issues; major upgrades approved by user)
- [ ] Applicable Layer 2 modules (`001`–`108`) & Layer 3 legal playbooks (`01`–`06`) checked (`N/A (justified)` where inapplicable)
- [ ] 4-state + `Not Verified` evidence table, Prioritized User Action List, and `Ready to Launch` / `Not Ready to Launch` verdict attached
