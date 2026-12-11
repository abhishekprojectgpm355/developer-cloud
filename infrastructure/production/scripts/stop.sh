#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROD_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

echo "Stopping production services (preserving all persistent volumes)..."
docker compose -f "${PROD_DIR}/compose.yaml" down
echo "Production services stopped."
