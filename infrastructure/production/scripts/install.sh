#!/usr/bin/env bash
set -euo pipefail

DRY_RUN=false
if [[ "${1:-}" == "--dry-run" ]]; then
  DRY_RUN=true
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROD_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

"${SCRIPT_DIR}/preflight.sh"
"${SCRIPT_DIR}/validate-config.sh" "${PROD_DIR}/.env.production"

if [[ "${DRY_RUN}" == "true" ]]; then
  echo "[DRY-RUN] Would create volumes and pull/build images for ${PROD_DIR}/compose.yaml"
  exit 0
fi

docker compose -f "${PROD_DIR}/compose.yaml" --env-file "${PROD_DIR}/.env.production" build --pull
echo "Production installation artifacts ready. Run ./scripts/start.sh to migrate and start."
