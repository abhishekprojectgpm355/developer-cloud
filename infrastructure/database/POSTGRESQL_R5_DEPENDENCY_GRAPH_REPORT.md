# PostgreSQL R5 Dependency Graph Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-P1-D` | **Date (UTC):** `2026-11-28` | **Status:** `COMPLETE (READ-ONLY)`

## 1. Exact Dependency Path (`pnpm-lock.yaml` & Workspace Manifests)

1. **`@cloud/api`** ([apps/api/package.json](file:///d:/developer-cloud/apps/api/package.json))
   - **Edge:** `@cloud/database: workspace:*` (`link:../../packages/database` in [pnpm-lock.yaml](file:///d:/developer-cloud/pnpm-lock.yaml#L24-L28)) — **Workspace dependency**.
2. **`@cloud/database`** ([packages/database/package.json](file:///d:/developer-cloud/packages/database/package.json))
   - **Direct `dependencies`:** `@prisma/adapter-pg@7.10.1`, `@prisma/client@7.10.1`, `pg@8.23.1` ([pnpm-lock.yaml](file:///d:/developer-cloud/pnpm-lock.yaml#L80-L90)).
   - **Direct `devDependencies`:** `prisma@7.10.1`, `typescript@5.8.3`, `@types/node@24.19.4`, `@types/pg@8.23.1` ([pnpm-lock.yaml](file:///d:/developer-cloud/pnpm-lock.yaml#L91-L103)).
3. **`@prisma/client@7.10.1`** ([pnpm-lock.yaml](file:///d:/developer-cloud/pnpm-lock.yaml#L532-L542), [L1917-L1922](file:///d:/developer-cloud/pnpm-lock.yaml#L1917-L1922))
   - **Direct dependency:** `@prisma/client-runtime-utils@7.10.1`.
   - **Optional peer dependencies (`peerDependenciesMeta.*.optional: true`):** `prisma: *` and `typescript: >=5.4.0`.
   - **Lockfile peer resolution:** Because `prisma@7.10.1` is a `devDependency` of `packages/database`, pnpm resolves the optional peer slot to `prisma@7.10.1(...)`, recorded under `optionalDependencies` in the lockfile snapshot.
4. **`prisma@7.10.1`** ([pnpm-lock.yaml](file:///d:/developer-cloud/pnpm-lock.yaml#L2798-L2814))
   - **Direct `dependencies`:** `@prisma/config@7.10.1`, `@prisma/dev@0.24.17`, `@prisma/engines@7.10.1`, `@prisma/studio-core@0.33.0`, `mysql2@3.24.4`, `postgres@3.4.7`.
   - **Optional dependency:** `typescript@5.8.3`.
5. **`@prisma/studio-core@0.33.0`** ([pnpm-lock.yaml](file:///d:/developer-cloud/pnpm-lock.yaml#L1993-L2010))
   - **Direct `dependencies`:** `elkjs@0.11.1` (`EPL-2.0`), `react@19.1.1`, `react-dom@19.1.1`, `@types/react@19.1.6`, `@visx/*`, `d3-array`, `d3-shape`, `@radix-ui/react-toggle`.

## 2. Lockfile Presence vs. Production Closure vs. Runtime Reachability

- **Lockfile presence:** `prisma@7.10.1`, `@prisma/studio-core@0.33.0`, and `elkjs@0.11.1` exist in `pnpm-lock.yaml`.
- **Installed production closure (`--prod`):** Because `packages/database` binds `@prisma/client@7.10.1`'s optional `prisma` peer to `prisma@7.10.1`, `pnpm` includes `prisma@7.10.1` -> `@prisma/studio-core@0.33.0` -> `elkjs@0.11.1` in `@cloud/database`'s resolved peer closure.
- **Runtime module reachability:** `0%` — neither `@cloud/api` nor `@cloud/database` imports `prisma`, `@prisma/studio-core`, or `elkjs` at runtime.
