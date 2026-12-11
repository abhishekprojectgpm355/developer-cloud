# Database Privilege Model

Implemented in `202612070004_sprint42_db_least_privilege/migration.sql`.

## Protections for Runtime Role (`cloud_app`)
- **DDL Prevented:** `REVOKE CREATE ON SCHEMA "cloud" FROM "cloud_app"` and `PUBLIC`.
- **Append-Only Financial & Audit Tables (`SELECT, INSERT` only; `UPDATE, DELETE` revoked):**
  - `billing_ledger_entry`
  - `platform_admin_audit_event`
  - `audit_event`
  - `secret_access_log`
  - `workspace_plan_history`
  - `container_recovery_event`
- **Financial & Webhook Records (`DELETE` revoked; state transitions preserved):**
  - `billing_invoice`, `billing_statement`, `billing_adjustment`, `payment_webhook_event`, `payment_session`
- **Sequences:** `USAGE, SELECT` preserved on all sequences in `schema cloud`.

> Note: Privileged database administrators (`cloud_migrator` / superuser) retain DDL/maintenance authority for migrations; runtime compromises using `cloud_app` cannot rewrite or delete historical ledger/audit records.
