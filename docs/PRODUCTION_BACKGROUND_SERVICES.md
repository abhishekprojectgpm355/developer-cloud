# Production Cache, Queues & Scheduled Jobs

- **Cache (`CacheService`):** Workspace/resource-scoped HTTP key-value cache (`GET/SET/DELETE`) with TTL expiration and hit/miss accounting. Does **not** expose native Redis wire protocol to customer apps.
- **Queues (`QueuesService`):** PostgreSQL transactional job queues with atomic claim, lease ownership tokens, lease expiry recovery, stale ack rejection, bounded retries, delayed jobs, priority, job filtering (`name`, `status`, `olderThanHours`), and explicit-confirmation backlog cancellation (`POST .../backlog/cancel`). Provides **at-least-once** processing semantics.
- **Scheduled Jobs (`SchedulesService` + `@cloud/worker`):** Cron + IANA timezone validation, pause/resume, missed-run handling, and `ScheduledJobRun` correlation to `QueueJob` results (`academic.daily_digest` verified running automatically every 15 minutes).
