#!/usr/bin/env bash
set -euo pipefail

# Encrypted Backup Script using pg_dump --format=custom + restic (Stage E5)
# Target RPO: 24h | Target RTO: 4h (until measured on target Linux host)
# Requires: RESTIC_REPOSITORY, RESTIC_PASSWORD_FILE, PGPASSWORD (backup role), BACKUP_STAGING_DIR

BACKUP_STAGING_DIR="${BACKUP_STAGING_DIR:-/opt/developer-cloud/backups/staging}"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$BACKUP_STAGING_DIR"

# Conservative disk headroom check (require >= 1 GiB free)
FREE_KB=$(df -Pk "$BACKUP_STAGING_DIR" | awk 'NR==2 {print $4}')
if (( FREE_KB < 1048576 )); then
  echo "ERROR: Insufficient disk headroom (<1 GiB free) for backup." >&2
  exit 1
fi

echo "[$TS] Dumping platform PostgreSQL..."
pg_dump -h "${PGHOST:-127.0.0.1}" -p "${PGPORT:-5432}" -U "${PGUSER:-postgres}" \
  --format=custom --file="$BACKUP_STAGING_DIR/platform-$TS.dump" "${POSTGRES_DB:-developer_cloud}"

sha256sum "$BACKUP_STAGING_DIR/platform-$TS.dump" > "$BACKUP_STAGING_DIR/platform-$TS.dump.sha256"

echo "[$TS] Snapshotting staging, static sites, and db-backups to restic..."
restic backup \
  "$BACKUP_STAGING_DIR" \
  "${STATIC_SITES_DIR:-/opt/developer-cloud/static-sites}" \
  "${DB_BACKUPS_DIR:-/opt/developer-cloud/db-backups}" \
  --tag "devcloud-$TS"

echo "[$TS] Verifying repository integrity (subset)..."
restic check --read-data-subset=5%

rm -f "$BACKUP_STAGING_DIR/platform-$TS.dump" "$BACKUP_STAGING_DIR/platform-$TS.dump.sha256"
echo "[$TS] Backup completed."
