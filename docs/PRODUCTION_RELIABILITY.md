# Production Reliability

## Provisional Private-Beta Targets

- **RPO Target:** 24 hours (measured via `PlatformBackupExecution` freshness).
- **RTO Target:** 4 hours (measured via `DisasterRecoveryRun` duration).
- These targets are provisional engineering goals, **not** guaranteed SLAs. High availability is not claimed from a single-server architecture.

## Implemented Reliability Subsystems

- **Platform Backup Management:** `PlatformBackupPolicy` + `PlatformBackupExecution` with overlap locks, idempotency keys, AES-256-GCM encryption, and SHA-256 verification.
- **Health & Readiness Matrix:** Bounded 2000ms dependency probes across PostgreSQL, Valkey, Object Storage (SeaweedFS S3), Keycloak, Container Registry, Web Dashboard, Background Worker, Scheduler, Backup, Billing, and Managed Applications.
- **Alerting & Incidents:** Deduplicated `PlatformOperationalAlert` with cooldowns, acknowledgment, and resolution; `PlatformIncident` separating internal diagnostics from customer-safe status summaries.
- **Automatic Recovery:** Bounded `ContainerRecoveryReconciler` + `SubscriptionRenewalWorker` + `ResourceOperationProcessor` stalled-job recovery.
