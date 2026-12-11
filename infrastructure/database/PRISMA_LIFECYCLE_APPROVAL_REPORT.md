# Developer Cloud — Prisma Lifecycle Approval, Workspace & Gate G Report

Date: 2026-11-28  
Sprint: `0.2.4.7` (Lifecycle Approval + Tasks D–F + Gate G Proposal)  
PostgreSQL Milestone Progress: `16/21` (`76.2%` — unchanged)

---

## 1. Exact Lifecycle Authorization & Script Hashes

- **Root `package.json` `pnpm` change**: Merged `"onlyBuiltDependencies": ["@prisma/engines", "prisma"]` while preserving `overrides` (`"@prisma/config@7.10.1>effect": "3.22.1"`, plus all 3 baseline overrides), `ignoredBuiltDependencies` (`["@nestjs/core"]`), `engine-strict=true`, and `save-exact=true`. `dangerouslyAllowAllBuilds` was **not** enabled.
- **Limitation**: `pnpm@10.11.0` `onlyBuiltDependencies` authorizes by package name rather than exact version; any future version bump requires renewed lifecycle review.
- **Lifecycle Script Hashes**:
  - `@prisma/engines@7.10.1/scripts/postinstall.js`: `1092` bytes, SHA256 `C4219FDAB06232498675A5372968A9EED209696A1A825C88CCC4F247A922F1B0`
  - `@prisma/engines@7.10.1/dist/scripts/postinstall.js`: `2967` bytes, SHA256 `85215E6E79BAF96F6B4DA48CDB86E743A6C4020E2C2DDECB9B7DD0AB39B6FA59`
  - `prisma@7.10.1/scripts/preinstall-entry.js`: `144` bytes, SHA256 `D6385B9ABAEE148D114260990EFB85507429831B8E57AD7610D7AFED08831DDA`
  - `prisma@7.10.1/preinstall/index.js`: `26559` bytes, SHA256 `F26026CC3616F1D95225672735451D480670130F1B9EDE61E1E2DE56A1519CAE`

## 2. Script Execution & Engine Integrity Evidence

- `pnpm rebuild @prisma/engines prisma`: exited `0`.
- `pnpm --filter @cloud/database exec prisma --version`: exited `0`; downloaded/verified `schema-engine-windows.exe` (`20791808` bytes, SHA256 `E6C4BB89D31F39F7AC601E264C998C0382C069DF8485FB8810D0BA8FA806EA4A`), engine commit `d1b3f377ca835d73fd50954a5e22128b9ebdd6b8`, `PSL: @prisma/prisma-schema-wasm 8.1.0-1.d1b3f377ca835d73fd50954a5e22128b9ebdd6b8`, `Query Compiler: enabled`.
- `PRISMA_*` process overrides: `0` found. Download source: Prisma official CDN (`binaries.prisma.sh` via `@prisma/fetch-engine`, SHA-256 verified by `@prisma/fetch-engine`).

## 3. Audits & License Findings

- `pnpm install --frozen-lockfile`: exited `0`.
- `pnpm audit`: `No known vulnerabilities found` (exit `0`).
- `pnpm audit --prod`: `No known vulnerabilities found` (exit `0`).
- `pnpm -r why effect`: all paths resolve to `effect@3.22.1`.
- **`postgres@3.4.7` (`Unlicense`)**: npm tarball declares `"license": "Unlicense"` in `package.json`; upstream `https://raw.githubusercontent.com/porsager/postgres/v3.4.7/UNLICENSE` fetched and verified (`The Unlicense`, public domain).
- **`graceful-fs@4.2.12` (`BlueOak-1.0.0`)**: verified `LICENSE.md`.
- **`elkjs@0.11.1` (`EPL-2.0`)**: `pnpm --filter @cloud/api list --depth Infinity --prod` shows `prisma` CLI → `@prisma/studio-core` → `elkjs` in the `--prod` peer tree via `@prisma/client` `peerDependencies: { prisma: "*" }`. `LIC-04` / `LIC-02` (production artifact exclusion) remains **PENDING** until deployment container packaging (`pnpm deploy --prod` / multi-stage build).

## 4. `@cloud/database` Workspace, Credential Separation & Migration Wrapper

