#!/usr/bin/env bash
set -euo pipefail

# Sprint 40 Linux Production Qualification Preflight (Ubuntu 24.04 LTS)
# Safe read-only preflight; does not purchase or provision infrastructure.

echo "[1/5] Checking OS and architecture..."
uname -a
cat /etc/os-release || true

echo "[2/5] Checking required tools (docker, restic, pg_dump, psql)..."
for cmd in docker restic pg_dump psql; do
  if command -v "$cmd" >/dev/null 2>&1; then
    echo "  OK: $cmd -> $(command -v "$cmd")"
  else
    echo "  MISSING: $cmd"
  fi
done

echo "[3/5] Checking filesystem headroom (>= 10 GiB recommended for backup staging)..."
df -h /

echo "[4/5] Checking backup encryption & restic environment variables (names only)..."
for var in PLATFORM_BACKUP_ENCRYPTION_KEY RESTIC_REPOSITORY RESTIC_PASSWORD; do
  if [ -n "${!var:-}" ]; then
    echo "  SET: $var"
  else
    echo "  UNSET: $var"
  fi
done

echo "[5/5] Preflight complete. Execute isolated DR drill only against a staging target."
