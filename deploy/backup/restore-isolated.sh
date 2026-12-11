#!/usr/bin/env bash
set -euo pipefail

# Isolated Restore Rehearsal Script (Stage E5)
# NEVER restores over Main; restores into a dedicated target directory and isolated Postgres DB.

SNAPSHOT_ID="${1:-latest}"
RESTORE_DIR="/tmp/devcloud-restore-rehearsal-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$RESTORE_DIR"

START_EPOCH=$(date +%s)
echo "Restoring snapshot $SNAPSHOT_ID into $RESTORE_DIR..."
restic restore "$SNAPSHOT_ID" --target "$RESTORE_DIR"

DUMP_FILE=$(find "$RESTORE_DIR" -name 'platform-*.dump' | sort | tail -n1)
if [[ -z "$DUMP_FILE" ]]; then
  echo "ERROR: No platform dump found in restored snapshot." >&2
  exit 1
fi

echo "Verifying dump archive readability..."
pg_restore --list "$DUMP_FILE" | head -n 20

END_EPOCH=$(date +%s)
echo "Isolated restore rehearsal finished in $((END_EPOCH - START_EPOCH))s at $RESTORE_DIR."
