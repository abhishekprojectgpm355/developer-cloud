#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROD_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
ENV_FILE="${PROD_DIR}/.env.production"
LOCK_FILE="/tmp/devcloud-prod-migrate.lock"

"${SCRIPT_DIR}/validate-config.sh" "${ENV_FILE}"

echo "Starting core data services..."
docker compose -f "${PROD_DIR}/compose.yaml" --env-file "${ENV_FILE}" up -d postgres customer-postgres valkey keycloak-postgres seaweedfs registry

echo "Running locked Prisma database migrations..."
exec 9>"${LOCK_FILE}"
flock -n 9 || { echo "ERROR: Another migration is already running." >&2; exit 1; }
docker compose -f "${PROD_DIR}/compose.yaml" --env-file "${ENV_FILE}" --profile migrate run --rm migrate
flock -u 9

echo "Starting control plane and ingress services..."
docker compose -f "${PROD_DIR}/compose.yaml" --env-file "${ENV_FILE}" up -d
echo "Production stack started."
