#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROD_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
OUT_DIR="${1:-/var/backups/developer-cloud}"
TS="$(date -u +%Y%m%dT%H%M%SZ)"

mkdir -p "${OUT_DIR}"
chmod 700 "${OUT_DIR}"
tar -czf "${OUT_DIR}/devcloud-prod-config-${TS}.tar.gz" -C "${PROD_DIR}" compose.yaml config scripts
echo "Configuration archive saved to ${OUT_DIR}/devcloud-prod-config-${TS}.tar.gz (secrets in .env.production must be escrowed separately in KMS/vault)."
