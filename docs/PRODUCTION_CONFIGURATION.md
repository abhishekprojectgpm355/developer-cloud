# Production Configuration & Network Exposure

## Fail-Closed Environment Requirements
- `PLATFORM_RELEASE_MODE=production`
- Non-default 32+ char secrets (`BETTER_AUTH_SECRET`, `CUSTOMER_CREDENTIAL_ENCRYPTION_KEY`, `SECRETS_MANAGER_ENCRYPTION_KEY`, `CONTAINER_ENV_ENCRYPTION_KEY`, `STORAGE_PRESIGN_SECRET`, `BUILD_AGENT_TOKEN`, `RUNTIME_AGENT_TOKEN`, `SERVICE_GATEWAY_TOKEN`, `PLATFORM_BACKUP_ENCRYPTION_KEY`)
- `ADMIN_MFA_ENFORCED=true`, `REQUIRE_GVISOR=true`, `CONTAINER_RUNTIME=runsc`
- `SIMULATED_PAYMENTS_ENABLED=false`, `UNTRUSTED_BUILDS_ENABLED=false`

## Network & Firewall Exposure
- **Public Ingress Only:** Traefik/Caddy HTTPS (`443`) for web dashboard, customer APIs, and hosted apps/sites.
- **Internal/Private Only (Never Public):** PostgreSQL (`5432`, `5433`), Valkey (`6379`), SeaweedFS (`8333`), Docker Registry (`5000`), Build/Runtime agents, Prometheus/metrics.
