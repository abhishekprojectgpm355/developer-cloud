# Resource Operation Model

Long-running operations use `ResourceOperation` (`PROVISION`, `DEPROVISION`, `DEPLOY`, `BACKUP`, `RESTORE`, `ROTATE`) processed asynchronously via BullMQ + `OutboxEvent` in `@cloud/worker`, with durable `status`, `attemptCount`, `errorMessage`, `startedAt`, `completedAt`, and idempotency keys.
