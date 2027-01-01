# 05 — Binary Pre-Launch Checklist

**Project:** XQC AI Arcade & Swarm Studio  
**Branch:** `feat/xqc-arcade-initial`  
**Date:** 2027-01-01  

- [x] Layer 1 docs created (`01-security-rules.md` through `06-appsec-prelaunch-audit.md`)
- [x] Dedicated non-production branch active (`feat/xqc-arcade-initial`)
- [x] Zero secret values echoed or committed
- [x] All unit & Worker API tests pass (`npm test` — 21/21 pass)
- [x] Production build passes with zero TypeScript errors (`npm run build` — 1.77s, 0 source maps, 0 external fonts)
- [x] `uvx semgrep` scan exits 0 with zero blocking findings (30 files / 152 rules, 0 findings)
- [x] `gitleaks` scan exits 0 (0 leaks found)
- [x] `npm audit --audit-level=high` exits 0 (0 vulnerabilities across all 132 packages after `vitest@^5.1.2` + `overrides.ws="8.23.4"`)
- [x] Localhost Red Team adversarial probes pass (`127.0.0.1:8788`: 5 security headers, 6 exposed-file probes 404, SQLi/XSS/spoofed score/unknown field/spoofed lap_ms 400, bad Origin 403, bad Content-Type 415, oversize 9KB 413, XFF-spoofed burst 429 + `Retry-After`)
- [x] Playwright Desktop (`1440×900`) & Mobile (`390×844`) QA pass with 0 console/CSP errors, 0 page errors, 0 overflow, and D1 persistence verified across reload
- [ ] GitHub Actions CI (`ci-blue-team-scan.yml`) passes green on PR/main *(pending push)*
- [ ] Live Cloudflare Workers + D1 health check, headers, and round-trip verified *(pending Cloudflare MCP sign-in / Wrangler auth)*
