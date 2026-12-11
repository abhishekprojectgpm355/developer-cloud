# PostgreSQL R5 pnpm Peer Resolution Diagnosis Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R2-C` | **Date (UTC):** `2026-11-28` | **Status:** `DIAGNOSED`

## 1. Observed Metadata & Lockfile Settings

- **Approved `pnpm`:** `10.11.0` (`engine-strict=true`, `save-exact=true` in `.npmrc`).
- **Lockfile `settings` ([pnpm-lock.yaml](file:///d:/developer-cloud/pnpm-lock.yaml#L3-L5)):** `autoInstallPeers: true`, `excludeLinksFromLockfile: false`.
- **Effective `.npmrc`:** `auto-install-peers=undefined`, `resolve-peers-from-workspace-root=undefined`, `dedupe-peer-dependents=undefined`.
- **`@prisma/client@7.10.1` `package.json`:** `peerDependencies: {"prisma":"*","typescript":">=5.4.0"}`, `peerDependenciesMeta: {"prisma":{"optional":true},"typescript":{"optional":true}}`.
- **`prisma@7.10.1` `package.json`:** `dependencies: {"@prisma/dev":"0.24.17","@prisma/studio-core":"0.33.0","mysql2":"3.24.4","postgres":"3.4.7","@prisma/config":"7.10.1","@prisma/engines":"7.10.1"}`.

## 2. Verified Root Cause (`E0` – `E4`)

- `E0` (Control) reproduced `@prisma/client@7.10.1(prisma@7.10.1(...))(typescript@5.8.3)`.
- `E1` (`resolve-peers-from-workspace-root=false`), `E2` (`auto-install-peers=false`), `E3` (both `false`), and `E4` (fresh lockfile resolution with no prior `pnpm-lock.yaml` and both `false`) **all** produced the exact same `@prisma/client@7.10.1(prisma@7.10.1(...))(typescript@5.8.3)` binding.
- **Conclusion:** In `pnpm 10.11.0`'s shared-workspace peer resolver, when `prisma@7.10.1` is present in any workspace package (`packages/database-migrations`), `@prisma/client@7.10.1`'s optional `prisma: *` peer is resolved against the shared workspace dependency graph even with `auto-install-peers=false` and `resolve-peers-from-workspace-root=false`.
