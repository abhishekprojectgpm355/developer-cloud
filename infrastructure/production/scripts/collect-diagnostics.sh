#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROD_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
OUT_DIR="${1:-/tmp/devcloud-diag-$(date -u +%Y%m%dT%H%M%SZ)}"

mkdir -p "${OUT_DIR}"
docker compose -f "${PROD_DIR}/compose.yaml" ps > "${OUT_DIR}/compose-ps.txt" 2>&1 || true
docker compose -f "${PROD_DIR}/compose.yaml" logs --no-color --tail=200 api worker runtime-agent build-agent > "${OUT_DIR}/services-tail.log" 2>&1 || true
docker info > "${OUT_DIR}/docker-info.txt" 2>&1 || true
echo "Redacted diagnostics written to ${OUT_DIR} (env files excluded)."
