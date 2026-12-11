# Platform Backup Architecture

## Backup Destination Boundary

Defined in `apps/api/src/reliability/backup-destination.boundary.ts`:

- `LocalAuthorizedBackupDestination` (`LOCAL_AUTHORIZED`): Stores encrypted (`DCBK1` AES-256-GCM) artifacts under `PLATFORM_BACKUP_DIR`, enforcing a 1 GiB minimum filesystem headroom guard. Same-host backups **do not** protect against complete host loss.
- `ResticOffsiteBackupDestination` (`RESTIC_OFFSITE`): Production offsite boundary requiring `RESTIC_REPOSITORY` and Linux `restic` CLI (unavailable locally without external storage configuration).

## Coverage & Key Custody

- Covers Control-Plane PostgreSQL metadata/manifests, Customer DBs (`DatabaseBackup`), Object Storage manifests, App Auth metadata (no plaintext passwords/signing keys exported), Deployment artifacts, and Volume snapshots.
- Backup encryption keys (`PLATFORM_BACKUP_ENCRYPTION_KEY`) are kept separate from backup artifacts.
