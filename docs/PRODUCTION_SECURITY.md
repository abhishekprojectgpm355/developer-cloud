# Developer Cloud — Production Security Architecture

## 1. Release Security Tiers (`apps/api/src/config/production-guard.ts`)
`getReleaseSecurityTier()` classifies execution into four explicit tiers:
- `local_development`: Local Windows/Docker preview (`PLATFORM_RELEASE_MODE !== 'production'`).
- `production_staging`: Staging (`PLATFORM_RELEASE_MODE=production`, `PRODUCTION_TIER=staging`).
- `restricted_trusted_production`: Production with `UNTRUSTED_BUILDS_ENABLED=false` and `ALLOW_UNTRUSTED_PUBLIC_WORKLOADS=false`.
- `qualified_untrusted_production`: Requires `REQUIRE_GVISOR=true`, `CONTAINER_RUNTIME=runsc`, AND `GVISOR_QUALIFIED=true` (fail-closed otherwise).

## 2. Implemented Controls
- **Startup Guard:** Rejects placeholder secrets (< 32 chars), dev DB passwords, `.test`/non-HTTPS origins, `TRUSTED_PROXY_HOPS < 1`, `ADMIN_MFA_ENFORCED !== 'true'`, missing `BACKUP_DESTINATION_URI`, or missing SMTP settings when `EMAIL_DELIVERY_ENABLED=true`.
- **ServiceGateway (`:4005`):** Internal-only bridge remote IP allowlist, method allowlist (`GET/HEAD/POST/PUT/DELETE`), canonical `posix.normalize` traversal guard, cookie & forwarding-header stripping, 15 MiB request body cap (`413`), 25s upstream timeout (`504`), and sliding-window rate limiting (`429`).
- **Session & API Key Security:** Better Auth `HttpOnly`/`SameSite` cookies, SHA-256 hashed scoped API keys with expiration & revocation, never returned in resource listings.
- **Secret Protection:** AES-256-GCM encrypted secrets, fail-closed revocation on deploy/start/restart/rollback, key-name-only `envSnapshotJson`, secret redaction in logs/diagnostics.
