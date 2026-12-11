#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROD_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
ENV_FILE="${PROD_DIR}/.env.production"

echo "=== Upgrade Preflight ==="
"${SCRIPT_DIR}/validate-config.sh" "${ENV_FILE}"
echo "Ensure an offsite database & secret-key backup is completed before continuing."
if [[ "${1:-}" == "--dry-run" ]]; then
  echo "[DRY-RUN] Would build images, run locked migrations, and restart services."
  exit 0
fi

docker compose -f "${PROD_DIR}/compose.yaml" --env-file "${ENV_FILE}" build
"${SCRIPT_DIR}/start.sh"
"${SCRIPT_DIR}/status.sh"
