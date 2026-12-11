# PostgreSQL R5 Optional Peer Isolation Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A8` / `R5-A-R3-F` | **Date (UTC):** `2026-11-28` | **Status:** `ISOLATED VIA INDEPENDENT RUNTIME BOUNDARY (R5-A8 HISTORICAL PRESERVED)`

## 1. Observed Lockfile Peer Resolution (`pnpm-lock.yaml` L85–L87, L1930)

In `packages/database`:
- `@prisma/client@7.10.1` still resolves to:
  `@prisma/client@7.10.1(prisma@7.10.1(@types/node@24.19.4)(@types/react-dom@19.1.5(@types/react@19.1.6))(@types/react@19.1.6)(react-dom@19.1.1(react@19.1.1))(react@19.1.1)(typescript@5.8.3))(typescript@5.8.3)`
- Because `prisma@7.10.1` remains bound as an optional peer of `@prisma/client@7.10.1` in `packages/database`, `@prisma/studio-core@0.33.0` and `elkjs@0.11.1` remain reachable in the `@cloud/database` / `@cloud/api` lockfile closure.

## 2. Root Cause & Smallest Proposed Correction

1. **Root Cause:** `packages/database/package.json` retained `"@cloud/database-migrations": "workspace:*"` in `devDependencies` (which depends on `prisma@7.10.1`), and `pnpm` resolved `@prisma/client`'s optional `prisma` peer from that workspace/lockfile closure.
2. **Smallest Proposed Correction (Awaiting Approval):**
   - Remove `"@cloud/database-migrations": "workspace:*"` from `packages/database/package.json` `devDependencies` (orchestrate `prisma generate` via root `package.json` `build`/`typecheck` scripts instead).
   - If `pnpm` still binds `prisma` from the sibling workspace package during `--lockfile-only`, add a narrowly scoped `pnpm.peerDependencyRules.ignoreMissing` or `resolvePeersFromWorkspaceRoot=false` proposal for explicit review before the next single lockfile regeneration.
3. **Action Taken:** Stopped immediately per `R5-A8` without repeated lockfile regeneration, manual `node_modules` deletion, or `R5-A9`–`R5-A12` execution.
