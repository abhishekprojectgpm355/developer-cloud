# PostgreSQL R5 Artifact Boundary Design

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-P1-H` | **Date (UTC):** `2026-11-28` | **Status:** `DESIGN ONLY`

## 1. API Runtime Artifact (`@cloud/api` + `@cloud/database`)

- **Contents:** Compiled `apps/api/dist/*`, `packages/database/dist/*` (including `dist/generated/prisma/*`), and Linux `--prod` `node_modules` (`@nestjs/*`, `@prisma/client`, `@prisma/adapter-pg`, `pg`, etc.).
- **Credentials:** `cloud_app` runtime credentials only (injected at runtime; never baked into image).
- **Explicit Exclusions:**
  - `prisma` CLI, `@prisma/dev`, `@prisma/engines`, `@prisma/studio-core`, `elkjs@0.11.1` (to be verified by actual artifact inspection in future execution stage).
  - Migration credentials, `cloud_bootstrap` credentials, `.env*` files, test fixtures, security scanner binaries (`trivy.exe`, `syft.exe`, `cosign.exe`), scanner caches, backup dumps, devDependencies.

## 2. Migration Artifact (`@cloud/database-migrations`)

- **Contents:** `prisma@7.10.1` CLI, `prisma.config.ts`, `prisma/schema.prisma`, approved `prisma/migrations/*`, and migration wrapper scripts.
- **Credentials:** `cloud_migrator` credentials only (`PRISMA_MIGRATION_DATABASE_URL`).
- **Rules:**
  - Must **never** contain `cloud_bootstrap` credentials.
  - Must **never** run migrations automatically during API container startup.
  - Conditional license obligations (`prisma` / `elkjs` `EPL-2.0` / `@prisma/studio-core`) must still be reviewed for the migration tooling artifact under R4.
