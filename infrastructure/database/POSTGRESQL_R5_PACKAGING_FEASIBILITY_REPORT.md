# PostgreSQL R5 Packaging Feasibility Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-P1-F` | **Date (UTC):** `2026-11-28` | **Status:** `COMPLETE (READ-ONLY)`

## 1. Approved Package Manager & Workspace Configuration

- **Installed `pnpm`:** `10.11.0` (bundled Node.js `v24.22.3`; `packageManager: "pnpm@10.11.0"` in [package.json](file:///d:/developer-cloud/package.json#L6)).
- **[.npmrc](file:///d:/developer-cloud/.npmrc):** `engine-strict=true`, `save-exact=true`.
- **`pnpm.onlyBuiltDependencies` ([package.json](file:///d:/developer-cloud/package.json#L30-L33)):** `["@prisma/engines", "prisma"]` (build/migration scripts only; not needed for API runtime when `generated/prisma` is already built).

## 2. `pnpm --filter @cloud/api deploy --prod` Behavior in pnpm 10.11.0

Inspected `pnpm deploy --help` (without executing `deploy`):
- **Workspace deployment (`pnpm 10`):** `pnpm deploy` in pnpm v10 defaults to requiring `injectWorkspacePackages=true` (or `--legacy` to use legacy workspace linking without `injectWorkspacePackages`).
- **Workspace & generated asset inclusion:** `@cloud/database` (`dist/`, including `dist/generated/prisma/*`) is included as a workspace dependency of `@cloud/api`.
- **Peer dependency resolution trap:** With `prisma@7.10.1` present in `packages/database` `devDependencies`, `pnpm-lock.yaml` binds `@prisma/client@7.10.1`'s optional `prisma` peer to `prisma@7.10.1`. Therefore `pnpm --filter @cloud/api deploy --prod` alone does **not** exclude `prisma`, `@prisma/studio-core`, or `elkjs` unless `prisma` is decoupled from `@cloud/database`'s `devDependencies` (see Strategy B in `POSTGRESQL_R5_PACKAGING_STRATEGY_COMPARISON.md`).
- **Platform & reproducibility:** `pnpm deploy --prod` run inside the Linux container build stage with `--frozen-lockfile` guarantees Linux-native resolution and lockfile reproducibility; Windows `node_modules` deployments are **not** valid Linux production artifacts.
