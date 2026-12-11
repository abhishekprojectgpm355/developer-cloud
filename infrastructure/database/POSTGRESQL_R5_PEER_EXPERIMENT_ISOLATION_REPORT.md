# PostgreSQL R5 Peer Experiment Isolation Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R2-D` / `R5-A-R2-E` / `R5-A-R2-F` | **Date (UTC):** `2026-11-28` | **Status:** `ALL SHARED-WORKSPACE EXPERIMENTS RETAINED BINDING`

## 1. Experiment Boundary (`R5-A-R2-D`)

- **Isolated Root:** `infrastructure/security/reports/r5-a-r2-experiments/` (ignored by `.gitignore`; outside `pnpm-workspace.yaml` `apps/*` and `packages/*`; ownership manifest `OWNERSHIP_MANIFEST.txt`; zero `.env*`, dumps, `node_modules`, or scanner binaries).

## 2. Experiment Results (`E0` – `E4`)

| Exp | Effective Config | Exit | Duration | Lockfile Size | Lockfile SHA-256 | `@prisma/client` in `packages/database` | `elkjs` in `db`/`api` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `E0` | Default (`autoInstallPeers: true`) | `0` | `0.66s` | `99,687` | `A6D392F25FD150549ECEA0CF9D84356720F351001A41E1C5192DC4749446EE42` | `7.10.1(prisma@7.10.1(...))(typescript@5.8.3)` | **Present** (`db=158`, `api=254`) |
| `E1` | `resolve-peers-from-workspace-root=false` | `0` | `0.58s` | `99,687` | `A6D392F25FD150549ECEA0CF9D84356720F351001A41E1C5192DC4749446EE42` | `7.10.1(prisma@7.10.1(...))(typescript@5.8.3)` | **Present** |
| `E2` | `auto-install-peers=false` | `0` | `3.89s` | `99,688` | `5516778D0DF1C949ACA3E94F57B9937226B990C5E31523F0331DD2F1ECB214CD` | `7.10.1(prisma@7.10.1(...))(typescript@5.8.3)` | **Present** |
| `E3` | Both `false` | `0` | `4.58s` | `99,688` | `5516778D0DF1C949ACA3E94F57B9937226B990C5E31523F0331DD2F1ECB214CD` | `7.10.1(prisma@7.10.1(...))(typescript@5.8.3)` | **Present** |
| `E4` | Fresh lockfile (`pnpm-lock.yaml.orig` preserved), both `false` | `0` | `4.20s` | `99,688` | `5516778D0DF1C949ACA3E94F57B9937226B990C5E31523F0331DD2F1ECB214CD` | `7.10.1(prisma@7.10.1(...))(typescript@5.8.3)` | **Present** (`db=158`, `api=254`, `mig=138`, `web=55`) |
