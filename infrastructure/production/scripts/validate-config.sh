#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROD_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
ROOT_DIR="$(cd "${PROD_DIR}/../.." && pwd)"
ENV_FILE="${1:-${PROD_DIR}/.env.production}"

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "ERROR: Production env file not found: ${ENV_FILE}" >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "${ENV_FILE}"
set +a

if [[ -f "${ROOT_DIR}/apps/api/dist/config/production-guard.js" ]]; then
  node "${ROOT_DIR}/apps/api/dist/config/production-guard.js"
else
  echo "WARNING: apps/api/dist/config/production-guard.js not built; running basic placeholder check." >&2
  if grep -qE "REPLACE_WITH_|devcloud-local" "${ENV_FILE}"; then
    echo "ERROR: Placeholder values detected in ${ENV_FILE}" >&2
    exit 1
  fi
fi

docker compose -f "${PROD_DIR}/compose.yaml" --env-file "${ENV_FILE}" config -q
echo "Compose & production configuration validation PASSED."
