# Security Qualification

## Remediations Completed in Sprint 42
1. **Database Least-Privilege (`202612070004_sprint42_db_least_privilege`):** Revoked schema DDL and `UPDATE`/`DELETE` on append-only ledger & audit tables from `cloud_app`.
2. **Streamed JSON Body Limit (`apps/api/src/main.ts`):** Added 1 MiB (`1048576` bytes) running byte cap on chunked/streamed JSON requests (returns HTTP `413` and destroys socket on overflow) and preserved `req.rawBody` for HMAC webhook verification.
3. **Onboarding `localStorage` Isolation (`apps/web/src/app/dashboard/onboarding/page.tsx`):** Scoped onboarding progress keys by `userId:workspaceId` to prevent cross-account state leakage in shared browsers.

## Fail-Closed Production Guards (`apps/api/src/config/production-guard.ts`)
- Rejects `PLATFORM_RELEASE_MODE=production` startup with default secrets (<32 chars or `devcloud-local` / `changeme`), `SIMULATED_PAYMENTS_ENABLED=true`, `UNTRUSTED_BUILDS_ENABLED=true`, `ADMIN_MFA_ENFORCED !== 'true'`, or `REQUIRE_GVISOR !== 'true'`.
- `LocalSandboxPaymentProviderAdapter` strictly throws `ServiceUnavailableException` in production mode.
