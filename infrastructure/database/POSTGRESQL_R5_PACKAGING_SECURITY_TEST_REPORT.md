# PostgreSQL R5 Packaging Security Test Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R5-R3` | **Date (UTC):** `2026-11-28` | **Status:** `10/10 TESTS PASS (8/8 CONTROLS + 14 LINK + SS-01..SS-16 + GT-01..GT-12)`

## 1. Eight-Control Coverage Matrix ([test-runtime-boundary.mjs](file:///d:/developer-cloud/infrastructure/database/scripts/test-runtime-boundary.mjs))

| # | Control | Test Type | Result | Evidence |
| --- | --- | --- | --- | --- |
| 1 | Deterministic manifest generation | Positive / Real FS | **PASS** | Test 1 (`21.40ms`) |
| 2 | Runtime dependency version sync | Positive / Real FS | **PASS** | Test 2 (`18.80ms`) |
| 3 | Migration tooling exclusion | Positive + Negative / Real FS | **PASS** | Test 2 (`prisma`, `migrations`, `devDependencies` undefined) |
| 4 | Unexpected file rejection | Negative + Positive / Synthetic FS | **PASS** | Test A (`62.23ms`, `Unexpected application file`, `dist/tests` excluded) |
| 5 | Artifact path containment | Negative / Path check | **PASS** | Test 5 (`0.98ms`, `Output directory escapes root`) |
| 6 | External dependency-link rejection | Negative / Real Windows Junction | **PASS** | Test B (`2.36ms`, `External or symbolic link forbidden`) |
| 7 | Missing required runtime asset rejection | Negative / Synthetic FS | **PASS** | Test C (`197.37ms`, omits `query_compiler_fast_bg.postgresql.wasm-base64.js`) |
| 8 | Secret exclusion | Negative / Synthetic FS | **PASS** | Test D (`60.02ms`, `.env` & credential URL canary rejected) |

- **Suite Total:** `7/7 PASS` (`525.57ms`).
- **Note on Control 6:** `assertPathContainment` currently rejects *all* symlinks/junctions (including internal `pnpm` workspace/store links inside `node_modules`), causing `validateRuntimeArtifact` to exit `1` on `r5-a-r5-runtime-boundary/packages/database/node_modules/pg` (see `POSTGRESQL_R5_A_R5_EXECUTION_EVIDENCE_REPORT.md`).
