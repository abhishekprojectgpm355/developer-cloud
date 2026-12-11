# Developer Cloud — Production Deployment Guide

## 1. Prerequisites
- Target Ubuntu Server 24.04 LTS (x86-64) with Docker Engine + Docker Compose v2 plugin and `runsc` (gVisor) configured for `REQUIRE_GVISOR=true`.
- Authorized public domains (`CONSOLE_DOMAIN`, `API_DOMAIN`, `STATIC_APPS_DOMAIN`, `CONTAINER_APPS_DOMAIN`, `KEYCLOAK_PUBLIC_HOSTNAME`) pointing to the host public IPv4.
- Offsite S3-compatible or encrypted backup destination (`BACKUP_DESTINATION_URI`).

## 2. Packaging Artifacts
- `deploy/docker/Dockerfile.services` (multi-stage, pinned `node:24-alpine@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54`): targets `api`, `worker`, `runtime-agent`, `build-agent`, `migrate`.
- `deploy/docker/Dockerfile.web` (pinned `node:24-alpine@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54`): target `web`.
- Upstream cosign signature verification of base images remains a commercial release gate on Linux CI.

## 3. Installation & Startup Sequence
1. Copy `infrastructure/production/.env.example` to `infrastructure/production/.env.production` and populate all secrets/domains (never commit `.env.production`).
2. Run preflight & fail-closed validation:
   ```bash
   ./infrastructure/production/scripts/preflight.sh
   ./infrastructure/production/scripts/validate-config.sh
   ```
3. Build production images:
   ```bash
   ./infrastructure/production/scripts/install.sh --dry-run
   ./infrastructure/production/scripts/install.sh
   ```
4. Start data services, execute `flock`-locked Prisma migrations (`migrate` profile), and start control-plane + ingress services:
   ```bash
   ./infrastructure/production/scripts/start.sh
   ```
5. Verify readiness:
   ```bash
   ./infrastructure/production/scripts/status.sh
   ```

## 4. Upgrade & Rollback Limitations
- **Upgrades:** Run `./infrastructure/production/scripts/upgrade.sh` after taking an offsite database and encryption-key backup (`backup-config.sh` + DB dump).
- **Rollback limitations:** Forward-only SQL schema migrations are not automatically reversed on image rollback; restore from the pre-upgrade PostgreSQL backup if a schema-breaking rollback is required.
