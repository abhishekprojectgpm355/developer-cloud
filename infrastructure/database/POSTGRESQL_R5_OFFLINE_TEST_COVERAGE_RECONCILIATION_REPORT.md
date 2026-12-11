# PostgreSQL R5 Offline Test Coverage Reconciliation Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R4` | **Date (UTC):** `2026-11-28` | **Status:** `RECONCILED (WITH COVERAGE GAPS)`

## 1. HTTP Helper Reconciliation (`1/1` vs `10/10`)

Inspected [test-http-health-helper.mjs](file:///d:/developer-cloud/infrastructure/database/scripts/test-http-health-helper.mjs):
- `node --test` reports `1/1` because all `10` numbered assertions (`#1` HTTP `200`, `#2` HTTP `503`, `#3` `Cache-Control: no-store`, `#4` `EMPTY_BODY`, `#5` `MALFORMED_JSON`, `#6` `UNEXPECTED_STATUS 404`, `#7` `TRANSPORT_ERROR (NETWORK`, `#8` `TRANSPORT_ERROR (TIMEOUT`, `#9` `typeof elapsedMs === 'number'`, `#10` clean server shutdown) execute inside a single `test('HTTP helper offline suite (10/10 cases)', ...)` block. Coverage of all `10` historical assertions is **PASS**.

## 2. `test-runtime-boundary.mjs` Coverage Mapping (`3/3` Tests)

| Required Control | Status | Evidence / Proposed Future Addition |
| --- | --- | --- |
| 1. Deterministic manifest generation | **PASS** | Test 1 (`assert.deepEqual(a, b)`) |
| 2. Runtime dependency version synchronization | **PASS** | Test 2 (`assert.deepEqual(rtApi/rtDb.dependencies, src)`) |
| 3. Migration tooling exclusion | **PASS** | Test 2 (`prisma`, `@cloud/database-migrations`, `devDependencies` undefined) |
| 4. Unexpected file rejection | **EVIDENCE GAP** | Not asserted in `test-runtime-boundary.mjs` (propose allowlist rejection test) |
| 5. Artifact path containment | **PASS** | Test 3 (`Output directory escapes root`) |
| 6. External dependency-link rejection | **EVIDENCE GAP** | Tested in `task-1946` (`CHILD_RESOLVE_PASS=TRUE`), not in `test-runtime-boundary.mjs` |
| 7. Missing required runtime asset rejection | **EVIDENCE GAP** | Tested in `task-1946`, not in `test-runtime-boundary.mjs` |
| 8. Secret exclusion | **EVIDENCE GAP** | Tested in `task-1946`, not in `test-runtime-boundary.mjs` |
