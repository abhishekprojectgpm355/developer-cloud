#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROD_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

docker compose -f "${PROD_DIR}/compose.yaml" ps
docker compose -f "${PROD_DIR}/compose.yaml" exec -T api wget -qO- http://127.0.0.1:4000/api/v1/health/ready || true
echo ""
df -h /var/lib/docker || true
