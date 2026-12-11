# Prisma R1 Security Closure Test Matrix

**Sprint:** `0.2.4.7.R1`  
**Date (UTC):** `2026-11-28`

---

## 1. Gate R1-LIVE Concerns (`R1-G01` – `R1-G07`)

| ID | Requirement | Verification Method | Result |
| :--- | :--- | :--- | :--- |
| `R1-G01` | Mandatory runtime identity enforcement | `client.ts` Proxy + `DatabaseService.getVerifiedClient()`, `prisma-live.cjs` (`task-786`) | **PASS** |
| `R1-G02` | Canonical migration deployment rejected | `prisma-migrate.ps1` ValidateSet + path guard, `test-r1-offline.ps1` (`task-763`), live (`task-786`) | **PASS** |
| `R1-G03` | Shutdown reference & concurrency safety | `config.test.ts` (`task-763`), `prisma-live.cjs` (`task-786`), `@prisma/adapter-pg` inspection | **PASS** |
| `R1-G04` | Raw & encoded credential failure-path protection | `config.test.ts` (`task-763`), `test-r1-offline.ps1` (`PR08-T14`), `task-786` & bundle scan (`0` leaks) | **PASS** |
| `R1-G05` | Standalone clean root build behavior | `test-source-only-reproducibility.ps1` without manual `prisma generate` (`task-803`, `exit 0`) | **PASS** |
| `R1-G06` | Complete Main fingerprint preservation | Pre/post SHA256 & SQL fingerprints + `bootstrap.ps1 -Mode Verify -Target Main` (`task-739`, `task-804`) | **PASS** |
| `R1-G07` | Failed attempt history & evidence gaps | Documented in `PRISMA_R1_SECURITY_CLOSURE_REPORT.md` §3 (`task-679`..`task-804`) | **PASS** |

---

## 2. Original Acceptance Criteria (`R1-AC01` – `R1-AC60`)

| Range / Group | Criteria Summary | Result |
| :--- | :--- | :--- |
| `R1-AC01` – `R1-AC10` | `prisma-migrate.ps1` target allowlist (`PrismaTest` only), config profile allowlist (`Fixture`, `FixtureFail`), canonicalization, reparse-point/traversal/UNC/ADS rejection, no Prisma CLI invocation on rejected inputs | **PASS** |
| `R1-AC11` – `R1-AC20` | `createDatabaseClient` runtime validation (`cloud_bootstrap`/`cloud_migrator` rejected, host `127.0.0.1`, port `5432`/`55432`, db `developer_cloud`, schema `cloud`, `poolMax <= 5`, timeouts, no raw URLs) | **PASS** |
| `R1-AC21` – `R1-AC30` | `DatabaseClient.close()` idempotency, shared `closePromise`, `try/finally` `pool.end()` execution, single-end guard, post-close reference/delegate rejection, sanitized `AggregateError` | **PASS** |
| `R1-AC31` – `R1-AC38` | `FixtureFail` execution-time migration rollback: valid baseline, `CREATE TABLE` + `INSERT` + `RAISE EXCEPTION` atomic rollback, `__r1_rollback_probe` absent, fixture data & ACLs intact, failed state recorded, re-deploy blocked, `cloud_app` denied `_prisma_migrations` | **PASS** |
| `R1-AC39` – `R1-AC44` | Clean source-only workspace reproducibility (`PR-05` & `R1-G05`), frozen-lockfile install, `prisma validate` (3 configs), `turbo build --force`, `turbo typecheck`, `@cloud/database test` (`10/10`), CJS import smoke check | **PASS** |
| `R1-AC45` – `R1-AC50` | Disposable ownership manifest (`disposable-ownership.ps1`), exact container ID, Compose/purpose labels, no foreign volume consumers or network attachments, non-symlink `.env.prisma-test`, post-cleanup absence & port `55432` release | **PASS** |
| `R1-AC51` – `R1-AC55` | Process & runtime env isolation (`DATABASE_URL`, `PRISMA_*`, `POSTGRES_PASSWORD`, `POSTGRES_MIGRATOR_PASSWORD`, `COMPOSE_*`, `DOCKER_*` rejected) | **PASS** |
| `R1-AC56` – `R1-AC60` | Error sanitization, canary scanner positive control (`PR08-T14`), `0` secret leaks in logs/bundle, Task K audits & frontend isolation, Task L Main preservation `9/9` | **PASS** |
