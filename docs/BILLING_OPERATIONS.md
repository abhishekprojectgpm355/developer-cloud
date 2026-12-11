# Billing Operations

## Administrator Controls (`/admin/billing` & `/api/v1/admin/billing/*`)

Protected by `AuthGuard` and `PlatformAdminGuard` (with session-bound MFA enforcement when `ADMIN_MFA_ENFORCED=true` or `PLATFORM_RELEASE_MODE=production`).

- **Plan Versioning & Status:** Create immutable `PlatformPlanVersion` + `PricingVersion` records (`POST /api/v1/admin/billing/plans/version`) and manage plan status (`PUT /api/v1/admin/billing/plans/:planId/status`, `PLATFORM_OWNER` only).
- **Invoices & Ledger:** Void open invoices (`POST /api/v1/admin/billing/invoices/:invoiceId/void`, appends `VOID_REVERSAL`), issue credit/debit ledger adjustments (`POST /api/v1/admin/billing/ledger/adjustments`), and inspect webhook delivery logs (`GET /api/v1/admin/billing/commercial`).
- **Audit Trail:** Every admin mutation records a `PlatformAdminAuditEvent` with actor, role, reason, correlation ID, and metadata.
