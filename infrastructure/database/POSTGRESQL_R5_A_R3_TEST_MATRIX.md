# PostgreSQL R5-A-R3 Acceptance Test Matrix

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R3` | **Date (UTC):** `2026-11-28` | **Status:** `PASS (WINDOWS POC — LINUX PENDING)`

*(Historical `R5-A8` `FAIL`, `R5-A-R1-F` `FAIL`, and `E0`–`E4` negative isolation results are preserved separately in `POSTGRESQL_R5_IMPLEMENTATION_TEST_MATRIX.md` and `POSTGRESQL_R5_PEER_EXPERIMENT_MATRIX.md`.)*

| Control | Mapped `R5-AT` | Actual Result | Evidence | Status |
| --- | --- | --- | --- | --- |
| Independent workspace boundary | `R5-AT03` | Isolated `r5-a-r3-runtime-boundary/` outside dev workspace | `OWNERSHIP_MANIFEST.txt` | **PASS** |
| Deterministic manifest generation | `R5-AT03` | Identical hashes across repeated runs | `test-runtime-boundary.mjs` (`3/3`) | **PASS** |
| Runtime version synchronization | `R5-AT01` | Exact match on `@prisma/client`, `@prisma/adapter-pg`, `pg`, `@nestjs/*` | `test-runtime-boundary.mjs` | **PASS** |
| Independent lockfile resolution | `R5-AT01` | `32,763` B (`446A4599...`, `121` pkgs, `0` drift) | `R5-A-R3-E` | **PASS** |
| Optional peer isolation | `R5-AT17`–`R5-AT20` | `@prisma/client@7.10.1` has zero `prisma` peer | `pnpm-lock.yaml` L104, L606 | **PASS** |
| Runtime dependency exclusion | `R5-AT17`–`R5-AT20` | `ForbiddenPackageHits=0` (`prisma`, `studio-core`, `elkjs`, `migrations`) | `R5-A-R3-F` / `K` | **PASS** |
| Required runtime dep preservation | `R5-AT04`, `R5-AT06` | `@prisma/client`, `@prisma/adapter-pg`, `pg`, `@nestjs/*` present | `R5-A-R3-K` | **PASS** |
| Development frozen installation | `R5-AT01` | `pnpm install --frozen-lockfile --prefer-offline` `exit 0` (`A6D392F2...`) | `task-1941` | **PASS** |
| Source-only generation | `R5-AT02`, `R5-AT04` | `pnpm generate` `20ms` (`7.10.1`), SQL hashes unchanged | `task-1941` | **PASS** |
| Clean build and typecheck | `R5-AT02` | `turbo build --force` (`5/5`, `41.7s`) & `turbo typecheck` (`5/5`) | `task-1941` | **PASS** |
| Offline regression | `R5-AT02` | DB `10/10`, API `8/8`, HTTP `1/1`, Boundary `3/3`, `PR-05` `PASS`, `DryRun` `PASS` | `task-1941` | **PASS** *(live DB `PENDING`)* |
| Independent frozen prod install | `R5-AT03` | `+121` pkgs (`exit 0`, `4.4s`), `RuntimeLockSHA256` unchanged | `task-1946` | **PASS** *(Windows)* |
| Actual artifact dep inventory | `R5-AT17`–`R5-AT20` | `4,466` files (`87,827,247` B), `ForbiddenArtifactHits=0`, `121/121` licenses reconciled (`HasEPL20=False`), `3` `dist/tests/` files flagged for allowlist cleanup | `task-1946` / `R5-A-R4` | **PASS** *(Windows)* |
| Required WASM asset verification | `R5-AT04` | `client.js`, `query_compiler_fast_bg.postgresql.js` & `.wasm-base64.js` present | `task-1946` | **PASS** |
| External module resolution prevention | `R5-AT06` | `CHILD_RESOLVE_PASS=TRUE | Count=4` (`NODE_PATH` cleared) | `task-1946` | **PASS** |
| Artifact secret exclusion | `R5-AT21`–`R5-AT23` | `R5-A-R5-R3` corrected `visitedDirs`/`activeDirs` separation; `validateRuntimeArtifact` exit `0`; `actualSecretFindings=0`; `repeatedCompletedDirRefs=205`; `ancestorCyclesDetected=0`; `classifiedFalsePositives=2` (both `config.js / SECRET-URL-01` template, reviewed) | `R5-A-R5-R3` | **PASS** |
| Packaging & scanner tests (`10/10` suites) | `R5-AT03` | `test-runtime-boundary.mjs` **`10/10 PASS`** (~1,523ms: `8` controls + `14` link + `SS-01`..`SS-16` + `GT-01`..`GT-12`) | `R5-A-R5-R3` | **PASS** |
| Dependency audits | `R5-AT25` | `DevAuditExit=0`, `DevProdAuditExit=0`, `RuntimeProdAuditExit=0` | `task-1946` | **PASS** |
| Rollback readiness | — | Original (`D67DCE3D...`) & recovery (`2D93B152...`) snapshots intact | `R5-A-R3-A` | **PASS** |
| Historical evidence preservation | — | All 4 prior bundles & `E0`–`E4` preserved | `R5-A-R3-A` | **PASS** |
| Main preservation | — | `9949ec32...`, `4/4/4/2`, ports `0`, `task-1693` `9/9` reused | `R5-A-R3-B` / `O` | **PASS** |

- **Retained Gaps:** `SEC-AC31` (`FAIL`), `SEC-AC32`/`SEC-AC23`/`SEC-AC24`/`SEC-AC43` (`EVIDENCE GAP`), `TRIXIE-RT17` & `R3-AC21` (`EVIDENCE GAP`). Windows evidence is **not** promoted to Linux acceptance.
