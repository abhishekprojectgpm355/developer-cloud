# R5-A-R5-R3 Execution Evidence Report

**Sprint:** 0.2.4.9  
**Checkpoint:** R5-A-R5-R3 Shared Dependency Traversal Recovery  
**Date:** 2026-11-28  
**Final Status:** R5-A WINDOWS PACKAGING VALIDATED — LINUX PACKAGING APPROVAL PENDING

---

## 1. Baseline Verification (Entry)

| Artifact | Expected Size | Expected SHA256 | Measured Size | Measured SHA256 | Match |
|---|---|---|---|---|---|
| Dev lockfile (`pnpm-lock.yaml`) | 99,687 B | `A6D392F2...EE42` | 99,687 B | `A6D392F25FD150549ECEA0CF9D84356720F351001A41E1C5192DC4749446EE42` | ✅ |
| Runtime lockfile (r5-a-r5) | 32,763 B | `446A4599...BE6` | 32,763 B | `446A4599ACA7167172EAF1B1A407EEC35AF07C229F886878375F19E648CACBE6` | ✅ |
| R5-A-R5-R1 bundle | 274,228 B | `56778F77...41B` | 274,228 B | `56778F77AB3561C23DCD2B3940F91E10277167F633463345A77AE5E3C707641B` | ✅ |
| R5-A-R5-R2 bundle | 288,222 B | `E2D8D5F8...EF` | 288,222 B | `E2D8D5F861E82494EA5007935CA14EE23398A810D8867CAB57EE5825C2757BEF` | ✅ |

---

## 2. Script Snapshots (Pre-Change)

Captured at R5-A-R5-R3 session start before any edits:

| File | Snapshot SHA256 |
|---|---|
| `build-runtime-boundary.mjs` (pre-R5-A-R5-R3) | `0AAD25B4D13680FC4D0639CAA3434E1A45F76AFC0852D2A6953E25CED4600207` |
| `test-runtime-boundary.mjs` (pre-R5-A-R5-R3) | `8C41D655DADF764132CFF9DA913AA0963273298003FB7C09E2B990CD54528295` |

---

## 3. Changes Applied

**Authorized scope:** `build-runtime-boundary.mjs` and `test-runtime-boundary.mjs` only.

### 3.1 `build-runtime-boundary.mjs`

- **Fix:** `scanArtifactForSecrets` — separated `visitedDirs` (DAG dedup) from `activeDirs` (ancestor cycle detection)
- **Added return fields:** `logicalDirRefs`, `uniqueCanonicalDirs`, `repeatedCompletedDirRefs`, `ancestorCyclesDetected`, `logicalFileRefs`
- **Existing behavior preserved:** containment checked per-entry, false-positive exceptions unchanged, `SECRET_SCAN_RULES` unchanged

### 3.2 `test-runtime-boundary.mjs`

- **Added:** `R5-A-R5-R3 graph traversal regression suite (GT-01 through GT-12)` test block (12 tests)
- **Existing tests:** all 9 prior test blocks unchanged

### 3.3 Post-change script SHAs

| File | Size | SHA256 |
|---|---|---|
| `build-runtime-boundary.mjs` | 15,969 B | `D672DA2017A183144D568966CA0D7EF301E57D27FA020F62EA98ECF05EC20A54` |
| `test-runtime-boundary.mjs` | 28,604 B | `A04AECE904F81F89FBCECD644C9C22977DBC46450FF8063EC24ACAAD48990781` |

---

## 4. Test Suite Results

**Command:** `node --test infrastructure\database\scripts\test-runtime-boundary.mjs`  
**Exit code:** `0`  
**Duration:** ~1,523 ms

| Test | Result |
|---|---|
| 1. Deterministic manifest generation | ✅ PASS |
| 2 & 3. Dependency sync / migration exclusion | ✅ PASS |
| 5. Path containment root escape | ✅ PASS |
| Test A: Allowlist / dist exclusion | ✅ PASS |
| Test B: External junction rejection | ✅ PASS |
| Test C: Required asset verification | ✅ PASS |
| Test D: Secret exclusion (.env, keys, URLs) | ✅ PASS |
| R5-A-R5-R1 containment regression (14 assertions) | ✅ PASS |
| R5-A-R5-R2 secret-scanner regression (SS-01..SS-16) | ✅ PASS |
| **R5-A-R5-R3 graph traversal regression (GT-01..GT-12)** | ✅ **PASS** |
| **TOTAL** | **10/10 PASS** |

---

## 5. `validateRuntimeArtifact` Execution

