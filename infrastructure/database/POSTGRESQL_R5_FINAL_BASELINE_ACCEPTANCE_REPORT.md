# PostgreSQL R5 Final Baseline Acceptance Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A Final Baseline Closure` | **Date (UTC):** `2026-11-29`  
**Final Status:** **`R5-A FINAL BASELINE VALIDATED — LINUX PACKAGING APPROVAL PENDING`**  
**Accepted PostgreSQL Progress:** `18/21 (85.7%)` *(unchanged)*

---

## 1. Sequential Validation Results

1. **Regression Suite (`test-runtime-boundary.mjs`):** `11/11 PASS` (`1,738.4978ms`, exit `0`) — includes strengthened `GT-04` (`uniqueCanonicalDirs=23`) and `CI-01`..`CI-10`.
2. **Existing Artifact Validation (`validateRuntimeArtifact` on `r5-a-r5-runtime-boundary/`):** `exit 0`, `ok: true`:
   - Physical regular files: `4,463` | Logical file references: `4,463` | Unique canonical files: `4,463`
   - Physical links: `319` | Logical link inspections: `319`
   - Unique canonical directories: `702` | Repeated completed directory references: `319`
   - External links: `0` | Broken links: `0` | Actual ancestor cycles: `0`
   - Classified false positives: `1` (`packages/database/dist/config.js`, `SECRET-URL-01`, `9F37EF99...`)
   - Actual secret findings: `0` | Scanner errors: `0`
3. **Child-Process Resolution (`NODE_PATH` cleared):** `CHILD_RESOLVE_PASS=TRUE | Count=6/6` (all 6 modules resolved inside `r5-a-r5-runtime-boundary/`).
4. **Content Integrity Before/After Validation:**
   - Before SHA-256: `F5A73E3F437CF2A4D94613EEA7590FFC9DBA8CCDBAD5BCAE0F9400E0DA35F479`
   - After SHA-256: `F5A73E3F437CF2A4D94613EEA7590FFC9DBA8CCDBAD5BCAE0F9400E0DA35F479`
   - Match: **EXACT MATCH** (`0` added/removed/modified files or links).

---

## 2. Preserved Baselines & Dependency Decisions

- **Dev lockfile (`pnpm-lock.yaml`):** `99,687` B, `SHA256=A6D392F25FD150549ECEA0CF9D84356720F351001A41E1C5192DC4749446EE42`
- **Runtime lockfile (`r5-a-r5-runtime-boundary/pnpm-lock.yaml`):** `32,763` B, `SHA256=446A4599ACA7167172EAF1B1A407EEC35AF07C229F886878375F19E648CACBE6`
- **R5-A-R5-R3 bundle:** `564,292` B, `SHA256=0C22FDE8D6DB06AB2F3408E3855D56D17833BD7DB71CD5164D4A2DF113008EE1`
- **Final reconciliation bundle:** `314,744` B, `SHA256=9F6ABDD129BAE7A2E42978E151E38D307A2CADE89F7400EE99197019239808D2`
- **Historical metadata fingerprint:** `EF99EE13DF75E254AC75850DB191FA2361E95215C47395385D0C6F3BBB06C8DD`
- **Dependency decisions:** Preserved (`@types/node@26.6.11` & `undici-types@8.9.0` runtime type-only exceptions, `@types/node@24.19.4` dev compilation, `121`-package Windows license inventory).

---

## 3. Retained Gaps & Boundaries

- **Historical gaps retained:** Historical file-content integrity and historical dependency-link integrity (pre-final-baseline) remain unverified.
- **Control gaps retained:** `SEC-AC31` (`FAIL` pending actual Linux artifact verification), `SEC-AC32`, `SEC-AC23`, `SEC-AC24`, `SEC-AC43`, `TRIXIE-RT17`, `R3-AC21` (`EVIDENCE GAP`).
- **Unauthorized:** Linux packaging, Main upgrade, and production deployment remain unauthorized.
