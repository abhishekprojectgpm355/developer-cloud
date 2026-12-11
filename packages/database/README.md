# `@cloud/database`

Private server-side PostgreSQL & Prisma ORM (`7.10.1`) workspace package for Developer Cloud.

## Architecture

- **Prisma 7 Rust-free client** (`provider = "prisma-client"`, `moduleFormat = "cjs"`, custom output `src/generated/prisma`) compiled to CommonJS for NestJS (`@cloud/api`) compatibility.
- **Driver adapter**: `@prisma/adapter-pg@7.10.1` backed by an explicit, single-owner `pg.Pool` (`pg@8.23.1`).
- **Frontend isolation**: `@cloud/web` (`apps/web`) does not depend on `@cloud/database` and must never import database code or `NEXT_PUBLIC_` database credentials.

## Dependency Versions

- Runtime: `@prisma/client@7.10.1`, `@prisma/adapter-pg@7.10.1`, `pg@8.23.1`
- Dev: `prisma@7.10.1`, `@types/pg@8.23.1`, `typescript@5.8.3`
- Security override in root `package.json`: `"@prisma/config@7.10.1>effect": "3.22.1"` (`CVE-2026-121707` / `GHSA-7589-6fvf-x4pw` remediation).

## Credential Separation

Three strictly separated PostgreSQL roles:

1. `cloud_app` (runtime only): loaded via `loadRuntimeDatabaseConfig()`. Never requires migration or bootstrap credentials. Rejects `cloud_bootstrap`, `cloud_migrator`, and conflicting `DATABASE_URL` / `PRISMA_MIGRATION_DATABASE_URL`.
2. `cloud_migrator` (migrations only): loaded via `loadMigrationDatabaseConfig()` or `infrastructure/database/scripts/prisma-migrate.ps1`. Owns schema `cloud`; remains `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOREPLICATION`, `NOBYPASSRLS`.
3. `cloud_bootstrap` (infrastructure bootstrap only): forbidden in both runtime and migration Prisma configs.

## Connection Lifecycle & Pool Budget

Local development defaults (`loadRuntimeDatabaseConfig`):
- `max`: `5` (within `cloud_app` connection limit `20` and cluster `max_connections = 50`)
- `connectionTimeoutMillis`: `5000`
- `idleTimeoutMillis`: `30000`
- `options`: `-c search_path=cloud`

Connections are not opened at module import time. Call `await db.close()` on shutdown (disconnects `PrismaClient` first, then drains `pg.Pool`).

## Workflows

```powershell
# Offline validation & deterministic client generation (no live DB required)
pnpm --filter @cloud/database validate
pnpm --filter @cloud/database generate

# Typecheck, build, and unit tests
pnpm --filter @cloud/database typecheck
pnpm --filter @cloud/database build
pnpm --filter @cloud/database test
```

## Migration Approval Workflow

- `prisma.config.ts` does **not** auto-load `.env` and uses an inert offline placeholder (`offline_placeholder_do_not_use`) when `PRISMA_MIGRATION_DATABASE_URL` is unset.
- Deployment-style migrations use `prisma migrate deploy` exclusively via `infrastructure/database/scripts/prisma-migrate.ps1` (which currently permits only the disposable `PrismaTest` target and rejects `Main`).
- Never use `prisma db push` or `prisma migrate reset` on `Main`, and never run migrations during API startup.
- Note: A local privileged operator with direct `.env` access could manually invoke `prisma` with custom env vars; wrapper enforcement protects standard automation and CI/CD paths.

## Known Limitations & Troubleshooting

- **Generated artifacts**: `src/generated/prisma/` is gitignored and regenerated deterministically by `pnpm --filter @cloud/database generate`.
- **Credential errors**: `loadRuntimeDatabaseConfig` / `loadMigrationDatabaseConfig` throw sanitized messages without echoing passwords or connection URLs. Verify `POSTGRES_HOST=127.0.0.1`, `POSTGRES_DB=developer_cloud`, `POSTGRES_PORT` (`5432` or `55432`), and role-specific `POSTGRES_APP_*` / `POSTGRES_MIGRATOR_*` variables.
