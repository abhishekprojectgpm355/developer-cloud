# PostgreSQL R3 Controlled Restore Recovery Report (`R3-R1-E` – `R3-R1-G`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **`PASS (exit 0)`**

- **Verified Backup Artifact:** `trixie-hardened-synthetic-backup.dump` (`17,594` B, SHA-256 `440D92E462E12569770ABEC1E9B949FF824D842F02AFFEBD2E8C86C3FA084EB7`, `28` TOC lines, synthetic fixture only).
- **Verified Restore DB Policy:** `CREATE DATABASE developer_cloud_r3_restore_verified OWNER cloud_bootstrap; REVOKE ALL ON DATABASE developer_cloud_r3_restore_verified FROM PUBLIC; GRANT CONNECT ON DATABASE developer_cloud_r3_restore_verified TO cloud_migrator, cloud_app;`.
- **Ownership-Preserving Restore Command (`steps/1681`, `exit 0`):**
  `docker exec -i -e PGPASSWORD=[REDACTED] developer-cloud-pg17-trixie-hardened-test-postgres-1 pg_restore -h 127.0.0.1 -U cloud_bootstrap -d developer_cloud_r3_restore_verified --exit-on-error --single-transaction < trixie-hardened-synthetic-backup.dump`
- **Result:** `pg_restore_ExitCode=0` (`developer_cloud_r3_restore_test` preserved unmodified for audit trail).
