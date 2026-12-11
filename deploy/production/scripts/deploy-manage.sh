#!/usr/bin/env bash
set -euo pipefail
COMPOSE_FILE="$(cd "$(dirname "$0")/.." && pwd)/docker-compose.yml"
ENV_FILE="$(cd "$(dirname "$0")/.." && pwd)/.env.production"

case "${1:-status}" in
  down)
    # Preserves all persistent volumes (never passes -v)
    docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" down --remove-orphans
    ;;
  status)
    docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" ps
    ;;
  upgrade)
    echo "PRE-UPGRADE CHECK: Ensure verified backup completed via deploy/backup/backup-all.sh before continuing!"
    docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" build --pull
    docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" --profile migrate run --rm migrate
    docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" up -d --remove-orphans
    ;;
  *)
    echo "Usage: $0 {status|down|upgrade}" >&2
    exit 1
    ;;
esac
