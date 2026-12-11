# PostgreSQL R5 Independent Runtime Boundary Design

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R3-C` | **Date (UTC):** `2026-11-28` | **Status:** `VALIDATED (WINDOWS POC)`

## 1. Boundary Layout (`infrastructure/security/reports/r5-a-r3-runtime-boundary/`)

- **Root:** `package.json` (`developer-cloud-runtime`, `private: true`, `packageManager: pnpm@10.11.0`, `engines.node: ">=24.0.0 <25.0.0"`, `pnpm.overrides` with `@nestjs/platform-express@11.1.18>multer: 2.5.0`)
- **Workspace Config:** `pnpm-workspace.yaml` (`apps/*`, `packages/*`), `.npmrc` (`engine-strict=true`, `save-exact=true`)
- **Lockfile:** `pnpm-lock.yaml` (`32,763` bytes, `SHA256=446A4599ACA7167172EAF1B1A407EEC35AF07C229F886878375F19E648CACBE6`)
- **API Package:** `apps/api/package.json` + `apps/api/dist/`
- **Database Runtime Package:** `packages/database/package.json` + `packages/database/dist/` (including `dist/generated/prisma/*`)

## 2. Isolation Guarantees

- Excluded from runtime boundary: `packages/database-migrations`, `prisma` CLI, `@prisma/studio-core`, `elkjs`, `devDependencies`, `.env*`, and `node_modules` links to the development workspace.
- Zero symlinks/junctions escaping the runtime boundary.
