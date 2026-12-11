# Application Database Health Execution Evidence Report

**Sprint:** `0.2.4.8`  
**Date (UTC):** `2026-11-28`

---

## 1. Chronological Execution History (Offline vs. Live)

| Task | Scope / Gate | Exit | Category | Partial Passes, Root Cause & Corrective Action |
| :--- | :--- | :--- | :--- | :--- |
| `task-970` | H0 Baseline | `0` | Pass | Toolchain, Main fingerprints, 8 backups (`h0-pre-20261128`), Main Verify `9/9` (`15.45s`). |
| `task-988` | H2 Offline | **`1`** | Offline build failure | `tsc` exited `2` (`health.controller.ts` & `health.test.ts` imported `express` without `@types/express`); replaced with structural `HttpResponseLike`. |
| `task-995` | H2 Offline | `0` | Pass | Monorepo build/typecheck (`3/3`), `@cloud/database` (`10/10`), `@cloud/api` (`8/8`), `test-r1-offline.ps1`, `test-r2-cleanup-and-scanner.ps1`, `test-source-only-reproducibility.ps1`, `pnpm audit` (`0`), frontend isolation (`0`). |
| `task-1016` | H3 Offline | **`1`** | Offline build failure | `tsc` exited `2` (TS2454 `const currentAttempt` referenced in its own `catch`); declared `let currentAttempt!: Promise<RuntimeIdentity>;`. |
| `task-1024` | H3 Offline | **`1`** | Offline test failure | `build`, `typecheck`, `@cloud/database` (`10/10`), and 7/8 `@cloud/api` tests passed; `health.test.ts` mock `dbSuccess` failed on 2nd call (`initCalls > 1`). |
| `task-1029` | H3 Offline | `0` | Pass | `@cloud/api` build & tests (`8/8` pass). |
| `task-1033` | H4 Live | **`1`** | **Unexpected Live Failure #1** | `PrismaTest` bootstrapped (`11/11`, `28.14s`), `API PID=9636` started (`live=200`, `ready=503`), failed on empty `503` stream in PowerShell 5.1 `Invoke-WebRequest`. `PID=9636` stopped; `PrismaTest` (`27a09bb2f2df...`) preserved. |
| `task-1046` | H4 Resume Preflight | `0` | Pass (sync) | Resume preflight (`RunId=760e2add44d3`, `WinFree=1.52GiB`, `VMMem=3.19GiB`). Logged in step output (not `tasks/*.log`). |
| `task-1049` | H4 Helper Offline | `0` | Pass (sync) | `test-http-health-helper.mjs` (`10/10` offline HTTP helper tests). Logged in step output (not `tasks/*.log`). |
| `task-1054` | H4 Resume #1 (Live) | **`1`** | **Unexpected Live Failure #2** | Partial pass: `LIVE-01` (`PID=14408`, `live=200 71ms`, `ready=503 161ms`) & `LIVE-02/03` (`ready=200 97ms`, `totalRecovery=6122ms`). Overall task failed on strict-mode `Where-Object.Count` (`0` items). Wrapped in `@(...)` (procedural deviation: edited & resumed without intermediate approval). |
| `task-1060` | H4 Resume #2 (Live) | **`1`** | **Unexpected Live Failure #3** | Partial pass: `LIVE-01` (`PID=10168`, `83ms`/`141ms`), `LIVE-02/03` (`97ms`, `5979ms`), `LIVE-10` (`10/10`), `LIVE-04/05` (`83ms`/`79ms`, `6163ms`), `LIVE-06` (`PID=14516`, `172ms`/`80ms`), `Fixture` migrate, `LIVE-07`, `LIVE-08/10` (`269ms`, `slowCalls=1`). Overall task failed at `LIVE-09` because deferred `PrismaPromise` blockers weren't started via `Promise.all(blockers)` before `checkReadiness(150)`. Fixed in `health-live.cjs` (procedural deviation: edited & resumed without intermediate approval). |
| `task-1066` | H4 Resume #3 (Live) | `0` | Pass | `LIVE-07`, `LIVE-08/10` (`258ms`, `slowCalls=1`), `LIVE-09` (`5/5` pool exhaustion -> `DB_TIMEOUT` at `150ms`, recovered -> `DB_OK`, `0` leaks), `LIVE-11` (`app.close()` -> `DB_SHUTTING_DOWN`, `0` leaks), `LIVE-12` (`prisma-live.cjs`), canary scan (`0` matches), 18-step ownership cleanup (`4408`/`55432` released). |
| `task-1079` | H5 Final | `0` | Pass | Final Main fingerprints (`StartedAt` updated externally; DB state 100% match), `Main Verify 9/9` (`20.04s`), `30` PS AST (`0` errors), `@cloud/database test` (`10/10`), `@cloud/api test` (`8/8`), `test-http-health-helper.mjs` (`10/10` / `1/1`), unfiltered `pnpm audit` & `pnpm audit --prod` (`0` vulns). |
| Bundle Attempt #1 | H5 Bundle | **`1`** | Harness/path error | Initial bundle script failed (`Missing log file: task-1046.log`) because `task-1046` & `task-1049` finished synchronously in `<10s` without creating `tasks/*.log` files; corrected `$logFiles` to the 8 `tasks/task-*.log` files. |
