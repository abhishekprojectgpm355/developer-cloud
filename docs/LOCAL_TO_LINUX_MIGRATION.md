# Local-to-Linux Migration Strategy

## Recommended Initial Path: Path A (Fresh Isolated Linux Staging)
For Sprint 43B infrastructure qualification, deploy a fresh isolated Ubuntu 24.04 LTS staging environment using disposable test data. Do **not** transfer existing local customer data externally during initial infrastructure qualification.

## Path B: Future Authorized Migration of Existing Data
When migrating existing Developer Cloud and StudentHub state after Linux staging qualification:
1. **Freeze Background Processing:** Stop local `@cloud/worker`, `@cloud/scheduler`, and `studenthub-worker` before export so duplicated production state cannot process concurrently.
2. **Consistent Database Export:** Run `pg_dump --format=custom` on `developer_cloud`, `customer_postgres`, and `keycloak` DBs (preserving `202612070004` & `202612070005` least-privilege roles/grants, billing ledger, `PaymentWebhookEvent` replay keys, and `779` historical `nightly-digest` jobs).
3. **Object Storage & Artifacts:** Mirror SeaweedFS buckets/objects, static deployment ZIP artifacts, and container registry images with SHA-256 manifest verification.
4. **Encryption Key Dependencies:** Transfer `BETTER_AUTH_SECRET`, `CUSTOMER_CREDENTIAL_ENCRYPTION_KEY`, `SECRETS_MANAGER_ENCRYPTION_KEY`, `CONTAINER_ENV_ENCRYPTION_KEY`, `STORAGE_PRESIGN_SECRET`, and `PLATFORM_BACKUP_ENCRYPTION_KEY` via secure out-of-band secret management (never inside DB dumps).
5. **Cutover & Rollback:** Verify readiness, DNS, TLS, and StudentHub health before enabling public ingress; keep local snapshot intact for rollback.
