# PostgreSQL R5 Optional Peer Recovery Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R1-F` | **Date (UTC):** `2026-11-28` | **Status:** `HOLD — OPTIONAL PEER STILL BOUND`

## 1. Corrective Boundary Change Applied (`R5-A-R1-C`)

- Removed `"@cloud/database-migrations": "workspace:*"` from [packages/database/package.json](file:///d:/developer-cloud/packages/database/package.json) `devDependencies`.
- Verified `@cloud/database` has **zero** references to `@cloud/database-migrations` or `prisma` in `dependencies`, `devDependencies`, `optionalDependencies`, or `peerDependencies`.

## 2. Observed Lockfile Peer Resolution (`R5-A-R1-F`)

After one lockfile regeneration (`pnpm install --lockfile-only --prefer-offline`, `99,687` B, `SHA256=A6D392F25FD150549ECEA0CF9D84356720F351001A41E1C5192DC4749446EE42`), [pnpm-lock.yaml](file:///d:/developer-cloud/pnpm-lock.yaml#L85-L87) **still** binds:

- `packages/database` → `@prisma/client@7.10.1(prisma@7.10.1(@types/node@24.19.4)(@types/react-dom@19.1.5(@types/react@19.1.6))(@types/react@19.1.6)(react-dom@19.1.1(react@19.1.1))(react@19.1.1)(typescript@5.8.3))(typescript@5.8.3)`
- Transitive closure through `prisma@7.10.1` (`L2798+`) → `@prisma/studio-core@0.33.0` → `elkjs@0.11.1` (`EPL-2.0`).

## 3. Root Cause & Smallest Proposed Correction

- **Why it persisted:** `pnpm` `10.11.0` uses default `autoInstallPeers=true` and `resolvePeersFromWorkspaceRoot=true` (both `undefined` in `.npmrc`), which automatically binds `@prisma/client@7.10.1`'s optional `prisma: *` peer when `prisma@7.10.1` exists in the workspace (`packages/database-migrations`).
- **Action Taken:** Stopped immediately per `R5-A-R1-F` without executing `R5-A-R1-G`–`K` or altering `.npmrc` / `peerDependencyRules`.
- **Smallest Proposed Correction (Updated in `R5-A-R2`):**
  - Isolated experiments `E1`–`E4` proved that `auto-install-peers=false` and `resolve-peers-from-workspace-root=false` (even on a fresh lockfile) do **not** unbind `prisma@7.10.1` inside the shared workspace. See [POSTGRESQL_R5_PEER_CONFIGURATION_RECOMMENDATION.md](file:///d:/developer-cloud/infrastructure/database/POSTGRESQL_R5_PEER_CONFIGURATION_RECOMMENDATION.md) for the recommended separate runtime dependency-resolution boundary fallback.
