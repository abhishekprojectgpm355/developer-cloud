# Backup Retention

Retention cleanup (`PlatformBackupService.runRetentionCleanup`) enforces:

- **Last Valid Recovery Point Guard:** Never deletes the last remaining `restoreEligible` backup for a target type.
- **Protected Backups:** `isProtected: true` backups are exempt from automatic pruning.
- **Disposable Fixture Scoping:** Local retention tests operate on `isDisposableFixture: true` artifacts without touching historical backups.
- **Headroom Protection:** Writes are rejected if destination free space would fall below 1 GiB.
