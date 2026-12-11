# Recovery Runbook

## Isolated Control-Plane & Customer DB Recovery

1. Verify destination availability and artifact SHA-256 integrity (`POST /api/v1/admin/operations/backups/:id/verify`).
2. Confirm `PLATFORM_BACKUP_ENCRYPTION_KEY` is present on the recovery host.
3. Restore to an **isolated** target database or disposable container—never overwrite the running control-plane or customer database.
4. For billing/financial recovery, preserve `idempotencyKey` and `PaymentWebhookEvent` `(provider, eventId)` unique constraints so renewal workers and webhook retries do not duplicate charges or invoices.
5. For Sprint 39 migration consistency (`202612070001_sprint39_billing_commercial` + `202612070002_sprint40_reliability_backup_dr`), run `prisma migrate deploy` so `cloud_app` DML grants are applied reproducibly.
