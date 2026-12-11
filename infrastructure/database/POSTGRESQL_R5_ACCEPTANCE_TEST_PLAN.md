# PostgreSQL R5 Acceptance Test Plan

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-P1-I` / `R5-A` | **Date (UTC):** `2026-11-28` | **Status:** `PLANNED (HOLD AT R5-A8)`

> **Platform Separation Rule:** Windows `node_modules` feasibility checks are **not** equivalent to Linux production artifact verification. All runtime and artifact checks below must execute against the actual built Linux production artifact in an isolated test lifecycle.

## Individual Acceptance Criteria

| ID | Criterion | Verification Method |
| --- | --- | --- |
| `R5-AT01` | Frozen dependency resolution | `pnpm install --frozen-lockfile` exits `0` without lockfile diff |
| `R5-AT02` | Source-only clean build | Clean `tsc` build of `@cloud/database` & `@cloud/api` from source |
| `R5-AT03` | Reproducible production packaging | `pnpm --filter @cloud/api deploy --prod` deterministic output |
| `R5-AT04` | Required generated Prisma client assets | Verify `dist/generated/prisma/*`, `@prisma/client/runtime/client.js`, `query_compiler_fast_bg.postgresql.js`, `query_compiler_fast_bg.postgresql.wasm-base64.js` present |
| `R5-AT05` | Production artifact startup | Container starts with non-root user & `cloud_app` env only |
| `R5-AT06` | Runtime module resolution | `node` resolves `@cloud/database`, `@prisma/client`, `@prisma/adapter-pg`, `pg` without errors |
| `R5-AT07` | Runtime identity | `verifyRuntimeIdentity()` confirms `developer_cloud`, `cloud`, `cloud_app` |
| `R5-AT08` | Prisma CRUD | Create/Read/Update/Delete via `VerifiedPrismaClient` succeeds |
| `R5-AT09` | Parameterized queries | `$queryRaw` tagged template parameterization succeeds |
| `R5-AT10` | Native array transactions | `$transaction([...])` commits atomically and rolls back on error |
| `R5-AT11` | Interactive transactions | `$transaction(async (tx) => ...)` commits and rolls back on error |
| `R5-AT12` | Pool max & acquire timeout | Bounded `pg.Pool` `max` and `connectionTimeoutMillis` enforced |
| `R5-AT13` | Migration metadata denial | `cloud_app` denied access to `_prisma_migrations` / DDL (`42501`) |
| `R5-AT14` | API health endpoints | `/api/v1/health/live` (`200`) and `/api/v1/health/ready` (`200`, `no-store`) |
| `R5-AT15` | Graceful shutdown | `SIGTERM` triggers `rawPrisma.$disconnect()` then `pool.end()` |
| `R5-AT16` | Connection cleanup | Zero leaked active connections in `pg_stat_activity` post-shutdown |
| `R5-AT17` | No migration CLI in API artifact | Absent: `node_modules/prisma`, `@prisma/dev`, `@prisma/engines` |
| `R5-AT18` | No Studio dependencies in API artifact | Absent: `@prisma/studio-core` |
| `R5-AT19` | No `elkjs` in API artifact | Absent: `elkjs` (`0.11.1` / `EPL-2.0`) |
| `R5-AT20` | No devDependencies | Absent: `typescript`, `tsx`, `@types/*`, `turbo` |
| `R5-AT21` | No privileged credentials | Absent: `cloud_bootstrap`, `cloud_migrator` passwords |
| `R5-AT22` | No environment files | Absent: `.env*` inside artifact |
| `R5-AT23` | No credential-bearing URLs | Absent: `DATABASE_URL`, `DIRECT_URL`, `PRISMA_MIGRATION_DATABASE_URL` |
| `R5-AT24` | Artifact SBOM | `syft.exe` (`v1.57.2`) SPDX JSON generated |
| `R5-AT25` | Artifact vulnerability scan | `trivy.exe` (`v0.76.2`) with fresh DB (`<24h`), zero findings suppressed |
| `R5-AT26` | Artifact license scan | `trivy.exe` license scan + notice review (no `EPL-2.0` in API artifact) |
