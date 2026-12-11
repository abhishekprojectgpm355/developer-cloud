# PostgreSQL R5-A-R5 Execution Evidence Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R5` | **Date (UTC):** `2026-11-28` | **Status:** `HOLD AT VALIDATE_ARTIFACT (EXIT 1)`

## 1. Historical Failure & Registry Reconciliation (`R5-A-R5` §3)

- **Failed `R5-A-R4` Command:** `step_index: 1981` (`2026-11-28T12:27:20Z` – `12:27:26Z`), `extract 121-package license table and lockfile diff`, `exit 1`.
  - **Sanitized Error:** `Join-Path : A positional parameter cannot be found that accepts argument 'package.json'`
  - **Root Cause:** PowerShell 5.1 `Join-Path` only accepts 2 positional path arguments.
  - **Corrective Action & Procedural Deviation:** Fixed with nested `Join-Path` in the immediate next turn (`exit 0`, `TotalRows=121`); inline retry without stopping for approval was a procedural deviation.
- **`task-1946` Registry Access:** `pnpm install --frozen-lockfile --prod --prefer-offline` (`reused 119, downloaded 2` = `@types/node@26.6.11` and `undici-types@8.9.0`, since `--prefer-offline` falls back to registry on cache miss); `pnpm audit` (`DevAuditExit=0`, `DevProdAuditExit=0`, `RuntimeProdAuditExit=0`) was authorized registry access.

## 2. `R5-A-R5` Execution Ledger

- **`test-runtime-boundary.mjs`:** `7/7 PASS` (`525.57ms`).
- **`build-runtime-boundary.mjs --stage-dist`:** `exit 0` (`DIST_COPIED=27 | DIST_EXCLUDED=3`).
- **`pnpm install --frozen-lockfile --prod --offline`:** `exit 0` (`3.2s`, `reused 121, downloaded 0`, `R5RuntimeLockSHA256=446A4599...`).
- **`validateRuntimeArtifact` (Failure — Stopped Immediately):** `exit 1`:
  - `Error: External or symbolic link forbidden: d:\developer-cloud\infrastructure\security\reports\r5-a-r5-runtime-boundary\packages\database\node_modules\pg`
  - **Root Cause:** `assertPathContainment` rejected *all* symlinks/junctions instead of allowing internal `pnpm` symlinks whose `fs.realpathSync` resolves strictly inside `realRoot` (`r5-a-r5-runtime-boundary`).
  - **Smallest Proposed Correction (Awaiting Approval):** Update `assertPathContainment` to verify `fs.realpathSync(targetPath)` stays strictly inside `realRoot` (rejecting any symlink/junction whose `realpathSync` target escapes `realRoot`, while permitting internal `pnpm` links inside `node_modules`).
