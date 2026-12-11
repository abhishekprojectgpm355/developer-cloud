# Production Object Storage Service

- **Capabilities:** Private SeaweedFS-backed buckets (`OBJECT_STORAGE`), streaming uploads/downloads, folders, authorized deletion, expiring share links + revocation, and `reconcileBucket`.
- **Upload Reservations & Accounting:** `StorageUploadReservation` reserves quota atomically before streaming (`pg_advisory_xact_lock`), commits actual bytes on completion, releases on stream failure, and marks expired `PENDING` reservations `ABORTED` during new reservations and `reconcileBucket` so aborted uploads do not leak workspace quota.
- **Logical vs Physical Limits:** Logical bucket quotas (`allocatedBytes`) and SeaweedFS `-volume.max=64` are tracked; periodic reconciliation does not constitute a Linux XFS/ext4 project disk quota.
