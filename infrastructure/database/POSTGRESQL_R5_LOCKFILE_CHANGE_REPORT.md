# PostgreSQL R5 Lockfile Change Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A7` | **Date (UTC):** `2026-11-28` | **Status:** `REGENERATED ONCE — PEER BINDING RETAINED`

## 1. Lockfile Comparison

- **Command:** `pnpm install --lockfile-only --prefer-offline` (`exit 0`, `4s`, `pnpm v10.11.0`, `Scope: all 5 workspace projects`)
- **Old `pnpm-lock.yaml`:** `99,476` bytes | `SHA256=48D5984E7A5CBD64D2141F318AD0E610DAEC4C14B28B9F0F93B19F418A50BC28`
- **New `pnpm-lock.yaml`:** `99,799` bytes | `SHA256=B94B9E06AB18CD03262BF26B64311085827979C15512D025569D7B684C3F1890`
- **Total Diff Lines:** `13`

## 2. Classification of Differences

| Category | Observed Change |
| --- | --- |
| **New workspace importer** | `packages/database-migrations` added (`dependencies: prisma@7.10.1(...)`, `devDependencies: @types/node@24.19.4, typescript@5.8.3`) |
| **New devDependency edge** | `packages/database` `devDependencies` added `@cloud/database-migrations: link:../database-migrations` |
| **Removed devDependency edge** | `prisma: 7.10.1` removed from `packages/database` `devDependencies` |
| **Optional peer binding (`@prisma/client`)** | **UNCHANGED** — `packages/database` still binds `@prisma/client@7.10.1(prisma@7.10.1(...))(typescript@5.8.3)` |
| **Package versions / integrity / registry / lifecycle** | Zero version, integrity hash, registry, or lifecycle changes |
