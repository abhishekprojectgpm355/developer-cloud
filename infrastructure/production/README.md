# Developer Cloud Production Deployment Foundation

This directory contains the dedicated **single-node Ubuntu Server 24.04 LTS** production Compose definition, fail-closed environment template, edge proxy configs, and operational scripts.

> **Important:** Do **not** run these scripts against the local Windows development environment or local customer databases. High availability is not provided on a single-node deployment.

## Quick Flow on Target Ubuntu 24.04 LTS Host
1. Copy `.env.example` to `.env.production` and populate all `REPLACE_WITH_*` values.
2. Run `./scripts/preflight.sh` and `./scripts/validate-config.sh`.
3. Run `./scripts/install.sh --dry-run` (review) then `./scripts/install.sh`.
4. Run `./scripts/start.sh` (runs locked Prisma migrations, then starts services).
5. Check `./scripts/status.sh`.
