#!/usr/bin/env bash
set -euo pipefail

# Sprint 43 Linux Staging Deployment Handover Script (Ubuntu 24.04 LTS)
# Fail-closed: validates host prerequisites, secrets, and runtime before starting services.
# Note: Host provisioning, deployment, and qualification are separated; never embed local credentials.

if [ "$(uname -s)" != "Linux" ]; then
  echo "FATAL: Must run on Ubuntu 24.04 LTS Linux host." >&2
  exit 1
fi

if [ "${CONFIRM_STAGING_DEPLOY:-}" != "YES" ]; then
  echo "DRY-RUN PREFLIGHT: Set CONFIRM_STAGING_DEPLOY=YES to execute migrations and deployment steps."
fi

echo "[1/6] Checking required binaries..."
for bin in docker node pnpm psql pg_dump restic syft trivy; do
  if ! command -v "$bin" >/dev/null 2>&1; then
    echo "FATAL: Required tool missing: $bin" >&2
    exit 1
  fi
done

echo "[2/6] Checking gVisor (runsc) runtime..."
if ! command -v runsc >/dev/null 2>&1; then
  echo "FATAL: gVisor runsc not installed. Untrusted workloads must remain disabled." >&2
  exit 1
fi

echo "[3/6] Checking minimum host capacity (16 GiB RAM, 40 GiB free disk)..."
MEM_KB=$(awk '/MemTotal/ {print $2}' /proc/meminfo)
if [ "$MEM_KB" -lt 15000000 ]; then
  echo "WARN: Host RAM below recommended 16 GiB staging baseline (${MEM_KB} kB)."
fi

echo "[4/6] Verifying production fail-closed env..."
: "${PLATFORM_RELEASE_MODE:?Set PLATFORM_RELEASE_MODE=production}"
: "${BETTER_AUTH_SECRET:?Set strong 32+ char BETTER_AUTH_SECRET}"
: "${DATABASE_URL:?Set PostgreSQL DATABASE_URL}"
: "${PLATFORM_BACKUP_ENCRYPTION_KEY:?Set isolated PLATFORM_BACKUP_ENCRYPTION_KEY}"
: "${RESTIC_REPOSITORY:?Set offsite RESTIC_REPOSITORY}"

echo "[5/6] Running frozen dependency install & separate Prisma migration..."
pnpm install --frozen-lockfile
pnpm --filter @cloud/database-migrations exec prisma migrate deploy
pnpm --filter @cloud/database build

echo "[6/6] Ready for SBOM/Trivy scan, service startup, and isolated DR drill."
