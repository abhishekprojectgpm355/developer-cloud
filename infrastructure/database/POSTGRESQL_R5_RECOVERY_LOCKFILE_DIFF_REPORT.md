# PostgreSQL R5 Recovery Lockfile Diff Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R1-E` | **Date (UTC):** `2026-11-28` | **Status:** `REGENERATED ONCE`

## 1. Three-Way Lockfile Comparison

| Stage | Size (Bytes) | SHA-256 |
| --- | --- | --- |
| **Pre-R5-A (`r5-a-rollback-snapshot`)** | `99,476` | `48D5984E7A5CBD64D2141F318AD0E610DAEC4C14B28B9F0F93B19F418A50BC28` |
| **R5-A HOLD (`r5-a-r1-recovery-snapshot`)** | `99,799` | `B94B9E06AB18CD03262BF26B64311085827979C15512D025569D7B684C3F1890` |
| **R5-A-R1 (`pnpm-lock.yaml`)** | `99,687` | `A6D392F25FD150549ECEA0CF9D84356720F351001A41E1C5192DC4749446EE42` |

## 2. Diff Classification (`R5-A HOLD` → `R5-A-R1`)

- **Command:** `pnpm install --lockfile-only --prefer-offline` (`exit 0`, `3.8s`, `pnpm v10.11.0`).
- **Removed devDependency edge:** `@cloud/database-migrations: link:../database-migrations` removed from `packages/database` `devDependencies`.
- **Optional peer binding:** **UNCHANGED** — `@prisma/client@7.10.1` in `packages/database` still binds `prisma@7.10.1(...)`.
- **Versions / Integrity / Registry / Lifecycle / Overrides:** Zero unexpected changes.