- **Workspace Structure**:
  - `packages/database/package.json` (`@cloud/database`, private, `main: dist/index.js`, `exports: "."`)
  - `packages/database/tsconfig.json` (`CommonJS`, `strict: true`, `declaration: true`)
  - `packages/database/prisma/schema.prisma` (`provider = "prisma-client"`, `output = "../src/generated/prisma"`, `moduleFormat = "cjs"`, empty canonical schema — validated and generated cleanly with `0` dummy models!)
  - `packages/database/prisma.config.ts` (uses `PRISMA_MIGRATION_DATABASE_URL` or inert `offline_placeholder_do_not_use` for offline validate/generate; does not auto-load `.env`)
  - `packages/database/src/config.ts`, `src/client.ts`, `src/index.ts`, `src/tests/config.test.ts`, `README.md`
  - `.gitignore` updated with `packages/database/src/generated/`
- **Offline CLI, Build & CJS Execution**:
  - `pnpm --filter @cloud/database validate`: exit `0`
  - `pnpm --filter @cloud/database generate`: exit `0` (`18ms`)
  - `pnpm --filter @cloud/database typecheck`: exit `0`
  - `pnpm --filter @cloud/database build`: exit `0`
  - `pnpm --filter @cloud/database test` (compiled CJS `node --test dist/tests/*.test.js`): `6/6` PASS (exit `0`)
  - `pnpm --filter @cloud/api typecheck` & `build`: exit `0`
  - `pnpm --filter @cloud/web typecheck`: exit `0`
- **Migration Wrapper (`infrastructure/database/scripts/prisma-migrate.ps1`)**:
  - Rejects `Main` before invoking Prisma (`Unauthorized migration target 'Main'. Only disposable 'PrismaTest' is permitted in this sprint.`, exit `1`).

## 5. Main Preservation

- Container ID `9949ec321b2e5d6d88bea6f46e1ed8a78b68169695d7816b3af22144c0a2ab56`, `StartedAt` `2026-11-27T17:13:17.3426441Z`, `RestartCount=0`, `Health=running|healthy`, `.env` SHA256 `0859AF32DEE14929D8056CDC6DD650F78AACF926E840959CEC0131E168ED8881`, `Main Verify`: `9/9` stages PASS (`17.32s`).

## 6. Acceptance Criteria Summary

- `LIFE-01`..`LIFE-05`: **PASS**
- `SEC-01`..`SEC-04`: **PASS**
- `LIC-01`: **PASS** (`postgres@3.4.7` upstream UNLICENSE + `graceful-fs` BlueOak-1.0.0 verified)
- `LIC-02`: **PENDING** (production artifact exclusion of dev/peer `elkjs` deferred to deployment packaging)
- `COMPAT-01`..`COMPAT-05`: **PASS**
- `DB-01`..`DB-03`: **PASS**
- `SAFE-01`..`SAFE-03`: **PASS**
- `PLAN-01`: **PASS** (Gate G proposal below)

## 7. Proposed Approval Gate G — Disposable Prisma Integration Infrastructure

- **Compose Project**: `developer-cloud-prisma-test`
- **Container**: `developer-cloud-prisma-test-postgres-1`
- **Volume**: `developer-cloud-prisma-test_postgres_data` (`local` driver)
- **Network**: `developer-cloud-prisma-test_prisma_test_internal` (isolated bridge network; `Main` uses `developer-cloud_cloud_internal`)
- **Host Binding**: `127.0.0.1:55432->5432/tcp` (verified unused: `Port 55432 in use: False`)
- **Environment File**: `.env.prisma-test` (gitignored by `.env.*`, independent 64-hex credentials)
- **Label**: `developer-cloud.purpose=prisma-integration-test`
- **Image & Limits**: `postgres:17-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7`, `mem_limit: 1g`, `cpus: 1.0`, `shm_size: 128mb`, `--data-checksums`, `restart: "no"`, `no-new-privileges:true`
- **Preflight Capacity**: Windows FreeMem `1.7 GiB`, Docker VM `MemAvailable` `3,365,200 kB` (~`3.21 GiB`), Disk `C:` `156.26 GiB`, `D:` `9.12 GiB` (estimated disposable usage ~`60–80 MiB` for fresh PGDATA).
- **Strategy**: Add dedicated `PrismaTest` target profile to `target-config.ps1` + Compose override file `infrastructure/compose/compose.prisma-test.yaml`, initialize atomically via `bootstrap.ps1 -Mode Initialize -Target PrismaTest`, run Task H & Task I fixture migrations/failure tests/security regressions + Task J NestJS `@cloud/api` integration & pool tests, then perform ownership-verified cleanup of `.env.prisma-test`, `developer-cloud-prisma-test-postgres-1`, `developer-cloud-prisma-test_postgres_data`, and `developer-cloud-prisma-test_prisma_test_internal`.
