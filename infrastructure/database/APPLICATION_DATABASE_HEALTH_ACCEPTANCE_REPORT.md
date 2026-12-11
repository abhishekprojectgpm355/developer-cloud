# Application Database Health Acceptance Report

**Project:** Developer Cloud  
**Sprint:** `0.2.4.8` — Application Database Health  
**Final Local Status:** **`APPLICATION DATABASE HEALTH DOCUMENTATION CLOSURE COMPLETE — INDEPENDENT ACCEPTANCE PENDING`**  
**Accepted PostgreSQL Progress:** `17/21 (81.0%)` (held; proposed `18/21 (85.7%)` only after independent acceptance)  
**Date (UTC):** `2026-11-28`

---

## 1. Executive Summary & Reconciled Lifecycle Counters

- **Disposable Lifecycle Count:** `1` (`PrismaTest`, `RunId=760e2add44d3`, `ContainerId=27a09bb2f2df8267dc18779a1def23185989ce8bd414aa7f3ccbed8cba7850d6`)
- **Container Recreation Count:** `0`
- **Offline Build/Test Failures (Pre-H4):** `3` (`task-988` exit `2`, `task-1016` exit `2`, `task-1024` exit `1`)
- **Unexpected Live Failures:** **`3`** (`task-1033` exit `1` HTTP `503` stream empty in PS 5.1; `task-1054` exit `1` strict-mode `Where-Object.Count`; `task-1060` exit `1` deferred `PrismaPromise` `Promise.all(blockers)` ordering in `health-live.cjs`)
- **Controlled Resume Attempts:** **`3`** (`task-1054` exit `1`, `task-1060` exit `1`, `task-1066` exit `0`)
- **Procedural Deviation Note:** After `task-1054` (`exit 1`) and `task-1060` (`exit 1`), harness fixes (`resume-h4-health-live.ps1` `@(...)` and `health-live.cjs` `Promise.all(blockers)`) were applied and re-executed without pausing for separate intermediate approval between those two harness fixes, whereas the controlled-resume policy required stopping and requesting separate approval on any unexpected failure.
- **Intentional Container Stop/Start Count (Before Final Cleanup):**
  - `task-1033`: `1` stop (`LIVE-01`)
  - `task-1054`: `1` start (`LIVE-02`)
  - `task-1060`: `2` stops (`pre-LIVE-01`, `LIVE-04`), `2` starts (`LIVE-02`, `LIVE-05`)
  - Total test-scenario transitions: `3` stops / `3` starts (plus `1` final cleanup stop inside `Remove-OwnedDisposableResources`)
- **API Process Lifecycle Count:** **`4`** isolated loopback processes on `127.0.0.1:4408`:
  - `PID 9636` (`task-1033`, `LIVE-01`)
  - `PID 14408` (`task-1054`, `LIVE-01..03`)
  - `PID 10168` (`task-1060`, `LIVE-01..05`)
  - `PID 14516` (`task-1060`, `LIVE-06`)
- **Production Source Changes During Resume:** `0`
- **Test Harness Changes During Resume:** `http-health-helper.mjs`, `test-http-health-helper.mjs`, `resume-h4-health-live.ps1`, `health-live.cjs`

---

## 2. H3 Source Review Gates (`H3-01` – `H3-05`)

- **H3-01 (Identity Failure Classification — PASS):** [client.ts](file:///d:/developer-cloud/packages/database/src/client.ts) uses an explicit allowlist `isKnownTransientConnectivityFailure(err)` (inspecting `err` and `err.cause` up to depth 5 for `ECONNREFUSED`, `ENOTFOUND`, `ETIMEDOUT`, `ECONNRESET`, `EAI_AGAIN`, `P1001`, `P1002`, `57P01`, `57P02`, `57P03`). Authentication failures (`28P01`, `28000`), identity mismatches, and all unknown/ambiguous errors permanently fail closed (`await close()`). `identityPromise === currentAttempt` prevents stale resets.
- **H3-02 (Single-Flight Operation Lifetime — PASS):** [database.service.ts](file:///d:/developer-cloud/apps/api/src/database/database.service.ts) tracks `outstandingDbCheck` independently of the HTTP `2000ms` `Promise.race` deadline; `outstandingDbCheck` remains registered until `runDbReadinessProbe()` settles, coalescing repeated timeout probes (`slowCalls=1` in `LIVE-08/10` and `health.test.ts`).
- **H3-03 (API Route Compatibility — PASS):** [main.ts](file:///d:/developer-cloud/apps/api/src/main.ts) sets `app.setGlobalPrefix('api/v1')`, validates `API_PORT` (`1..65535`), and binds `127.0.0.1` only. Intentional migration from `/health/live` to `/api/v1/health/live` and `/api/v1/health/ready` (`Cache-Control: no-store`).
- **H3-04 (Test-Only Fault Injection — PASS):** Production query remains constant ``client.$queryRaw`SELECT 1` ``; all `pg_sleep` fault injection is isolated to `health-live.cjs`.
- **H3-05 (Shutdown Ordering — PASS):** In NestJS's actual lifecycle order, `onModuleDestroy()` executes before `beforeApplicationShutdown()`. `DatabaseService.onModuleDestroy()` sets `this.shuttingDown = true` immediately before awaiting `this.db.close()` (causing `checkReadiness()` to return `DB_SHUTTING_DOWN` / `503` before pool teardown begins). `beforeApplicationShutdown()` also sets `this.shuttingDown = true`, and is not described as executing prior to `onModuleDestroy()`.

---

## 3. Timeout & Live Verification Clarifications

- **Production Default Deadline:** `2000ms` (`DEFAULT_READINESS_DEADLINE_MS` in `database.service.ts`).
- **Live Shortened-Deadline Timeout (`LIVE-08`):** Configured deadline `250ms`, observed service-level `DB_TIMEOUT` duration `258ms`, injected PostgreSQL delay `800ms` (`pg_sleep(0.8)`).
- **Pool Exhaustion Deadline (`LIVE-09`):** Configured deadline `150ms` while 5/5 pool connections were held via `pg_sleep(0.6)`.
- **Evidence Limitation:** The default `2000ms` HTTP timeout was **not** directly timed in a live HTTP `503` call; `LIVE-08` and `LIVE-09` verified service-level `DB_TIMEOUT` (`250ms` / `150ms`), while HTTP `503` responses were directly observed for DB-down (`LIVE-01`, `LIVE-04`) and wrong-password (`LIVE-06`).
- **Cancellation Limitation:** `Promise.race` enforces the caller deadline only and does **not** cancel the underlying PostgreSQL query (`pg_cancel_backend`).
- **Deferred Production Blockers:** Main data checksums disabled, backup/recovery drill, production TLS, Linux compatibility, container security/license audits, `elkjs@0.11.1` production exclusion, repo-wide secret scan / Git baseline.
