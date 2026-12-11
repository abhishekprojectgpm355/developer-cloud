# Incident Management

`PlatformIncident` + `PlatformIncidentUpdate` track operational incidents through `INVESTIGATING` → `IDENTIFIED` → `MONITORING` → `RESOLVED`.

- **Internal vs Customer-Safe Separation:** `internalSummary` / `internalNote` remain admin-only; `/api/v1/status/summary` and `/status` expose only `customerSafeSummary` / `customerSafeNote` when `isCustomerVisible = true`.
- **Auditability:** Incident creation records a `PlatformAdminAuditEvent`.
