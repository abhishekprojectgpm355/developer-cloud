# R5-A-R5-R3 Shared Dependency Traversal Recovery Report

**Sprint:** 0.2.4.9  
**Checkpoint:** R5-A-R5-R3  
**Date:** 2026-11-28  
**Status:** RESOLVED — `validateRuntimeArtifact` exit 0

---

## 1. Original Failure (task-2065)

**Command:** `validateRuntimeArtifact('d:/developer-cloud/infrastructure/security/reports/r5-a-r5-runtime-boundary')`  
**Exit code:** 1  
**Sanitized error:**

```
Error: Circular link detected:
  .../apps/api/node_modules/reflect-metadata
  -> .../node_modules/.pnpm/reflect-metadata@0.2.2/node_modules/reflect-metadata
```

**Preservation:** task-2065 failure preserved as historical record. No artifact was modified.

---

## 2. Root Cause Analysis

### 2.1 reflect-metadata link layout

The `r5-a-r5-runtime-boundary/` artifact contains the following pnpm junction structure for `reflect-metadata@0.2.2`:

| Logical path | Type | Canonical target |
|---|---|---|
| `apps/api/node_modules/reflect-metadata` | Junction | `.pnpm/reflect-metadata@0.2.2/node_modules/reflect-metadata` |
| `node_modules/.pnpm/@nestjs+common@11.1.18_.../node_modules/reflect-metadata` | Junction | `.pnpm/reflect-metadata@0.2.2/node_modules/reflect-metadata` |
| `node_modules/.pnpm/@nestjs+core@11.1.18_...fd0133f3.../node_modules/reflect-metadata` | Junction | `.pnpm/reflect-metadata@0.2.2/node_modules/reflect-metadata` |
| `node_modules/.pnpm/node_modules/reflect-metadata` | Junction | `.pnpm/reflect-metadata@0.2.2/node_modules/reflect-metadata` |
| `node_modules/.pnpm/reflect-metadata@0.2.2/node_modules/reflect-metadata` | Real directory | *(canonical store)* |

All 4 junctions resolve to the **same canonical directory inside the artifact** (`InsideArtifact=true`). This is a standard pnpm DAG diamond dependency — not a cycle.

### 2.2 Defective traversal logic (pre-fix)

`scanArtifactForSecrets` used a **single** `visitedDirs` Set for two distinct purposes:

1. **DAG deduplication** — skip re-scanning canonical directories already fully processed.
2. **Cycle detection** — detect ancestor directories on the current recursion call stack.

Conflating these two purposes caused the bug:

```javascript
// BEFORE (defective):
if (visitedDirs.has(check.realTarget)) {
  if (check.isLink) {
    throw new Error(`Circular link detected: ...`);  // ← WRONG for shared pnpm store refs
  }
  continue;
}
visitedDirs.add(check.realTarget);
walk(check.realTarget, isNm);
```

When the second junction to `reflect-metadata@0.2.2/...` was encountered, `visitedDirs` already contained the canonical path (from the first junction visit), so the code threw `Circular link detected`. The canonical dir is a **shared reference** (DAG), not an ancestor of the current stack frame.

---

## 3. Correction Applied

**File modified:** `d:\developer-cloud\infrastructure\database\scripts\build-runtime-boundary.mjs`  
**Change:** Separated `visitedDirs` from `activeDirs` within `scanArtifactForSecrets`.

```javascript
// AFTER (corrected):
const visitedDirs = new Set([realRoot]);  // fully-scanned canonical dirs (DAG dedup)
const activeDirs = new Set([realRoot]);   // canonical dirs on current call stack (cycle detection)

// In walk():
if (activeDirs.has(check.realTarget)) {
  // Target is an ancestor of the current frame → true cycle
  ancestorCyclesDetected += 1;
  throw new Error(`Circular link detected: ${full} -> ${check.realTarget}`);
}
if (visitedDirs.has(check.realTarget)) {
  // Target was already fully scanned in a prior DAG branch → skip, NOT an error
  repeatedCompletedDirRefs += 1;
  continue;
}
activeDirs.add(check.realTarget);
try {
  walk(check.realTarget, isNm);
} finally {
  activeDirs.delete(check.realTarget);  // always remove from stack on exit
}
visitedDirs.add(check.realTarget);      // mark complete only after success
```

### 3.1 Semantic guarantees preserved

| Property | Mechanism |
|---|---|
| Path containment checked for EVERY entry | `assertPathContainment` called before any visited-set check |
| True ancestor cycles still detected | `activeDirs` contains current call stack |
| Shared pnpm store refs accepted | `visitedDirs` check → `repeatedCompletedDirRefs += 1; continue` |
| Fail-closed on mid-scan error | `try/finally` removes from `activeDirs`; dir NOT added to `visitedDirs` |
| Fresh state between calls | Both sets initialized inside `scanArtifactForSecrets` per call |
| Exception exception cannot alias to alternate relPath | relPath must match exactly per FP exception entry |

### 3.2 Return value additions

The corrected function returns additional diagnostic fields:

| Field | Description |
|---|---|
| `logicalDirRefs` | Total directory entries traversed (including repeated) |
| `uniqueCanonicalDirs` | Distinct canonical directories fully scanned |
| `repeatedCompletedDirRefs` | Shared-ref skips (DAG dedup, non-error) |
| `ancestorCyclesDetected` | True ancestor cycles detected (error thrown) |
| `logicalFileRefs` | Total file entries traversed |

---

## 4. Limitations

- Does not protect against **concurrent filesystem mutation** during scan; the `visitedDirs` / `activeDirs` sets reflect a point-in-time snapshot.
- Does not detect cycles through **non-junction hard links** (Windows hard links to directories are blocked by NTFS; not applicable here).
- `assertPathContainment` uses `fs.realpathSync` which follows the full junction chain; a junction replaced after the containment check but before the recursive scan would not be re-verified.

---

## 5. Post-Fix Validation

| Check | Result |
|---|---|
| `validateRuntimeArtifact` exit code | `0` |
| `actualSecretFindings` | `0` |
| `scannerErrors` | `0` |
| `externalLinks` | `0` |
| `ancestorCyclesDetected` | `0` |
| `repeatedCompletedDirRefs` | `205` |
| `uniqueCanonicalDirs` | `1,125` |
| `internalLinks` | `328` |
| `classifiedFalsePositives` | `2` (both: `config.js / SECRET-URL-01` — template literal, reviewed) |
| `filesInspected` | `8,915` |
