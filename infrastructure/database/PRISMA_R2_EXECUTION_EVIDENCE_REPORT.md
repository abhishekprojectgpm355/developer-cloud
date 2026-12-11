# Prisma R2 Execution Evidence Report

**Sprint:** `0.2.4.7.R2`  
**Date (UTC):** `2026-11-28`

---

## 1. Chronological Execution History

| Task / Step | Phase | Exit | Category | Root Cause / Details | Resources Preserved |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `task-679..task-804` (R1) | R1 | Mixed | Historical | Recorded in R1 closure & R2 offline evidence report (`task-786` terminated at line 275 on expected `_prisma_migrations` stderr). | Main preserved |
| `task-831` (R2-G0) | Baseline | `0` | Pass | R1 bundle integrity, toolchain, backups, Main Verify `9/9` (`15.95s`). | Yes |
| `task-859` (R2-G2) | Offline | `1` | Test harness defect | `build`, `typecheck`, `config.test.ts` (10/10), CJS smoke, 27 PS AST passed; `test-r1-offline.ps1` hit strict-mode `RequireRunIdLabel` check. Fixed in `disposable-ownership.ps1`. | Yes |
| `task-865` (R2-G2) | Offline | `1` | Test harness defect | `test-r1-offline.ps1` passed; `test-r2-cleanup-and-scanner.ps1` called `.Clone()` on `[ordered]@{}`. Fixed to `@{}`. | Yes |
| `task-870` (R2-G2) | Offline | `0` | Pass | `test-r2-cleanup-and-scanner.ps1` (20 negative + 1 positive cleanup, scanner controls, 80 built files `0` leaks), `test-source-only-reproducibility.ps1`, `pnpm audit` (`0` vulns), `pnpm why effect`, frontend isolation. | Yes |
| `task-888` (R2-G3) | Preflight | `0` | Pass | 20-point preflight, unfiltered `pnpm audit` (`0`) & `pnpm audit --prod` (`0`), Main Verify `9/9` (`16.77s`). | Yes |
| `task-897` (R2-G3) | Live | `1` | Test harness defect | Sections 1–3 & Section 4 (`Fixture` CRUD, `R2-L02` array/interactive tx, `12/12`+`3/3` SQLSTATE, NestJS, `R2-L01`) passed. Failed at `prisma-live.cjs:305` (`R2-L03` race expected `/DatabaseClient is closed/`, received `pg` `'Cannot use a pool after calling end on the pool'`). `PrismaTest` preserved (`ac7be6244488...`). | `PrismaTest` & Main preserved |
| `task-906` (R2-G3 Resume) | Preflight | `0` | Pass | 20-point resume preflight, ownership verified (`ac7be6244488...`, `RunId=4f497c29d472`), `PrismaLiveBeforeSHA256=A4E9397ECD012554815EEAE445DB7FE112D32AEF2956A022AB420C9B130ECEEA`. | Yes |
| `task-915` (R2-G3 Resume) | Live | `0` | Pass | `PrismaLiveAfterSHA256=957218A4A1B2CC512E4C566D0753C64116BD456045B1CBAF75F28FADFA0D61D7`. `prisma-live.cjs` (including 3x `R2-L03` race, `0` leaks), `FixtureFail` (16/16 assertions: exit `1`, `R1_INTENTIONAL_EXECUTION_FAILURE`, `RollbackProbeTableCount=0`, `Pre/PostFailFixtureRows=0`, `Pre/PostFailFixtureFP` & `OwnerAclFP` unchanged, `FailedMigrationMetadataCount=1`, `SubsequentDeployExitCode=1`, `AppRoleMetadataReadDeniedExitCode=3`, `AppRoleMetadataWriteDeniedExitCode=3`), canary scan (`0` leaks), 18-step ownership cleanup (`port 55432 released`). | Main preserved; `PrismaTest` cleaned up |
| `task-922` (R2-G4) | Final | `0` | Pass | Final Main fingerprints (100% match), Docker inventory (4/4/4), Main Verify `9/9` (`15.18s`), 28 PS scripts AST (`0` errors), `@cloud/database test` (`10/10`). | Main preserved |
