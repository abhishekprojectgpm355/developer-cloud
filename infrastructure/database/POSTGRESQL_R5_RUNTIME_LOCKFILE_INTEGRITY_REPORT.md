# PostgreSQL R5 Runtime Lockfile Integrity Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R4` | **Date (UTC):** `2026-11-28` | **Status:** `PASS`

## 1. Lockfile Fingerprints Preserved

- **Development Lockfile:** `99,687` bytes | `SHA256=A6D392F25FD150549ECEA0CF9D84356720F351001A41E1C5192DC4749446EE42`
- **Independent Runtime Lockfile:** `32,763` bytes | `SHA256=446A4599ACA7167172EAF1B1A407EEC35AF07C229F886878375F19E648CACBE6`

## 2. Graph & Registry/Audit Evidence

- **Version / Integrity / Registry Drift:** Zero unauthorized runtime code package drift (`@prisma/client@7.10.1`, `@prisma/adapter-pg@7.10.1`, `pg@8.23.1`, `@nestjs/*@11.1.18`, `reflect-metadata@0.2.2`, `rxjs@7.8.2` all match dev); `2` transitive type-only packages (`@types/node@26.6.11` + `undici-types@8.9.0`, vs `24.19.4` in dev `devDependencies`) appeared because `devDependencies` were excluded from the runtime boundary. `prisma`, `@prisma/studio-core`, `elkjs`, `@cloud/database-migrations`, and CLI-only schema engines are absent.
- **Network Access Classification (`R5-A-R4` §8):** `--prefer-offline` during `pnpm install --lockfile-only` / `--prod` permits registry fallback on cache miss (`task-1946` showed `reused 119, downloaded 2`), so strict air-gapped offline execution is **not** claimed; `pnpm audit` (`DevAuditExit=0`, `DevProdAuditExit=0`, `RuntimeProdAuditExit=0`) queried the configured npm registry (`https://registry.npmjs.org/`).
