# PostgreSQL R5 Workspace Separation Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A` / `R5-A-R3` | **Date (UTC):** `2026-11-28` | **Status:** `VALIDATED (INDEPENDENT RUNTIME BOUNDARY POC)`

## 1. Completed File Separation (`R5-A3` – `R5-A6`)

- **Created:** [packages/database-migrations/package.json](file:///d:/developer-cloud/packages/database-migrations/package.json) (`@cloud/database-migrations`, `private: true`, `prisma: 7.10.1` in `dependencies`).
- **Moved from `packages/database/` to `packages/database-migrations/`:**
  - `prisma.config.ts` (`SHA256=8DBA5F1E83D860ADFE3587522F8F0249405C93BE1EB59C9FF9792CF830E7ACD9` — unchanged)
  - `prisma/schema.prisma`, `prisma/fixture/*`, `prisma/fixture-exec-fail/*` (all SQL & `migration_lock.toml` hashes 100% preserved; `generator client` `output` paths updated to target `../../database/src/generated/prisma*`).
- **Updated:**
  - [packages/database/package.json](file:///d:/developer-cloud/packages/database/package.json) (removed `prisma: 7.10.1` from `devDependencies`; added `@cloud/database-migrations: workspace:*` in `devDependencies`).
  - [prisma-migrate.ps1](file:///d:/developer-cloud/infrastructure/database/scripts/prisma-migrate.ps1) & [test-source-only-reproducibility.ps1](file:///d:/developer-cloud/infrastructure/database/scripts/test-source-only-reproducibility.ps1) (`AST_Errors=0`; `prisma-migrate.ps1 -DryRun` `PASS` for `Fixture` and `FixtureFail`).

## 2. Blocker at `R5-A8` & `R5-A-R1-F`

Regenerating `pnpm-lock.yaml` (`R5-A7`) preserved `@prisma/client@7.10.1(prisma@7.10.1(...))(typescript@5.8.3)` in `packages/database`, so execution stopped per `R5-A8` without running `R5-A9`–`R5-A12`.

In `R5-A-R1`, `@cloud/database-migrations` was removed from `packages/database/package.json` `devDependencies` and generation orchestration was moved to root [package.json](file:///d:/developer-cloud/package.json) and [turbo.json](file:///d:/developer-cloud/turbo.json); however, `R5-A-R1-F` confirmed `pnpm` (`10.11.0`) still binds optional peer `prisma@7.10.1` to `@prisma/client@7.10.1` via default `autoInstallPeers=true` / `resolvePeersFromWorkspaceRoot=true`. Execution stopped again at `R5-A-R1-F`.
