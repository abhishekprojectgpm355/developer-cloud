# Usage Metering

Usage collection is handled by `@cloud/worker` (`MeteringCollector` in `apps/worker/src/metering-collector.ts`).

## Guarantees

1. **Idempotent Window Ingestion:** Every observation uses a deterministic `dedupKey` (`<windowKey>:<workspaceId>:<resourceId|ws>:<metricId>`), preventing duplicate aggregation on retries or restarts.
2. **Metric Quality Separation:** Observations are explicitly tagged `OBSERVED`, `ESTIMATED`, or `UNAVAILABLE` and aggregated into `UsageAggregate` (`DAILY` and `MONTHLY` UTC periods).
3. **History Preservation:** `UsageEvent` and `UsageAggregate` do not cascade-delete on `resourceId`, so historical usage remains intact after a resource is deleted.
4. **Budget Thresholds & Alerts:** Workspaces can configure `WorkspaceBudgetConfig` thresholds (default 80%, 90%, 100%) and acknowledge `WorkspaceUsageAlert` records.
