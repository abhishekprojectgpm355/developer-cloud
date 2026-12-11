-- Sprint 42: Database Least-Privilege Remediation
-- Prevent runtime role (cloud_app) DDL and protect append-only financial/audit records.

REVOKE CREATE ON SCHEMA "cloud" FROM "cloud_app";
REVOKE CREATE ON SCHEMA "cloud" FROM PUBLIC;

-- Append-only financial ledger and audit tables: SELECT and INSERT only (no UPDATE or DELETE)
REVOKE UPDATE, DELETE ON TABLE "cloud"."billing_ledger_entry" FROM "cloud_app";
REVOKE UPDATE, DELETE ON TABLE "cloud"."platform_admin_audit_event" FROM "cloud_app";
REVOKE UPDATE, DELETE ON TABLE "cloud"."audit_event" FROM "cloud_app";
REVOKE UPDATE, DELETE ON TABLE "cloud"."secret_access_log" FROM "cloud_app";
REVOKE UPDATE, DELETE ON TABLE "cloud"."workspace_plan_history" FROM "cloud_app";
REVOKE UPDATE, DELETE ON TABLE "cloud"."container_recovery_event" FROM "cloud_app";

-- Financial and webhook records: disallow runtime DELETE (preserve legitimate state transitions)
REVOKE DELETE ON TABLE "cloud"."billing_invoice" FROM "cloud_app";
REVOKE DELETE ON TABLE "cloud"."billing_statement" FROM "cloud_app";
REVOKE DELETE ON TABLE "cloud"."billing_adjustment" FROM "cloud_app";
REVOKE DELETE ON TABLE "cloud"."payment_webhook_event" FROM "cloud_app";
REVOKE DELETE ON TABLE "cloud"."payment_session" FROM "cloud_app";

-- Preserve sequence usage for runtime role
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA "cloud" TO "cloud_app";
