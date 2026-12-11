# Developer Cloud — Operational Runbooks (Sprint 10E)

## 1. Platform PostgreSQL Production Cutover (Main Migration)
1. **Do NOT perform in-place destructive upgrades.**
2. Take a verified `pg_dump --format=custom` backup and record SHA-256 checksum.
3. Rehearse restore on an isolated PostgreSQL 16 target (`deploy/backup/restore-isolated.sh`).
4. Verify `cloud_app` and `cloud_migrator` roles and `GRANT` statements across all 65 tables.
5. Enable maintenance window (`emergencyAdmissionFrozen = true` in `platform_beta_control`).
6. Quiesce `api` and `worker`, run final `pg_dump` + restore to hardened production Postgres, run `prisma migrate deploy`, verify `/api/v1/health/ready`, and resume traffic.
7. **Rollback limitation:** Forward schema migrations are additive; rolling back application binaries after destructive/structural schema changes requires restoring the pre-cutover `pg_dump`.

## 2. Common Failure Runbooks
- **PostgreSQL Down (`devcloud_db_up == 0`):** Check `docker compose ps postgres`, disk space (`df -h`), and `/api/v1/health/ready`.
- **Stale Metering (`StaleMeteringCollection`):** Inspect `worker` logs and Valkey `lock:metering:*` keys.
- **Failed Provisioning (`ProvisioningFailuresDetected`):** Inspect `/admin/operations`, verify provider container health (`seaweedfs`, `customer-postgres`, `keycloak`, `caddy`, `runtime-agent`), and retry idempotently.
- **RPO / RTO Targets:** Initial beta targets are **24h RPO / 4h RTO** (unqualified on Windows dev host; must be timed on Linux production host).
