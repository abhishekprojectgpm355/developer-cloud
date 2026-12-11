# Developer Cloud — Administrator Security & MFA

## Implementation (`apps/api/src/admin/admin-mfa.service.ts` & `platform-admin.guard.ts`)
- **Mandatory Production Enforcement:** `PlatformAdminGuard` enforces session-bound MFA whenever `ADMIN_MFA_ENFORCED=true` or `PLATFORM_RELEASE_MODE=production` (only `/admin/me` and `/admin/mfa/*` enrollment/challenge paths are exempted).
- **TOTP Enrollment & Verification:** 160-bit Base32 TOTP secret encrypted at rest (`encryptCustomerPassword`), SHA-1 6-digit 30s window (`verifyTotpCode` with `timingSafeEqual`), and Valkey replay protection (`admin:mfa:used:<userId>:<counter>`).
- **Recovery Codes:** 8 single-use recovery codes hashed with SHA-256 (`mfaRecoveryCodeHashes`); consumed atomically on use (`VERIFY -> remove hash -> save`).
- **Rate Limiting & Session Binding:** 5 failed MFA attempts trigger a 5-minute `429` lockout in Valkey (`admin:mfa:fail:<userId>`). Successful verification binds `admin:mfa:session:<sessionId>` for 12 hours.
- **Role Separation:** Workspace `OWNER` roles cannot access `PlatformAdminGuard`-protected routes; API keys cannot bypass interactive admin sessions.
- **Audit Trail:** `PlatformAdminAuditEvent` records actor, role, action, target, reason, `previousValues`, `newValues`, and correlation ID.
