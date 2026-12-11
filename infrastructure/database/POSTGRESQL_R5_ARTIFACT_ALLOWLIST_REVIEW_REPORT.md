# PostgreSQL R5 Artifact Allowlist Review Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R4` | **Date (UTC):** `2026-11-28` | **Status:** `REVIEWED (CORRECTION PROPOSED)`

## 1. Staged Artifact `dist/` Findings

- **Application `dist/` Files (`30` total):** `3` compiled test files were unintentionally included by recursive `Copy-Item dist`:
  - `apps/api/dist/tests/health.test.js`
  - `packages/database/dist/tests/config.test.js`
  - `packages/database/dist/tests/config.test.d.ts`
- **Secret-Scanner Matches (`ArtifactSecretHits=3`):**
  - `apps/api/dist/tests/health.test.js` (compiled test fixture)
  - `packages/database/dist/tests/config.test.js` (compiled test fixture)
  - `packages/database/dist/config.js` (URL redaction/sanitizer logic; harmless)
  - Zero `.env*` files and zero real credentials present.

## 2. Smallest Proposed Allowlist Correction (Not Executed in `R5-A-R4`)

- Update the future Linux/Windows artifact copy allowlist to exclude `dist/tests/**` (and `*.d.ts` if not needed at runtime) from `apps/api/dist` and `packages/database/dist`.
