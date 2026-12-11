# PostgreSQL R5 Peer Configuration Recommendation

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R2-H` | **Date (UTC):** `2026-11-28` | **Status:** `FALLBACK DESIGN RECOMMENDED (HOLD)`

## 1. Rejected Shared-Workspace Configurations

- **`E1` (`resolve-peers-from-workspace-root=false`):** Rejected — failed to prevent `@prisma/client@7.10.1(prisma@7.10.1(...))` binding.
- **`E2` (`auto-install-peers=false`):** Rejected — failed to prevent `@prisma/client@7.10.1(prisma@7.10.1(...))` binding.
- **`E3` / `E4` (Combined `false`, even on fresh lockfile):** Rejected — failed to prevent `@prisma/client@7.10.1(prisma@7.10.1(...))` binding because `pnpm 10.11.0` resolves optional peers against `prisma@7.10.1` present in the shared workspace (`packages/database-migrations`).
- **`peerDependencyRules.ignoreMissing`, `packageExtensions`, `patchedDependencies`, manual `node_modules` deletion:** Explicitly rejected per policy.

## 2. Recommended Fallback: Separate Runtime Dependency-Resolution Boundary

Because shared-workspace `pnpm` resolution cannot isolate `@prisma/client` from `prisma` while `@cloud/database-migrations` resides in the same resolved lockfile boundary, implement **Priority 4 (Separate Runtime Dependency-Resolution Boundary)** in the next approved stage (not implemented in `R5-A-R2`):

1. **Preserve current source separation:** Keep `@cloud/database` (runtime) and `@cloud/database-migrations` (`prisma` CLI) as separate packages.
2. **Dedicated runtime packaging manifest & lockfile (Linux build stage):** Resolve `@cloud/api` + `@cloud/database` in a dedicated runtime workspace/staging boundary that excludes `packages/database-migrations` (with exact approved versions `prisma/client 7.10.1`, `@prisma/adapter-pg 7.10.1`, `pg 8.23.1`, NestJS `11.1.18`, and all approved `pnpm.overrides` preserved).
3. **Include generated Prisma runtime assets:** Copy compiled `packages/database/dist` (including `dist/generated/prisma/*`) and `apps/api/dist`, ensuring `@prisma/client/runtime/*` WASM assets are present without any `prisma` CLI, `@prisma/studio-core`, or `elkjs` in the runtime closure.
4. **Reproducible on Linux:** Install with `pnpm install --frozen-lockfile --prod` inside the Linux build stage without manual `node_modules` stripping.