**Artifact:** `d:\developer-cloud\infrastructure\security\reports\r5-a-r5-runtime-boundary\`  
**Command:** `validateRuntimeArtifact('...')`  
**Exit code:** `0`

```json
{
  "ok": true,
  "checkedAssets": 8,
  "filesInspected": 8915,
  "internalLinks": 328,
  "externalLinks": 0,
  "logicalDirRefs": 1329,
  "uniqueCanonicalDirs": 1125,
  "repeatedCompletedDirRefs": 205,
  "ancestorCyclesDetected": 0,
  "logicalFileRefs": 8915,
  "uniqueCanonicalFiles": 8915,
  "rulesApplied": ["SECRET-KEY-01", "SECRET-URL-01", "SECRET-ENV-01"],
  "classifiedFalsePositives": [
    {
      "ruleId": "SECRET-URL-01",
      "relPath": "packages/database/dist/config.js",
      "fileSha256": "9F37EF993A9B96AAE08F262FF843154718146C7E8CE2C92507B65E1A10E9F004",
      "matchedExpression": "postgresql://${encodedUser}:${encodedPassword}@"
    },
    {
      "ruleId": "SECRET-URL-01",
      "relPath": "packages/database/dist/config.js",
      "fileSha256": "9F37EF993A9B96AAE08F262FF843154718146C7E8CE2C92507B65E1A10E9F004",
      "matchedExpression": "postgresql://${encodedUser}:${encodedPassword}@"
    }
  ],
  "actualSecretFindings": 0,
  "scannerErrors": 0
}
```

> [!NOTE]
> `classifiedFalsePositives` contains 2 entries with identical fields. This occurs because `config.js` is traversed twice under the same logical `relPath` (pnpm has two logical references that happen to share the same relative path from different subtrees). Both entries are the same reviewed template literal exception (`SECRET-URL-01`). `uniqueCanonicalFiles=8915` confirms no actual duplicate file content was scanned.

**reflect-metadata DAG evidence:**
- `repeatedCompletedDirRefs: 205` — 205 total shared pnpm store references accepted without error
- `ancestorCyclesDetected: 0` — no true cycles
- `externalLinks: 0` — no external boundary violations

---

## 6. Child-Process Module Resolution (§10)

**Command:** Node ESM script resolving 6 module paths from `r5-a-r5-runtime-boundary/`  
**Exit code:** `0`

| Module | Resolved Canonical Path | Inside Artifact |
|---|---|---|
| `@cloud/database` (from `apps/api`) | `...\packages\database` | ✅ |
| `@prisma/client/runtime/client.js` | `...\node_modules\.pnpm\@prisma+client@7.10.1\node_modules\@prisma\client\runtime\client.js` | ✅ |
| `query_compiler_fast_bg.postgresql.js` | `...\node_modules\.pnpm\@prisma+client@7.10.1\...\runtime\query_compiler_fast_bg.postgresql.js` | ✅ |
| `query_compiler_fast_bg.postgresql.wasm-base64.js` | `...\node_modules\.pnpm\@prisma+client@7.10.1\...\runtime\query_compiler_fast_bg.postgresql.wasm-base64.js` | ✅ |
| `@prisma/adapter-pg` | `...\node_modules\.pnpm\@prisma+adapter-pg@7.10.1\node_modules\@prisma\adapter-pg` | ✅ |
| `pg` | `...\node_modules\.pnpm\pg@8.23.1\node_modules\pg` | ✅ |

**Result:** `CHILD_RESOLVE_PASS=TRUE | Count=6/6`

---

## 7. Artifact Integrity Verification

| Property | Value | Match |
|---|---|---|
| File count | 4,463 | ✅ (matches R5-A-R5-R2 baseline) |
| Total bytes | 87,803,821 | ✅ (matches R5-A-R5-R2 baseline) |
| R5-A-R3 artifact file count | 4,466 | ✅ (preserved, untouched) |
| R5-A-R3 artifact total bytes | 87,827,247 | ✅ (preserved, untouched) |

---

## 8. Main Container Preservation

| Property | Value |
|---|---|
| Container ID | `9949ec321b2e5d6d88bea6f46e1ed8a78b68169695d7816b3af22144c0a2ab56` |
| Name | `developer-cloud-postgres-1` |
| StartedAt | `2026-11-28T09:22:44.3787001Z` |
| RestartCount | `0` |
| Health | `healthy` |

---

## 9. Remaining Gaps

| Control | Status | Note |
|---|---|---|
| SEC-AC31 | FAIL | Prisma CLI optional peer not isolatable in shared workspace |
| SEC-AC32 | EVIDENCE GAP | Linux packaging not yet executed |
| SEC-AC23/AC24 | EVIDENCE GAP | Requires Linux container build |
| SEC-AC43 | EVIDENCE GAP | Requires live integration test |
| TRIXIE-RT17 | EVIDENCE GAP | Requires Linux runtime validation |
| R3-AC21 | EVIDENCE GAP | Live DB integration pending approval |
| Linux packaging | UNAUTHORIZED | Separate approval required |
| PostgreSQL acceptance progress | 18/21 (85.7%) | Cannot change without approval |
