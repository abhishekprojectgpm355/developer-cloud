# PostgreSQL R5 Final Windows Evidence Closure Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A Final Evidence Reconciliation` | **Date (UTC):** `2026-11-29`  
**Status:** `R5-A WINDOWS EVIDENCE RECONCILED — LINUX PACKAGING APPROVAL PENDING`  
**Accepted PostgreSQL Progress:** `18/21 (85.7%)` *(unchanged)*

---

## 1. Executive Summary

All open questions from `R5-A-R5-R3` have been reconciled using read-only inspection without modifying any scripts, tests, application source, or staged artifacts:

1. **Artifact Integrity (`EF99EE13...`):** Exact original R5-A-R5-R2 manifest command recovered from `transcript.jsonl` (`step_index: 2068`) and re-executed against `r5-a-r5-runtime-boundary/`, reproducing **`EF99EE13DF75E254AC75850DB191FA2361E95215C47395385D0C6F3BBB06C8DD`** bit-for-bit (`4,463` files, `87,803,821` bytes). The divergent R5-A-R5-R3 hash (`34CB93DAE72AE195B11BFBF22F64E35F0FF58BAA275A8EF3CB75362A71161F44`) was caused by two extra spaces before `|` and an omitted trailing `\n`. Per-file content-hash & historical link-manifest gaps are retained ([POSTGRESQL_R5_ARTIFACT_INTEGRITY_RECONCILIATION_REPORT.md](file:///d:/developer-cloud/infrastructure/database/POSTGRESQL_R5_ARTIFACT_INTEGRITY_RECONCILIATION_REPORT.md)).
2. **Dependency-Link Manifest:** Deterministic read-only inventory of all `319` physical links (`0` external, `0` broken) produced and reconciled with the `328` traversed links (`319 + 9` double-traversed links in `packages/database/node_modules`) ([POSTGRESQL_R5_DEPENDENCY_LINK_MANIFEST.md](file:///d:/developer-cloud/infrastructure/database/POSTGRESQL_R5_DEPENDENCY_LINK_MANIFEST.md)).
3. **Scanner Accounting:** `filesInspected=8,915`, `uniqueCanonicalFiles=8,915`, `uniqueCanonicalDirs=1,125`, and `classifiedFalsePositives=2` (`config.js`) are 100% explained by Windows drive-letter case divergence (`d:\` from `resolveTrustedRoot` vs `D:\` from `fs.realpathSync` on NTFS junctions) in case-sensitive `Set<string>` collections (`4,452 × 2 + 11 = 8,915`). All `4,463` physical files were scanned (`0` missed, `0` actual secrets) ([POSTGRESQL_R5_SCANNER_ACCOUNTING_RECONCILIATION_REPORT.md](file:///d:/developer-cloud/infrastructure/database/POSTGRESQL_R5_SCANNER_ACCOUNTING_RECONCILIATION_REPORT.md)).
4. **Execution Discipline & `GT-04`:** All 5 unexpected exit-1 events, unauthorized retries, concurrent execution of `validateRuntimeArtifact` + child resolution, and `GT-04`'s missing `uniqueCanonicalDirs` assertion are documented ([POSTGRESQL_R5_EXECUTION_DISCIPLINE_RECONCILIATION_REPORT.md](file:///d:/developer-cloud/infrastructure/database/POSTGRESQL_R5_EXECUTION_DISCIPLINE_RECONCILIATION_REPORT.md)).

---

## 2. Main Container & Docker Preservation

- **Container ID:** `9949ec321b2e5d6d88bea6f46e1ed8a78b68169695d7816b3af22144c0a2ab56` (`developer-cloud-postgres-1`)
- **Image:** `postgres:17-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7`
- **StartedAt:** `2026-11-29T14:54:44.3089875Z` *(note: container restarted with host/Docker startup at `14:54:44Z` prior to this checkpoint, vs `2026-11-28T09:22:44.3787001Z` in R5-A-R5-R3)*
- **RestartCount:** `0` | **Health:** `healthy`
- **Docker Inventory:** `4` containers, `4` volumes, `4` networks, `2` images
- **Config / Env / Mounts / Networks:** Unchanged (`POSTGRES_DB=developer_cloud`, `POSTGRES_USER=cloud_bootstrap`, `developer-cloud_postgres_data:/var/lib/postgresql/data`, `pg_hba.conf` + `postgresql.conf` `:ro`, `developer-cloud_cloud_internal`)
- **Ports:** `55432=0`, `55433=0`, `4409=0` (all released)
- **Historical Main Fingerprints (`task-1693` 9/9 reused, not rerun):**
  - `RoleCredFP`: `3c87edd7520b05fa49383d0cbbfc27c8c481036659369d9669defabc5ee3919e`
  - `SchemaFP`: `6e857983788c9ac47b7ea6264b0304165b9c4c11394dfb6a006643f482a437ac`
  - `AclFP`: `3731338724a7be740d30396733d317d9f7ca8066d9ec97b69c95890b6bb51530`

---

## 3. Baseline & Bundle Preservation + Size Growth Explanation

| Artifact | Size (Bytes) | SHA-256 | Status |
| --- | --- | --- | --- |
| `d:\developer-cloud\pnpm-lock.yaml` | `99,687` | `A6D392F25FD150549ECEA0CF9D84356720F351001A41E1C5192DC4749446EE42` | ✅ Unchanged |
| `r5-a-r5-runtime-boundary\pnpm-lock.yaml` | `32,763` | `446A4599ACA7167172EAF1B1A407EEC35AF07C229F886878375F19E648CACBE6` | ✅ Unchanged |
| `POSTGRESQL_CONTAINER_SECURITY_REVIEW_BUNDLE_R5_A_R5_R2.txt` | `288,222` | `E2D8D5F861E82494EA5007935CA14EE23398A810D8867CAB57EE5825C2757BEF` | ✅ Preserved |
| `POSTGRESQL_CONTAINER_SECURITY_REVIEW_BUNDLE_R5_A_R5_R3.txt` | `564,292` | `0C22FDE8D6DB06AB2F3408E3855D56D17833BD7DB71CD5164D4A2DF113008EE1` | ✅ Preserved |

### Bundle Size Growth (`288,222` B → `564,292` B, `+276,070` B)

- `R5-A-R5-R2` bundle included **83 files** (scoped to R5 reports + 2 scripts + runtime `pnpm-lock.yaml`).
- `R5-A-R5-R3` bundle swept **151 sections** (`Get-ChildItem $dbDir -Filter "*.md"`):
  - **0 duplicated sections** within `R5-A-R5-R3` itself.
  - **+68 newly included files** compared to `R5-A-R5-R2`:
    - `4` new R5-A-R5-R3 reports (`POSTGRESQL_R5_A_R5_R3_EXECUTION_EVIDENCE_REPORT.md`, `POSTGRESQL_R5_A_R5_R3_MAIN_PRESERVATION_REPORT.md`, `POSTGRESQL_R5_GRAPH_TRAVERSAL_SECURITY_TEST_REPORT.md`, `POSTGRESQL_R5_SHARED_DEPENDENCY_TRAVERSAL_RECOVERY_REPORT.md`).
    - `64` older non-R5 historical reports from `infrastructure/database/` (`APPLICATION_DATABASE_HEALTH_*`, `POSTGRESQL_ATOMIC_BOOTSTRAP_*`, `POSTGRESQL_CONTAINER_SECURITY_*`, `POSTGRESQL_FINAL_SECURITY_CLOSURE_*`, `POSTGRESQL_R2_*`, `POSTGRESQL_R3_*`, `PRISMA_R1_*`, `PRISMA_R2_*` at 38.8 KB, etc.) that were NOT in `R5-A-R5-R2`.
  - Plus `+11,816` B in `test-runtime-boundary.mjs` (`GT-01`..`GT-12`) and `+1,719` B in `build-runtime-boundary.mjs`.

---

## 4. Retained Gaps & Progress

- **Accepted PostgreSQL progress:** `18/21 (85.7%)` *(not incremented)*
- **Retained gaps:** `SEC-AC31` (`FAIL`), `SEC-AC32`, `SEC-AC23`, `SEC-AC24`, `SEC-AC43`, `TRIXIE-RT17`, `R3-AC21` (`EVIDENCE GAP`)
- **Artifact integrity gaps:** Per-file SHA-256 content hashes not historically recorded (path+size manifest `EF99EE13...` reproduced); no historical link manifest prior to R5-A-R5-R3.
- **Linux packaging:** Unauthorized; requires separate approval.
