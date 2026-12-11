# Production Application Authentication & Email Workflows

- **Identity Plane:** Per-workspace Keycloak realms (`authInstance`) with OIDC discovery/token/JWKS forwarding, exact redirect URI validation, and user/client management.
- **SMTP & Email Verification / Recovery (`EmailDeliveryService`):**
  - `GET/PUT /workspaces/:workspaceId/app-auth/:instanceId/email-settings` configures per-instance encrypted SMTP credentials (`hasPassword` boolean only in GET responses).
  - `POST .../email/verification-request` & `POST .../email/verify`: 24h single-use SHA-256 hashed tokens, rate-limited in Valkey, enumeration-safe responses, updating `emailVerified: true` in Keycloak only after token consumption.
  - `POST .../email/forgot-password` & `POST .../email/reset-password`: 1h single-use SHA-256 hashed tokens, rate-limited, enumeration-safe, updating password via Keycloak Admin API.
  - **Honest Availability:** Returns `EMAIL_DELIVERY_UNAVAILABLE` (`503`) unless instance/platform SMTP or non-prod `EMAIL_TEST_ADAPTER=local` is configured.
- **Developer Cloud Account Security:** Better Auth `HttpOnly`/`SameSite` sessions, `PlatformAdminGuard` session-bound MFA, and SHA-256 hashed scoped API keys remain strictly separate from customer application realms.
