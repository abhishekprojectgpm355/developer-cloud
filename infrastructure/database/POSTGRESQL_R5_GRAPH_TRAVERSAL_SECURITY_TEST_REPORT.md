# R5-A-R5-R3 Graph Traversal Security Test Report

**Sprint:** 0.2.4.9  
**Checkpoint:** R5-A-R5-R3  
**Date:** 2026-11-28  
**Test file:** `infrastructure\database\scripts\test-runtime-boundary.mjs`  
**Suite:** `R5-A-R5-R3 graph traversal regression suite (GT-01 through GT-12)`  
**Result:** 12/12 PASS

---

## Test Results

| ID | Description | Expected | Actual | Status |
|---|---|---|---|---|
| GT-01 | Plain directory tree with no links — scan succeeds | `externalLinks=0, ancestorCyclesDetected=0, actualSecretFindings=0, filesInspected>0` | Matches | ✅ PASS |
| GT-02 | Two junctions to same canonical dir (DAG diamond, reflect-metadata pattern) — both accepted | `repeatedCompletedDirRefs≥1, ancestorCyclesDetected=0, externalLinks=0` | Matches | ✅ PASS |
| GT-03 | Shared canonical dir with synthetic secret — secret detected despite deduplication | Throws `SECRET-URL-01` | Throws | ✅ PASS |
| GT-04 | `uniqueCanonicalDirs` does not inflate with repeated logical visits | `repeatedCompletedDirRefs=3` (dir visited directly + 3 junctions) | `3` | ✅ PASS |
| GT-05 | True ancestor cycle (junction from child back to ancestor `node_modules`) | Throws `Circular link detected` | Throws | ✅ PASS |
| GT-06 | External junction still rejected after internal junctions already visited | Throws `escapes runtime boundary` | Throws | ✅ PASS |
| GT-07 | Broken junction (target does not exist) — fail-closed | Throws (any error) | Throws | ✅ PASS |
| GT-08 | FS resolution error on missing junction target — fail-closed | Throws (any error) | Throws | ✅ PASS |
| GT-09 | Mid-scan failure on external embedded link does NOT mark dir as fully visited | Throws `escapes runtime boundary` | Throws | ✅ PASS |
| GT-10 | Independent `scanArtifactForSecrets` calls start with fresh state | Both scans independent, `ancestorCyclesDetected=0` each | Matches | ✅ PASS |
| GT-11 | Alternate logical path to same canonical file cannot inherit `relPath`-scoped exception | Throws `SECRET-URL-01` for alternate path | Throws | ✅ PASS |
| GT-12 | `.env` file inside a repeated-reference directory still rejected | Throws `Forbidden environment file` | Throws | ✅ PASS |

---

## Key Behavioral Properties Verified

### DAG Diamond (GT-02, GT-03, GT-04)

The pnpm store deduplication pattern — multiple logical junctions pointing to one canonical directory — is correctly handled:
- First visit: directory scanned, added to `visitedDirs`
- Subsequent visits via junctions: `repeatedCompletedDirRefs` incremented, scan skipped (not an error)
- Secrets in the canonical dir are detected during the FIRST visit (GT-03)
- `uniqueCanonicalDirs` reflects distinct directories, not logical references (GT-04)

### True Cycle Detection (GT-05)

A junction that points back to an ancestor on the current recursion call stack (`activeDirs`) correctly throws `Circular link detected`. The existing R5-A-R5-R1 containment regression suite assertion-10 (ancestor cycle) continues to pass.

### Fail-Closed Guarantees (GT-06, GT-07, GT-08, GT-09)

- External junctions rejected after prior internal visits (GT-06): prior state does not weaken containment
- Broken junctions propagate errors (GT-07, GT-08): no silent failures
- Mid-scan failures: directory NOT marked complete in `visitedDirs` (GT-09), preserving integrity

### State Isolation (GT-10)

No cross-call contamination: `visitedDirs` and `activeDirs` are initialized fresh per `scanArtifactForSecrets` invocation.

### Exception Precision (GT-11)

The reviewed false-positive exception for `config.js` requires all four fields to match: `ruleId`, `relPath`, `fileSha256`, and `matchedExpression`. An alternate `relPath` cannot inherit the exception even if the file content and hash are identical.

### .env Rejection (GT-12)

The `.env` file name check fires on `entry.name` before any `visitedDirs` lookup, ensuring `.env` files inside repeated-reference (shared pnpm store) directories are still rejected.

---

## Cumulative Test Count

| Suite | Tests | Status |
|---|---|---|
| Deterministic manifest (1) | 1 | ✅ PASS |
| Dependency sync (2 & 3) | 1 | ✅ PASS |
| Path escaping (5) | 1 | ✅ PASS |
| File allowlist / dist exclusion (Test A) | 1 | ✅ PASS |
| External junction rejection (Test B) | 1 | ✅ PASS |
| Required asset verification (Test C) | 1 | ✅ PASS |
| Secret exclusion (Test D) | 1 | ✅ PASS |
| R5-A-R5-R1 containment regression (14 assertions) | 1 | ✅ PASS |
| R5-A-R5-R2 secret-scanner regression (SS-01..SS-16) | 1 | ✅ PASS |
| **R5-A-R5-R3 graph traversal regression (GT-01..GT-12)** | **1** | **✅ PASS** |
| **TOTAL** | **10/10** | **✅ ALL PASS** |
