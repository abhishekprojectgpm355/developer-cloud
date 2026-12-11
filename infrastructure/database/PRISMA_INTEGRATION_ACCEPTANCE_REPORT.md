# Developer Cloud — Prisma ORM Integration Acceptance Report

Date: 2026-11-28  
Sprint: `0.2.4.7` — Secure Prisma ORM Integration  
PostgreSQL Milestone Progress: `16/21` (`76.2%` — held pending independent review acceptance)

---

## 1. Executive Verdict

**Sprint 0.2.4.7 — Prisma ORM Integration: PASS, pending independent review.**

All local-development functional, security, build, NestJS integration, connection-pool, and Main-preservation criteria passed against an isolated disposable PostgreSQL 17.12 target (`PrismaTest` on `127.0.0.1:55432`). Production deployment packaging exclusion of `elkjs@0.11.1` (`EPL-2.0`, present via `@prisma/client` peer link to `prisma` CLI) remains **PENDING** until deployment packaging and is an explicit production blocker.

---

## 2. Exact Scope Implemented

- Created private `@cloud/database` workspace package (`packages/database`) with Prisma `7.10.1` (`provider = "prisma-client"`, `moduleFormat = "cjs"`), `@prisma/adapter-pg@7.10.1`, and `pg@8.23.1`.
- Implemented strict three-role credential separation (`cloud_app` runtime, `cloud_migrator` migrations, `cloud_bootstrap` forbidden in Prisma).
- Implemented fail-closed migration wrapper (`infrastructure/database/scripts/prisma-migrate.ps1`) permitting only `PrismaTest` in this sprint.
- Integrated `DatabaseModule` / `DatabaseService` into NestJS `@cloud/api` (`apps/api`) with single-process lazy `pg.Pool` (`max: 5`, `connectionTimeoutMillis: 5000`, `idleTimeoutMillis: 30000`, `{ schema: 'cloud' }`) and graceful `OnModuleDestroy` shutdown.
- Added isolated `PrismaTest` Compose override (`compose.prisma-test.yaml`) and target profile (`target-config.ps1`) without weakening `Main` or `E2EFresh`.
- Created isolated test-only fixture (`packages/database/prisma/fixture/`) separate from the empty canonical `packages/database/prisma/schema.prisma`.

---

## 3. Baseline Environment & Version Selection

- **Host**: Windows 10 x64, PowerShell 5.1, Node.js `v24.22.3`, pnpm `10.11.0`, TypeScript `5.8.3`, NestJS `11.1.18`, Next.js `15.5.29`, Docker `29.9.3`, Compose `5.7.1`, context `desktop-linux` (`npipe:////./pipe/dockerDesktopLinuxEngine`).
- **Packages**: `prisma@7.10.1` (`Apache-2.0`), `@prisma/client@7.10.1` (`Apache-2.0`), `@prisma/adapter-pg@7.10.1` (`Apache-2.0`), `pg@8.23.1` (`MIT`), `@types/pg@8.23.1` (`MIT`), `effect@3.22.1` (`MIT`, via `"@prisma/config@7.10.1>effect": "3.22.1"`).
- **Lifecycle Authorization**: `onlyBuiltDependencies: ["@prisma/engines", "prisma"]` in root `package.json`; `schema-engine-windows.exe` (`20791808` bytes, SHA256 `E6C4BB89D31F39F7AC601E264C998C0382C069DF8485FB8810D0BA8FA806EA4A`).

---

## 4. Direct & Transitive License & Audit Summary

- `pnpm audit`: `No known vulnerabilities found` (exit `0`).
- `pnpm audit --prod`: `No known vulnerabilities found` (exit `0`).
- `pnpm install --frozen-lockfile`: exit `0`.
- `graceful-fs@4.2.12` (`BlueOak-1.0.0`), `postgres@3.4.7` (`Unlicense` upstream verified): approved.
- `elkjs@0.11.1` (`EPL-2.0`): approved for unmodified dev/migration CLI only; remains in `--prod` peer tree via `@prisma/client` → `prisma` → `@prisma/studio-core` (`LIC-04` / production artifact exclusion **PENDING** until deployment packaging).

---

## 5. Architecture, Credential Policy & Migration Strategy

- **Runtime (`cloud_app`)**: `loadRuntimeDatabaseConfig()` validates `127.0.0.1`, `developer_cloud`, `cloud`, port `5432|55432`, `cloud_app`, rejects `cloud_bootstrap`/`cloud_migrator`/conflicting `DATABASE_URL`/`PRISMA_MIGRATION_DATABASE_URL`, and passes `{ schema: 'cloud' }` to `new PrismaPg(pool, { schema: config.schema })`.
- **Migration (`cloud_migrator`)**: `prisma-migrate.ps1` rejects `Main` before invoking Prisma, validates `PrismaTest` container identity, constructs `PRISMA_MIGRATION_DATABASE_URL` in memory, runs `prisma migrate deploy`, and clears env vars in `finally`.
- **Object Grants**: Explicit `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE cloud.prisma_integration_fixture TO cloud_app;` (no blanket grants; `_prisma_migrations` inaccessible to `cloud_app`).

---

## 6. Actual Test Commands, Exit Codes & Results

