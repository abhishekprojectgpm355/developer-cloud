# Developer Cloud — Production Operations Guide

All Linux operational scripts reside in `infrastructure/production/scripts/`:

| Script | Purpose | Safety Behavior |
|---|---|---|
| `preflight.sh` | Verifies Linux OS, Docker, Compose v2, RAM, and `gVisor` (`runsc`) | Read-only check; warns/fails on missing prerequisites |
| `validate-config.sh` | Runs `production-guard.js` + `docker compose config -q` | Fail-closed; never prints secrets |
| `install.sh [--dry-run]` | Runs preflight + config validation + builds images | Supports `--dry-run`; never deletes data |
| `start.sh` | Starts data services, runs `flock`-locked Prisma migrations, starts stack | Migration lock prevents concurrent schema races |
| `stop.sh` | Runs `docker compose down` | Never passes `-v`; preserves all volumes |
| `status.sh` | Shows `compose ps`, API `/health/ready`, and Docker disk usage | Read-only |
| `upgrade.sh [--dry-run]` | Validates config, builds, runs locked migrations, restarts | Supports `--dry-run`; requires pre-upgrade backup |
| `backup-config.sh` | Archives `compose.yaml`, `config/`, and `scripts/` (`0700`) | Excludes `.env.production` secrets (escrow in KMS/vault) |
| `collect-diagnostics.sh` | Collects `compose ps`, redacted service logs, `docker info` | Excludes `.env.production` |
