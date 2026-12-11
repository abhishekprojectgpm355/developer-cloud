#!/usr/bin/env bash
set -euo pipefail
COMPOSE_FILE="$(cd "$(dirname "$0")/.." && pwd)/docker-compose.yml"
ENV_FILE="$(cd "$(dirname "$0")/.." && pwd)/.env.production"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "ERROR: Missing $ENV_FILE. Copy .env.production.example and populate secrets." >&2
  exit 1
fi

echo "Validating Compose configuration..."
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" config -q

echo "Starting data services..."
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" up -d postgres valkey

echo "Running explicit migration job..."
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" --profile migrate run --rm migrate

echo "Starting control plane & gateway..."
docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" up -d api worker web traefik registry
echo "Startup complete. Run deploy-status.sh to inspect health."
