# Developer Cloud v2.0 Local Preview — Sanitized Release File Inventory

This inventory lists the clean source, configuration, migration, compliance, operational script, and production deployment artifacts for **Developer Cloud v2.0 Local Preview** (not production-qualified).

## Explicitly Excluded (Sanitized)
- Real environment & secret files: `.env`, `.env.*` (except `.env.example` and `deploy/production/.env.production.example`), `deploy/production/secrets/registry.htpasswd`, `*.key`, `*.pem`, `*.p12`
- Customer data, local runtime state, Git repos & DB dumps: `.data/`, `artifacts/`, `infrastructure/backups/`, `*.dump`, `*.sql.gz`
- Dependencies & build/dev caches: `node_modules/`, `.next/`, `.turbo/`, `dist/`, `logs/`, `tmp/`, `coverage/`, `.git/`, `.playwright-mcp/`, `.serena/`, `*.log`, `*.bak`

---

## Included Artifacts

| Category | Path(s) | Purpose |
|---|---|---|
| **Root Config** | `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `turbo.json`, `.dockerignore`, `.gitignore`, `.node-version`, `.npmrc`, `.env.example`, `README.md` | Monorepo workspace definition, lockfile, Docker build exclusions, and operator docs |
| **Compliance** | `compliance/approved-licenses.json`, `dependency-licenses.json` | Approved dependency license policy and license inventory |
| **Control-Plane API** | `apps/api/` (`84` files) | NestJS API: auth, workspaces, RBAC, 5 cloud services, admin, MFA, beta gates, billing, health |
| **Web Frontend** | `apps/web/` (`80` files) | Next.js 15 dashboard, admin console (`/admin`, `/admin/beta`), docs, and public pages |
| **Worker** | `apps/worker/` (`8` files) | BullMQ provisioning, transactional outbox, and usage metering worker |
| **Runtime Agent** | `apps/runtime-agent/` (`7` files) | Isolated container execution HTTP agent (no Docker socket exposed to API/web/worker) |
| **Build Agent** | `apps/build-agent/` (`4` files) | Isolated approved-fixture container builder & registry pusher |
| **Database & Migrations** | `packages/database/` (`src/`), `packages/database-migrations/` (`28` files) | Prisma 7 schema (`67` tables), SQL migrations, and typed client wrapper |
| **Provisioning** | `packages/provisioning/` (`18` files) | Provider adapters and provisioning contracts |
| **SDK & CLI** | `packages/sdk/` (`6` files), `packages/cli/` (`5` files) | TypeScript SDK (`DeveloperCloudClient`) and `devcloud` CLI |
| **Examples** | `examples/` (`9` files) | Runnable quickstart scripts for all 5 cloud services |
| **Local PowerShell Scripts** | `scripts/local-start.ps1`, `scripts/local-status.ps1`, `scripts/local-stop.ps1` | Windows local startup, health status, and volume-preserving shutdown |
| **Local Infra Compose** | `infrastructure/compose/compose.yaml`, `infrastructure/seaweedfs/`, `infrastructure/customer-postgres/`, `infrastructure/static-hosting/`, `infrastructure/container-hosting/` | Local Docker service definitions and proxy/DNS/DB configs |
| **Production Dockerfiles** | `deploy/docker/Dockerfile.services`, `deploy/docker/Dockerfile.web` | Multi-stage production builds (`api` verified as `devcloud-api:prod-check`) |
| **Production Deploy Stack** | `deploy/production/docker-compose.yml`, `deploy/production/.env.production.example`, `deploy/production/scripts/*` | Production Compose, env template, config wizard, Ubuntu hardening, lifecycle scripts |
| **Traefik, Monitoring & Backup** | `deploy/traefik/*`, `deploy/monitoring/*`, `deploy/backup/*`, `deploy/RUNBOOKS.md`, `deploy/SPRINT_10F_B_CHECKLIST.md` | Production TLS proxy, Prometheus/alerting, restic backup/restore, runbooks, 10F-B checklist |
