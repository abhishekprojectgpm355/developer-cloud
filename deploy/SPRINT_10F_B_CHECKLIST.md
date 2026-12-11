# Developer Cloud — Sprint 10F-B Linux Deployment Qualification Checklist

Use this checklist on an authorized **Ubuntu Server 24.04 LTS (linux/amd64)** host before enabling invite-only beta. Any service failing qualification must remain disabled (`featureGates` / `ServiceAvailabilityConfig`).

## 1. Execution Checklist (In Order)

1. **Linux Host & Capacity Verification:** Confirm `>= 8 GiB` RAM (16 GiB recommended), `>= 40 GiB` NVMe/SSD disk (80 GiB recommended), `2–4 vCPU`, `chrony` time sync active.
2. **Linux Server Setup & Hardening:** Run `deploy/production/scripts/ubuntu-24.04-setup.sh`; verify SSH key-only login, non-root deploy user, `fail2ban`/automatic security updates, and `ufw` allowing only `22/tcp`, `80/tcp`, `443/tcp`.
3. **Docker Engine & gVisor (`runsc`) Installation:** Verify `docker --version` and `runsc --version` (`gVisor` registered in `/etc/docker/daemon.json`); if `runsc` is unavailable, keep `containerHosting` disabled.
4. **Generate Secrets & Registry Auth:** Run `node deploy/production/scripts/deploy-wizard.mjs` to generate `.env.production`, and create `deploy/production/secrets/registry.htpasswd` via `htpasswd -Bbc`.
5. **Production Image Builds & Startup:**
   - Verify `devcloud-api:prod-check` (`docker build --target api -f deploy/docker/Dockerfile.services -t devcloud-api:prod-check .`).
   - Build remaining `Dockerfile.services` targets (`worker`, `runtime-agent`, `build-agent`, `migrate`) and `deploy/docker/Dockerfile.web`.
   - Start full stack via `deploy/production/scripts/deploy-up.sh` (`migrate` profile first, then services) and verify all container healthchecks.
6. **Exact Image Pins, Provenance, SBOM & License Closure:**
   - Replace floating tags (`postgres:16-alpine`, `valkey:8-alpine`, `traefik:v3.3`, `prom/prometheus:v3.1.0`, `node:24-alpine`, etc.) with immutable `@sha256:...` digests.
   - Verify upstream `node:24-alpine` publisher signatures via `cosign`.
   - Generate CycloneDX/SPDX SBOMs (`syft`), run vulnerability scan (`trivy` — zero unmitigated critical CVEs), and confirm zero AGPL/SSPL/BUSL core runtime dependencies.
7. **Database Migration & Role Isolation Check:** Verify `cloud_migrator` applies migrations and `cloud_app` has least-privilege DML grants only.
8. **DNS & HTTPS (ACME TLS):** Create `A`/`AAAA` records for `console.<domain>`, `api.<domain>`, `*.sites.<domain>`, `*.apps.<domain>` and verify Traefik Let's Encrypt ACME certificate issuance on `443/tcp`.
9. **SMTP Delivery Verification:** Configure production SMTP credentials and verify transactional email delivery (beta invitations, team invites, password/verification emails).
10. **Registry Authentication:** Confirm unauthenticated `GET /v2/` returns `401 Unauthorized` and `build-agent` authenticated push succeeds using `registry.htpasswd`.
11. **Administrator MFA Browser Workflow:** Bootstrap `PLATFORM_OWNER`, complete TOTP MFA enrollment (`/api/v1/admin/mfa/enroll` + `verify`) in the browser, verify `/admin` & `/admin/beta` gating, and store one-time recovery codes offline.
12. **Beta Invitation Acceptance:** Enable `inviteOnlyRegistration = true` in `/admin/beta`, issue a single-use email-bound invitation, redeem it on `/beta`, and confirm non-invited signup is blocked.
13. **Worker-Level Feature Gate Enforcement:** Verify `worker` provisioning jobs also reject disabled `featureGates` (`arbitraryBuilds`, `directS3Writes`, `paidPlans`) independently of API route guards.
14. **Build & Runtime Agent Isolation:** Confirm `api`, `web`, and `worker` have zero `/var/run/docker.sock` mounts.
15. **gVisor Execution Verification:** Deploy a trusted container and confirm `docker inspect` reports `HostConfig.Runtime == "runsc"`.
16. **Built Image Deployment Through Traefik:** Run an approved fixture build (`build-agent` -> private registry), deploy via `runtime-agent`, and verify HTTPS routing through Traefik (`*.apps.<domain>`).
17. **Tenant Network Isolation:** Confirm customer containers on the isolated tenant network cannot reach `postgres`, `valkey`, `seaweedfs`, `keycloak`, `build-agent`, `runtime-agent`, or cloud metadata endpoints (`169.254.169.254`).
18. **Scheduled Backups & Isolated Offsite Recovery:** Enable scheduled `deploy/backup/backup-all.sh` against offsite `restic` storage and verify `deploy/backup/restore-isolated.sh` end-to-end (RPO `<= 24h`, RTO `<= 4h`).
19. **All-Service Metering & `FREE` Statement Finalization:** Exercise all 5 services (`storage`, `databases`, `app-auth`, `static-sites`, `container-apps`), verify usage observations/aggregations in `worker`, and finalize a `FREE` billing statement (`INR 0.00`, duplicate finalization returns `409`).

## 2. Release Artifact & Image Inventory

| Artifact | Version / Tag | License | Digest / Provenance Status |
|---|---|---|---|
| Node Base Image | `node:24-alpine` | MIT (Node) / MIT & GPL-2.0 (Alpine) | Pinned tag; `cosign` publisher verification pending Linux CI |
| API Production Check | `devcloud-api:prod-check` | Private Monorepo | Built & verified locally via `Dockerfile.services --target api` |
| Private Registry | `registry:2` | Apache-2.0 | `sha256:a3d8aaa63ed8681a604f1dea0aa03f100d5895b6a58ace528858a7b332415373` |
| Platform Postgres | `postgres:16-alpine` | PostgreSQL | Official Docker Library (pin `@sha256` in 10F-B) |
| Valkey | `valkey:8-alpine` | BSD-3-Clause | Official Docker Library (pin `@sha256` in 10F-B) |
| Traefik | `traefik:v3.3` | MIT | Official Docker Library (pin `@sha256` in 10F-B) |
| Prometheus | `prom/prometheus:v3.1.0` | Apache-2.0 | Official Docker Library (pin `@sha256` in 10F-B) |
| `@cloud/sdk`, `@cloud/cli` | `0.1.0` | Private Monorepo | Built from `packages/sdk`, `packages/cli` |