| Command / Suite | Exit Code | Observed Result |
| --- | --- | --- |
| `pnpm --filter @cloud/database validate` & `generate` (canonical + fixture) | `0` | Offline validation & CJS generation succeeded (`32ms` / `52ms`) without live DB (`task-536.log`). |
| `pnpm turbo typecheck` & `pnpm turbo build` (`@cloud/database`, `@cloud/api`, `@cloud/web`) | `0` | `3/3` typecheck (`9.933s`), `3/3` build (`34.936s`) (`task-536.log`). |
| `pnpm --filter @cloud/database test` | `0` | `6/6` unit tests passed (`236.8ms`) (`task-536.log`). |
| `prisma-migrate.ps1 -Target Main` (negative) | `1` | Rejected before Prisma CLI (`Unauthorized migration target 'Main'`) (`task-501.log`). |
| `test-prisma-integration.ps1` (`task-603.log`) | `0` | All 8 stages passed: preflight, `PrismaTest` bootstrap (`11/11`, `8/8` isolation, `3/3` escalation), `2x` idempotent `migrate deploy`, live CJS CRUD/`P2002`/parameterization/commit/rollback, `12/12` runtime + `3/3` migrator SQLSTATE checks, NestJS `AppModule` pool bounds (`<=5`), acquisition timeout, `2x` graceful shutdown (`0` idle leaks), deliberate failing migration rollback, `0` canary credential leaks, `Main` preservation + `Main Verify`, ownership-verified cleanup & absence confirmed. |
| Frontend isolation check (`apps/web/.next`) | `0` | `0` matches for DB/Prisma runtime strings in `apps/web/.next` `*.js`/`*.mjs`/`*.json`. |

---

## 7. Failed Attempts & Root Causes (Resolved)

1. **`task-550` (`compose.prisma-test.yaml`)**: `cloud_internal: !reset` caused `valkey` in base `compose.yaml` to fail `docker compose config` (`undefined network cloud_internal`). Fixed by keeping top-level `cloud_internal` while `postgres` uses `networks: !override [prisma_test_internal]`.
2. **`task-557` (`prisma-live.cjs`)**: Imported TS source `../generated/prisma-fixture/client` instead of compiled CJS `../../dist/generated/prisma-fixture/client`. Fixed.
3. **`task-565` (`PrismaPg` schema)**: `@prisma/adapter-pg@7.10.1` defaulted to `"public"` schema despite `?schema=cloud` and `search_path=cloud`, causing `42501 permission denied for schema public`. Fixed by passing `new PrismaPg(pool, { schema: config.schema })`.
4. **`task-573` (`pg_sleep` deserialization)**: `SELECT pg_sleep(0.15)` returns `void` which `@prisma/adapter-pg` rejects (`P2010`). Fixed with `pg_sleep(0.15)::text`.
5. **`task-585` (`pg_hba.conf` monitoring)**: Host-side `cloud_bootstrap` monitoring connection was rejected by `pg_hba.conf` (`172.19.0.1`). Fixed by querying `pg_stat_activity` via container-local `docker exec` (`cloud_bootstrap` over `127.0.0.1`).
6. **`task-595` (`Copy-Item` order)**: Duplicate `Copy-Item` before `New-Item` in failure-fixture setup. Fixed.

---

## 8. Main Preservation, Resource Usage & Cleanup Evidence

- **Main Container ID**: `9949ec321b2e5d6d88bea6f46e1ed8a78b68169695d7816b3af22144c0a2ab56` (unchanged).
- **Main StartedAt**: `2026-11-27T17:13:17.3426441Z` (unchanged); **RestartCount**: `0`; **Health**: `running|healthy`.
- **Main `.env` SHA256**: `0859AF32DEE14929D8056CDC6DD650F78AACF926E840959CEC0131E168ED8881` (unchanged).
- **Main Role & Schema/ACL Fingerprints**: Unchanged before and after all tests; `Main Verify` passed (`task-603.log`).
- **Inventory & Cleanup**: Exact `4` original containers and `4` original volumes intact; `.env.prisma-test` absent (`False`), port `55432` not listening (`False`).

---

## 9. Acceptance Matrices (`AC-01`–`AC-35` & `INT-01`–`INT-20`)

- **AC-01..AC-35**: `PASS` (`35/35`).
- **INT-01..INT-20**: `PASS` (`20/20`).
- **Production Packaging Boundary (`elkjs` EPL-2.0 exclusion)**: **PENDING** (tracked production deployment blocker; does not block local development acceptance).

---

## 10. Known Limitations & Recommended Next Action

- **Limitations**: Windows-only runtime verification (Linux container runtime for `@cloud/api` not yet tested); `EPL-2.0` `elkjs` dev/peer exclusion must be verified during production Docker packaging; `Main` cluster still has `data_checksums = off`.
- **Recommended Next Action**: Independent security review of [PRISMA_INTEGRATION_REVIEW_BUNDLE.txt](file:///d:/developer-cloud/infrastructure/database/PRISMA_INTEGRATION_REVIEW_BUNDLE.txt); upon acceptance, advance PostgreSQL milestone tracker to `17/21` (`81.0%`) and proceed to **Sprint 0.2.4.8** (application database readiness/health integration).
