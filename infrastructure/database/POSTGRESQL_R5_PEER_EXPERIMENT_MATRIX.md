# PostgreSQL R5 Peer Experiment Matrix

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R2-J` | **Date (UTC):** `2026-11-28` | **Status:** `HOLD — SHARED WORKSPACE ISOLATION FAILED`

| Control | Expected | Actual | Evidence | Status |
| --- | --- | --- | --- | --- |
| Baseline integrity | `99,687` B (`A6D392F2...`) & 3 prior bundles verified | All verified exact match | `R5-A-R2-A` log | **PASS** |
| Experiment directory ownership | Isolated ignored root + `OWNERSHIP_MANIFEST.txt` | `infrastructure/security/reports/r5-a-r2-experiments/` | `OWNERSHIP_MANIFEST.txt` | **PASS** |
| Workspace isolation | Zero actual workspace mutations | Actual manifests & lockfile hashes identical before/after | `R5-A-R2-I` log | **PASS** |
| `E0` reproduction | Reproduces `@prisma/client(prisma@7.10.1)` | Reproduced (`exit 0`, `A6D392F2...`) | `task-1903` | **PASS** |
| `E1` resolution | `resolve-peers-from-workspace-root=false` executes | `exit 0`, `99,687` B (`A6D392F2...`), binding retained | `task-1903` | **PASS** *(negative isolation)* |
| `E2` resolution | `auto-install-peers=false` executes | `exit 0`, `99,688` B (`5516778D...`), binding retained | `task-1903` | **PASS** *(negative isolation)* |
| `E3` resolution | Combined flags execute | `exit 0`, `99,688` B (`5516778D...`), binding retained | `task-1903` | **PASS** *(negative isolation)* |
| `E4` diagnostic | Fresh lockfile without active lockfile | `exit 0`, `99,688` B (`5516778D...`), binding retained | `E4` log | **PASS** *(negative isolation)* |
| Runtime optional peer isolation | `@prisma/client` omits `prisma` peer | **Failed** across `E0`–`E4` | `E4` `pnpm-lock.yaml` L87 | **FAIL** |
| Migration dependency preservation | `prisma@7.10.1` in `@cloud/database-migrations` | `138` snapshots preserved | `E4` closure | **PASS** |
| Required runtime dep preservation | `@prisma/client`, `@prisma/adapter-pg`, `pg`, `@nestjs/*` | All preserved | `E4` importers | **PASS** |
| Dependency version stability | Zero unauthorized version drift | `0` version changes (`341` snapshots) | `E0` vs `E4` | **PASS** |
| Integrity & registry stability | Zero integrity/registry drift | `0` integrity/registry changes | `E0` vs `E4` | **PASS** |
| Mandatory peer resolution | Zero unresolved mandatory peers | `0` warnings/errors | `E4` CLI output | **PASS** |
| Collateral graph impact | No unintended NestJS/Next/React changes | `E2`/`E3`/`E4` only flipped `settings.autoInstallPeers: false` | `E0` vs `E4` diff | **PASS** |
| Actual workspace preservation | Actual `pnpm-lock.yaml` & manifests unchanged | `A6D392F2...` & all 8 manifests identical | `R5-A-R2-I` | **PASS** |
| Main preservation | `9949ec32...`, `4/4/4/2`, ports `0` | Unchanged (`task-1693` `9/9` reused) | `R5-A-R2-I` | **PASS** |
| Historical evidence preservation | All 3 bundles & 2 snapshots intact | Verified exact hashes | `R5-A-R2-A` | **PASS** |

- **Retained Matrix Gaps:** `SEC-AC31` (`FAIL`), `SEC-AC32`/`SEC-AC23`/`SEC-AC24`/`SEC-AC43` (`EVIDENCE GAP`), `TRIXIE-RT17` & `R3-AC21` (`EVIDENCE GAP`).
