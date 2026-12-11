# PostgreSQL R5 Final Windows Artifact Verification Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R5-R3` | **Date (UTC):** `2026-11-28` | **Status:** `PASS — R5-A WINDOWS PACKAGING VALIDATED`

- **Preserved Artifact:** `infrastructure/security/reports/r5-a-r5-runtime-boundary/` (`4,463` files, `87,803,821` bytes, `121` installed packages, `AppDistTestHits=0`, `R5LockSHA256=446A4599...`).
- **`validateRuntimeArtifact` (R5-A-R5-R2 failure `task-2065` — preserved):** `scanArtifactForSecrets` incorrectly treated shared pnpm store junctions to `reflect-metadata@0.2.2` as circular links due to conflation of `visitedDirs` (DAG dedup) with `activeDirs` (cycle detection).
- **`validateRuntimeArtifact` (R5-A-R5-R3 — PASS):** Separated `visitedDirs` from `activeDirs`; `exit 0`; `actualSecretFindings=0`; `scannerErrors=0`; `externalLinks=0`; `ancestorCyclesDetected=0`; `repeatedCompletedDirRefs=205`; `classifiedFalsePositives=2` (both `config.js / SECRET-URL-01` template literal, reviewed).
- **Child-Process Module Resolution:** `CHILD_RESOLVE_PASS=TRUE | Count=6/6` — all 6 runtime module paths resolve inside artifact boundary.
- **Test Suite:** `10/10 PASS` (GT-01..GT-12 graph traversal regression added).
- **121-Package License Inventory:** Unchanged (`MIT: 101`, `MIT-text: 2` [`busboy@1.6.0`, `streamsearch@1.1.0`], `Apache-2.0: 7`, `ISC: 7`, `BSD-3-Clause: 2`, `0BSD: 2`; `HasEPL20=False`).
- **Remaining Gaps:** `SEC-AC31 FAIL`; `SEC-AC32/SEC-AC23/SEC-AC24/SEC-AC43/TRIXIE-RT17/R3-AC21 EVIDENCE GAP`; Linux packaging approval pending.
