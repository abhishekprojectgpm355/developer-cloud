# PostgreSQL R5 Scanner Accounting Reconciliation Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A Final Evidence Reconciliation` | **Date (UTC):** `2026-11-29`  
**Target Implementation:** [`build-runtime-boundary.mjs`](file:///d:/developer-cloud/infrastructure/database/scripts/build-runtime-boundary.mjs) (`scanArtifactForSecrets`, lines 195–318)  
**Target Artifact:** `d:\developer-cloud\infrastructure\security\reports\r5-a-r5-runtime-boundary\`

---

## 1. Reconciled Metrics

| Metric | Historical / Physical | Scanner Reported | Exact Reconciliation |
| --- | --- | --- | --- |
| Physical files in artifact | `4,463` | — | `Get-ChildItem -Recurse -File` / non-junction `fs.readdirSync` |
| `filesInspected` | — | `8,915` | `4,452 × 2 + 11 = 8,915` (see §2) |
| `uniqueCanonicalFiles` | — | `8,915` | Case-sensitive `Set<string>` distinguishes `d:\...` from `D:\...` |
| Physical directories | `701` (+1 root = `702`) | — | Non-junction directory tree |
| `uniqueCanonicalDirs` | — | `1,125` | `702` (case-normalized) `+ 423` (re-entered under `D:\` vs `d:\`) `= 1,125` |
| Physical junctions/links | `319` | `internalLinks = 328` | `319 + 9` links in `packages/database/node_modules` traversed twice `= 328` |
| `externalLinks` | `0` | `0` | All 319 physical links resolve inside artifact root |
| `repeatedCompletedDirRefs` | — | `205` | Deduplicated within same drive-letter casing |
| `classifiedFalsePositives` | `1` physical `config.js` | `2` | Same physical file scanned under `D:\...` and `d:\...` |
| `actualSecretFindings` | `0` | `0` | Zero unexempted secret matches |
| `scannerErrors` | `0` | `0` | Zero filesystem or containment errors |

---

## 2. Root Cause of `8,915` Files & `1,125` Directories (Single Traversal + Windows Drive-Letter Case Divergence)

1. **Single traversal, global per-call sets:** `validateRuntimeArtifact` calls `scanArtifactForSecrets(realRoot)` **once** (line 347). Both `visitedDirs` and `uniqueCanonicalFiles` are initialized fresh per `scanArtifactForSecrets` invocation (global across that single traversal, not across multiple invocations).
2. **Drive-letter case mismatch on Windows (`d:\` vs `D:\`):**
   - `resolveTrustedRoot('d:/developer-cloud/infrastructure/security/reports/r5-a-r5-runtime-boundary')` returns `realRoot` with a **lowercase** drive letter: `d:\developer-cloud\...`.
   - When `walk` traverses directly from `realRoot`, `check.realTarget` retains lowercase **`d:\...`**.
   - When `walk` encounters a Windows NTFS junction (such as `apps/api/node_modules/@cloud/database` or `apps/api/node_modules/@nestjs/common`), `fs.realpathSync()` resolves the NTFS junction reparse target with an **uppercase** drive letter: **`D:\developer-cloud\...`**.
3. **Case-sensitive `Set<string>` lookup:**
   - JavaScript `Set.prototype.has()` performs exact case-sensitive string comparison.
   - Therefore `D:\developer-cloud\...\packages\database` !== `d:\developer-cloud\...\packages\database`.
   - As a result, `visitedDirs` failed to deduplicate across drive-letter casing, causing `walk` to re-enter **423 directories** (`702 + 423 = 1,125` `uniqueCanonicalDirs`) and inspect **4,452 files twice** (all files inside `packages/database` and `node_modules/.pnpm`), while **11 root/`apps/api` files** not reachable via any junction were inspected once:
     $$4{,}452 \times 2 + 11 = 8{,}904 + 11 = 8{,}915$$
   - Because `uniqueCanonicalFiles` also uses a case-sensitive `Set<string>`, all `8,915` strings (`4,452` under `D:\` + `4,452` under `d:\` + `11` under `d:\`) were distinct strings, yielding `uniqueCanonicalFiles = 8,915` despite only `4,463` unique case-normalized physical files (`lowerCanonicalFiles = 4,463`).

---

## 3. Reconciliation of Both `config.js` False-Positive Records

Direct trace of `scanArtifactForSecrets` confirms the two `classifiedFalsePositives` entries are **two separate scans of the single physical file `packages/database/dist/config.js`**, NOT duplicated reporting of a single scan and NOT two distinct files:

1. **Scan 1 (via junction `apps/api/node_modules/@cloud/database`):**
   - `full` / `realTarget`: `D:\developer-cloud\infrastructure\security\reports\r5-a-r5-runtime-boundary\packages\database\dist\config.js`
   - `path.relative(realRoot, full)` on Windows normalizes drive letters case-insensitively and yields `relPath = "packages/database/dist/config.js"`.
   - Matched `SECRET-URL-01` (`postgresql://${encodedUser}:${encodedPassword}@`), SHA-256 `9F37EF993A9B96AAE08F262FF843154718146C7E8CE2C92507B65E1A10E9F004`, classified as false positive.
2. **Scan 2 (via direct filesystem walk under `realRoot/packages/database/dist`):**
   - `full` / `realTarget`: `d:\developer-cloud\infrastructure\security\reports\r5-a-r5-runtime-boundary\packages\database\dist\config.js`
   - `path.relative(realRoot, full)` again yields `relPath = "packages/database/dist/config.js"`.
   - Matched `SECRET-URL-01` (`postgresql://${encodedUser}:${encodedPassword}@`), same SHA-256, classified as false positive.

---

## 4. Scan Coverage Assessment

- **Did the scanner miss any files?** **No.** Case-normalized `lowerCanonicalFiles = 4,463` equals `100%` of the `4,463` physical files in `r5-a-r5-runtime-boundary/` (`0` missed files, `0` unexempted secret findings, `0` scanner errors).
- **Retained accounting defect:** `scanArtifactForSecrets` lacks canonical path case-normalization (e.g. `.toLowerCase()` on Windows) for `visitedDirs`, `activeDirs`, and `uniqueCanonicalFiles`. This causes ~2× redundant scanning on Windows NTFS junctions and inflated accounting counters (`8,915` vs `4,463`), though it does **not** weaken security coverage (no changes made during this read-only checkpoint).
