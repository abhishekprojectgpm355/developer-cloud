# Application Database Health Test Matrix (`HEALTH-AC01` – `HEALTH-AC50`, `H3-01`–`05`, `LIVE-01`–`12`)

**Sprint:** `0.2.4.8` | **Status:** `APPLICATION DATABASE HEALTH LOCAL VERIFICATION PASS — INDEPENDENT ACCEPTANCE PENDING` | **Date (UTC):** `2026-11-28`

| ID | Requirement | Implementation | Test ID | Execution Type | Expected | Observed | Evidence | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| HEALTH-AC01 | Main baseline Verify passes | bootstrap.ps1 | H0-01 | Live (Main) | 9/9 PASS | 9/9 PASS (15.45s) | task-970.log | **PASS** |
| HEALTH-AC02 | Main fingerprints recorded | task-970 script | H0-02 | Live (Main) | All fingerprints captured | ID, .env, RoleCred, Schema, ACL recorded | task-970.log | **PASS** |
| HEALTH-AC03 | Existing liveness contract preserved | health.controller.ts live() | HEALTH-01/26 | Offline/Live | 200 {status:ok} | 200 {status:ok} | task-1029.log / task-1060.log | **PASS** |
| HEALTH-AC04 | Liveness has no database dependency | health.controller.ts live() | HEALTH-02 | Offline/Live | 0 DB calls | dbCalls=0; works with DB stopped | task-1029.log / task-1060.log | **PASS** |
| HEALTH-AC05 | Readiness endpoint implemented | health.controller.ts ready() | HEALTH-23 | Offline/Live | GET /api/v1/health/ready | 200/503 JSON contract verified | task-1029.log / task-1060.log | **PASS** |
| HEALTH-AC06 | Healthy readiness returns HTTP 200 | health.controller.ts ready() | HEALTH-03 / LIVE-02 | Offline/Live | 200 {status:ok,checks:{database:up}} | 200 in 97ms | task-1060.log | **PASS** |
| HEALTH-AC07 | Unhealthy readiness returns HTTP 503 | health.controller.ts ready() | HEALTH-04 / LIVE-01 | Offline/Live | 503 {status:not_ready,checks:{database:down}} | 503 in 141ms | task-1060.log | **PASS** |
| HEALTH-AC08 | Actual verified database query succeeds | DatabaseService.runDbReadinessProbe() | LIVE-02/03 | Live | SELECT 1 via verified client | 200 DB_OK | task-1060.log | **PASS** |
| HEALTH-AC09 | cloud_app identity enforced | client.ts verifyRuntimeIdentity() | LIVE-07/12 | Live | cloud_app / developer_cloud / cloud | Verified | task-1066.log | **PASS** |
| HEALTH-AC10 | Wrong identity fails closed | client.ts isKnownTransientConnectivityFailure() | LIVE-07 | Live | Mismatch closes client | schema=public rejected, isClosed=true | task-1066.log | **PASS** |
| HEALTH-AC11 | Existing singleton reused | DatabaseService | HEALTH-17 | Offline/Live | Single DatabaseService instance | Verified | task-1029.log / task-1066.log | **PASS** |
| HEALTH-AC12 | No new pool | DatabaseService | HEALTH-17 | Offline | Single pg.Pool in DatabaseClient | Verified | database.service.ts / task-1029.log | **PASS** |
| HEALTH-AC13 | Pool defaults preserved | config.ts | HEALTH-19 | Offline | 5 / 5000ms / 30000ms | 5 / 5000 / 30000 | task-1029.log | **PASS** |
| HEALTH-AC14 | Readiness response deadline enforced | DatabaseService.checkReadiness() | HEALTH-07 / LIVE-08 | Offline/Live | 503 DB_TIMEOUT at deadline (default 2000ms) | Service-level DB_TIMEOUT at 258ms (250ms test deadline, 800ms pg_sleep); default 2000ms HTTP timeout not directly timed live | task-1066.log | **PASS** |
| HEALTH-AC15 | Identity acquisition included in deadline | checkReadiness() wraps getVerifiedClient() | HEALTH-08 | Offline | Slow identity times out | Timed out at 40ms | task-1029.log | **PASS** |
| HEALTH-AC16 | Concurrent probes coalesced | outstandingDbCheck | HEALTH-09 / LIVE-10 | Offline/Live | 10 concurrent -> 1 op | 10/10 HTTP 200; initCalls=1 | task-1029.log / task-1060.log | **PASS** |
| HEALTH-AC17 | Outstanding work bounded | outstandingDbCheck | HEALTH-10 / LIVE-08 | Offline/Live | Repeated timeout -> 0 new ops | slowCalls=1 | task-1029.log / task-1066.log | **PASS** |
| HEALTH-AC18 | Late completion handled safely | runDbReadinessProbe() | HEALTH-11/12 | Offline/Live | No crash or stale overwrite | Settled & recovered cleanly | task-1029.log / task-1066.log | **PASS** |
| HEALTH-AC19 | No unhandled rejections | runDbReadinessProbe() | HEALTH-13 | Offline | unhandledCount=0 | 0 unhandled rejections | task-1029.log | **PASS** |
| HEALTH-AC20 | Cancellation limitations documented | ACCEPTANCE_REPORT §4 | H3-02 | Evidence review | Promise.race vs pg_cancel documented | Documented | APPLICATION_DATABASE_HEALTH_ACCEPTANCE_REPORT.md | **PASS** |
| HEALTH-AC21 | Database outage does not break liveness | health.controller.ts | LIVE-01/04 | Live | live=200 during outage | live=200 (83ms) | task-1060.log | **PASS** |
| HEALTH-AC22 | Database outage makes readiness fail | DatabaseService | LIVE-01/04 | Live | ready=503 during outage | ready=503 (141ms/83ms) | task-1060.log | **PASS** |
| HEALTH-AC23 | Recovery behavior verified | client.ts transient retry | LIVE-02/05 | Live | Recovers to 200, same PID | PID=10168, ready=200 (97ms/79ms) | task-1060.log | **PASS** |
| HEALTH-AC24 | Startup failure behavior verified | LIVE-01 / LIVE-06 | LIVE-01/06 | Live | Startup DB down -> 503; bad auth -> fail closed | Verified | task-1060.log | **PASS** |
| HEALTH-AC25 | Shutdown behavior verified | onModuleDestroy() sets shuttingDown=true before db.close() | HEALTH-16 / LIVE-11 | Offline/Live | DB_SHUTTING_DOWN -> 503 | Verified (onModuleDestroy runs before beforeApplicationShutdown in NestJS) | task-1029.log / task-1066.log | **PASS** |
| HEALTH-AC26 | No idle connection leaks | DatabaseClient.close() | LIVE-11/12 | Live | 0 cloud_app sessions post-close | 0 sessions | task-1066.log | **PASS** |
| HEALTH-AC27 | Safe public JSON responses | health.controller.ts | HEALTH-20/23 | Offline/Live | Exact ok/not_ready JSON | Verified | task-1029.log / task-1060.log | **PASS** |
| HEALTH-AC28 | No sensitive public errors | health.controller.ts | HEALTH-20 | Offline/Live | 0 secret/internal fields | Verified | task-1029.log | **PASS** |
| HEALTH-AC29 | Cache-Control no-store | @Header Cache-Control | HEALTH-24 / LIVE-01..03 | Offline/Live | no-store on 200 & 503 | Verified | task-1029.log / task-1060.log | **PASS** |
| HEALTH-AC30 | Bounded health logging | logTransition() | HEALTH-25 | Offline | 1 log per transition | 10 probes -> 1 warn, 1 log | task-1029.log | **PASS** |
| HEALTH-AC31 | Raw credential sanitization | sanitizeDatabaseError() | HEALTH-21 | Offline | Raw canary redacted | Verified | task-1029.log | **PASS** |
| HEALTH-AC32 | Encoded and nested credential sanitization | sanitizeDatabaseError() | HEALTH-22 | Offline | Encoded, nested, AggregateError redacted | Verified | task-1029.log | **PASS** |
| HEALTH-AC33 | Scanner failure handling | test-r2-cleanup-and-scanner.ps1 | R2-05 | Offline | Missing file fails closed | Verified | task-995.log | **PASS** |
| HEALTH-AC34 | Scoped secret scan passes | H4 canary scan | H4-SCAN | Live/Static | 0 real secret matches | 0 matches in logs & artifacts | task-1066.log / task-995.log | **PASS** |
| HEALTH-AC35 | Existing Prisma tests pass | config.test.ts | DB-TEST | Offline | 10/10 PASS | 10/10 PASS | task-1079.log | **PASS** |
| HEALTH-AC36 | Existing R2 offline regressions pass | test-r1-offline & test-r2-cleanup | R2-OFFLINE | Offline | All pass | All pass | task-995.log | **PASS** |
| HEALTH-AC37 | PostgreSQL security regressions pass | bootstrap Initialize & prisma-live | LIVE-12 | Live | 11/11, 8/8, 3/3, 12/12, 3/3 | All pass | task-1033.log / task-1066.log | **PASS** |
| HEALTH-AC38 | Native Prisma transaction behavior preserved | prisma-live.cjs | LIVE-12 | Live | Array & interactive tx commit/rollback | All pass | task-1066.log | **PASS** |
| HEALTH-AC39 | API build and typecheck pass | @cloud/api | H2-API | Offline | exit 0 | exit 0 | task-995.log / task-1029.log | **PASS** |
| HEALTH-AC40 | Web build and typecheck pass | @cloud/web | H2-WEB | Offline | exit 0 | exit 0 | task-995.log | **PASS** |
| HEALTH-AC41 | Root build and typecheck pass | pnpm turbo build/typecheck | H2-ROOT | Offline | 3/3 pass | 3/3 pass | task-995.log | **PASS** |
| HEALTH-AC42 | Frozen install passes | test-source-only-reproducibility.ps1 | H2-FROZEN | Offline | exit 0 | exit 0 | task-995.log | **PASS** |
| HEALTH-AC43 | Full and production audits pass | pnpm audit & --prod | H5-AUDIT | Offline | 0 known vulnerabilities | 0 known vulnerabilities | task-1079.log | **PASS** |
| HEALTH-AC44 | Frontend isolation preserved | apps/web | H2-WEB-ISO | Offline | 0 prisma/pg/@cloud/database | 0 deps, 0 client matches | task-995.log | **PASS** |
| HEALTH-AC45 | Clean source-only reproducibility passes | test-source-only-reproducibility.ps1 | H2-REPRO | Offline | exit 0 | exit 0 | task-995.log | **PASS** |
| HEALTH-AC46 | No unauthorized dependencies or migrations | package.json / pnpm-lock.yaml | H5-DEPS | Static | Exact versions retained | Verified unchanged | task-1079.log | **PASS** |
| HEALTH-AC47 | Disposable ownership and cleanup verified | disposable-ownership.ps1 | H4-CLEANUP | Live | 18-step cleanup & ports 4408/55432 free | Verified | task-1066.log | **PASS** |
| HEALTH-AC48 | Main fingerprints and original inventory preserved | Main inspect & psql | H5-MAIN | Live | DB state & 4/4/4 inventory match | DB state & 4/4/4 match; StartedAt changed on external restart (not independently established) | task-1079.log | **PASS** |
| HEALTH-AC49 | Final Main Verify passes 9/9 | bootstrap.ps1 -Mode Verify -Target Main | H5-VERIFY | Live | 9/9 PASS | 9/9 PASS (20.04s) | task-1079.log | **PASS** |
| HEALTH-AC50 | Complete sanitized evidence and review bundle generated | APPLICATION_DATABASE_HEALTH_REVIEW_BUNDLE.txt | H5-BUNDLE | Offline | Generated, scanned, SHA-256 recorded | Generated & 0 secret leaks | APPLICATION_DATABASE_HEALTH_REVIEW_BUNDLE.txt | **PASS** |
| H3-01 | Identity failure classification | client.ts | H3-01 | Static/Live | Allowlist transient, unknown fail-closed | Verified | task-1066.log | **PASS** |
| H3-02 | Single-flight operation lifetime | database.service.ts | H3-02 | Offline/Live | Outstanding op survives timeout | Verified (slowCalls=1) | task-1029.log / task-1066.log | **PASS** |
| H3-03 | API route compatibility & API_PORT | main.ts / health.controller.ts | H3-03 | Offline/Live | /api/v1/health/*, validated port, 127.0.0.1 | Verified | task-1029.log / task-1060.log | **PASS** |
| H3-04 | Test-only fault injection | health-live.cjs | H3-04 | Static/Live | Production SQL stays SELECT 1 | Verified | database.service.ts | **PASS** |
| H3-05 | Shutdown ordering | onModuleDestroy() sets shuttingDown=true before db.close() | H3-05 | Offline/Live | DB_SHUTTING_DOWN before close (onModuleDestroy runs first) | Verified | task-1029.log / task-1066.log | **PASS** |
