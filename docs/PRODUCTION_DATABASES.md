# Production PostgreSQL Service

- **Engine & Isolation:** `customer-postgres` (`postgres:16.8-alpine` in production Compose), per-database restricted roles, SCRAM authentication, connection limits, statement/lock timeouts, and internal-only network attachment (`customer_db_internal`, zero public host ports).
- **Lifecycle & Backups:** Provision, retrieve credentials, rotate password, view stats, create backups (`pg_dump`), verify backup integrity (`verifyBackupIntegrity` — SHA-256 + `pg_restore --list`), download, restore to an isolated database, configure automatic backup policies (`PUT /databases/:databaseId/backup-policy`), and run bounded retention cleanup (`POST /databases/:databaseId/backups/cleanup`).
- **Logical vs Physical Limits:** Logical memory reservations (`PlatformCapacityConfig`: `1024 MiB` locally) and logical storage allocations are admission controls; databases share one PostgreSQL instance and do not enforce per-database physical memory guarantees or hard filesystem disk quotas.
- **Pending Production Qualification:** Offsite backup shipping (`BACKUP_DESTINATION_URI`) and production TLS client certificate enforcement remain pending Linux deployment.
