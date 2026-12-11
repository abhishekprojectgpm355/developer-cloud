# PostgreSQL R5-A Implementation Test Matrix

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A` | **Date (UTC):** `2026-11-28` | **Status:** `HOLD AT R5-A8`

| Control | Expected | Actual | Evidence | Status | Limitations |
| --- | --- | --- | --- | --- | --- |
| Baseline preservation | Exact SHA-256 captured | `29` baseline files hashed | `R5-A1` log | **PASS** | None |
| Rollback snapshot integrity | Restricted ignored snapshot + manifest | `16` files copied, `ManifestSHA256=D67DCE3D...` | `r5-a-rollback-snapshot/` | **PASS** | Not executed automatically |
| Runtime package boundary | `@cloud/database` without `prisma` CLI | `prisma` removed (`R5-A`); `@cloud/database-migrations` removed (`R5-A-R1-C`) | `packages/database/package.json` | **PASS** | Zero migration deps in `packages/database` |
| Migration package boundary | Private `@cloud/database-migrations` with `prisma` | `private: true`, `prisma: 7.10.1` in `dependencies` | `packages/database-migrations/package.json` | **PASS** | None |
| Canonical schema preservation | `schema.prisma` preserved (output path only) | Only `output` updated (`../../database/src/generated/prisma`) | `packages/database-migrations/prisma/schema.prisma` | **PASS** | None |
| Migration SQL preservation | Exact SHA-256 preserved | `087184CB...`, `883762C0...`, `37AA1467...` identical | `R5-A4` hash check | **PASS** | None |
| No circular dependencies | Acyclic workspace graph | `@cloud/api -> @cloud/database -> (dev) @cloud/database-migrations` | `pnpm-lock.yaml` | **PASS** | None |
| No unauthorized dependency versions | Exact versions preserved | Zero version/integrity/registry changes | `pnpm-lock.yaml` diff (`13` lines) | **PASS** | None |
| Frozen installation | `pnpm install --frozen-lockfile` | Not executed (stopped at `R5-A8`) | `R5-A8` hold | **BLOCKED** | Blocked by `R5-A8` |
| Optional peer isolation (`R5-A8` Historical) | `@prisma/client` omits `prisma` peer in `@cloud/database` | Still bound: `@prisma/client@7.10.1(prisma@7.10.1(...))` | `pnpm-lock.yaml` (`99,799` B) | **FAIL** | Historical `R5-A8` result preserved |
| Optional peer isolation (`R5-A-R1-F` Recovery) | `@prisma/client` omits `prisma` peer after removing devDep | Still bound via pnpm default `autoInstallPeers`/`resolvePeersFromWorkspaceRoot` | `pnpm-lock.yaml` (`99,687` B, L87) | **FAIL** | **Blocker for R5-A-R1-G..K** |
| Runtime prod closure | Excludes `prisma`, `@prisma/studio-core`, `elkjs` | Still in lockfile peer closure | `pnpm-lock.yaml` | **FAIL** | Blocked at `R5-A8` |
| Migration tooling availability | `prisma` in `@cloud/database-migrations` `dependencies` | `prisma@7.10.1` present in `dependencies` | `pnpm-lock.yaml` L105–L109 | **PASS** | Not yet deployed |
| Generated client output | Clean `prisma generate` into `packages/database/src/generated` | Not executed | `R5-A8` hold | **BLOCKED** | Blocked at `R5-A8` |
| Required WASM assets | `query_compiler_fast_bg.postgresql.wasm-base64.js` | Verified in existing `node_modules` (`4,583,047` B); post-clean not run | `R5-P1-E` / `R5-A8` hold | **BLOCKED** | Blocked at `R5-A8` |
| Clean build | `turbo build` from source | Not executed | `R5-A8` hold | **BLOCKED** | Blocked at `R5-A8` |
| Full typecheck | `turbo typecheck` | Not executed | `R5-A8` hold | **BLOCKED** | Blocked at `R5-A8` |
| Offline regression | `10/10` DB, `8/8` API, `10/10` HTTP | Not executed | `R5-A8` hold | **BLOCKED** | Live DB tests `PENDING LIVE VERIFICATION` |
| Migration wrapper safety | AST `0` errors + `DryRun` `PASS` | `prisma-migrate.ps1` (`849` tokens), `DryRun` `Fixture`/`FixtureFail` `PASS` | `R5-A6` log | **PASS** | Live migrate not run |
| Windows deployment feasibility | Staged `--prod` deploy | Not executed | `R5-A8` hold | **BLOCKED** | Not equivalent to Linux |
| Actual staged dependency exclusion | No `elkjs` / `prisma` / `studio-core` | Not executed | `R5-A8` hold | **BLOCKED** | Pending `R5-A8` fix & Linux build |
| Artifact secret exclusion | No `.env*`, creds, or URLs | Not executed | `R5-A8` hold | **BLOCKED** | Blocked at `R5-A8` |
| Dependency audits | `pnpm audit` / `pnpm audit --prod` | Not executed | `R5-A8` hold | **BLOCKED** | Blocked at `R5-A8` |
| Main preservation | `9949ec32...`, `4/4/4/2`, ports `0` | Verified unchanged (`StartedAt=2026-11-28T09:22:44.3787001Z`) | `R5-A14` log | **PASS** | `task-1693` `9/9` reused |
| Historical evidence preservation | `261,271` B bundle + `R5-P1` exit-1 reconciled | Preserved (`0530805B...`), `step_index: 1687` & `1761` reconciled | `R5-A0` / `R5-A1` | **PASS** | Prior `298,277` B file gap retained |

- **Retained Matrix Statuses:** `SEC-AC31` (`FAIL`), `SEC-AC32` (`EVIDENCE GAP`), `SEC-AC23`/`SEC-AC24`/`SEC-AC43` (`EVIDENCE GAP`), `TRIXIE-RT17` (`EVIDENCE GAP`), `R3-AC21` (`EVIDENCE GAP`).
