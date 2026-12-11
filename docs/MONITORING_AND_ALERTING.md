# Monitoring and Alerting

## Prometheus Metrics (`GET /api/v1/metrics`)

Exports low-cardinality gauges:
- `devcloud_db_up`, `devcloud_valkey_up`, `devcloud_process_resident_memory_bytes`
- `devcloud_resources_total{type,status}`, `devcloud_operations_failed_total`, `devcloud_builds_total{status}`
- `devcloud_metering_last_run_timestamp_seconds`, `devcloud_queue_waiting_jobs`, `devcloud_queue_failed_jobs`
- `devcloud_backup_latest_age_seconds`, `devcloud_backup_failures_total`, `devcloud_billing_webhook_failures_total`, `devcloud_operational_alerts_active`

## Alert Lifecycle (`PlatformOperationalAlert`)

- Deduplicated by `dedupKey` with 15-minute default cooldown (`occurrenceCount++`).
- States: `OPEN` → `ACKNOWLEDGED` → `RESOLVED`.
- Never exposed to ordinary workspace users.
