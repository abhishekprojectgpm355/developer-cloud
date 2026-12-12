# Developer Cloud v2.1 Professional Local Preview

> **Release Designation:** **Developer Cloud v2.1 Core Platform Complete (Local Preview)** (Qualified Local Core Acceptance). Public production deployment remains **NO-GO** until the [Commercial Launch Backlog](docs/COMMERCIAL_LAUNCH_BACKLOG.md) and Linux server production qualification (`deploy/SPRINT_10F_B_CHECKLIST.md`) are completed.
>
> - [Core Platform Completion Inventory](CORE_PLATFORM_COMPLETION.md)
> - [Developer Quickstart](docs/QUICKSTART.md) | [Full-Stack Deployment Guide](docs/FULLSTACK_DEPLOYMENT_GUIDE.md) | [Local Operational Runbook](docs/LOCAL_RUNBOOK.md) | [Core Release Notes](docs/CORE_RELEASE_NOTES.md)

Developer Cloud v2.0 is a local-first multi-tenant cloud platform built with **Next.js 15**, **NestJS 11**, **Prisma 7**, **PostgreSQL 17**, **Valkey 8**, **BullMQ**, and **Better Auth**, providing eight core cloud services plus Application Templates, Unified Deployments, Secrets Manager, Local Managed Git & Trusted CI/CD Pipelines, Bounded Observability & Alerts, Platform Administration, scoped API Keys, TypeScript SDK (`@cloud/sdk`), and CLI (`@cloud/cli`).

---

## 0. Verification & Capability Matrix (Local Preview)

- **Implemented & Live-Verified:**
  - Unified Workspace Overview, categorized collapsible sidebar, `Ctrl+K` tenant-scoped Global Search, Unified Resource Catalog, and dark/light themes.
  - All 8 core services: Object Storage (`SeaweedFS`), PostgreSQL Studio (`customer-postgres`), Authentication Studio (`Keycloak`), Static Hosting (`Caddy` + `CoreDNS`), Container Hosting (`runtime-agent` + `build-agent` + `Traefik`), Cache (`PostgreSQL`-backed HTTP), Message Queues (`PostgreSQL` transactional leasing), and Scheduled Jobs (`@cloud/worker`).
  - Application Templates (6 templates), Secrets Manager (`AES-256-GCM`, revocation blocks future resolution/deployments), Local Managed Git & Trusted Fixture CI/CD (`SHA-256` artifact binding, `BLOCKED` on modified source, session-only approvals), and Bounded Observability (`BOUNDED_POSTGRES_WORKER_TELEMETRY`, historical charts, redacted logs, durable alert deduplication).
- **Implemented with Known Local Limitations (Partially Verified / Bounded):**
  - `FREE` plan entitlement defaults and PostgreSQL-backed cache/queue physical disk accounting remain bounded under local development admission and are retained in the production qualification backlog.
  - Pipeline restart recovery relies on persisted stage states; automatic mid-stage worker resume for arbitrary external runners is not implemented.
  - Telemetry retention (`24h` / `1440` samples per resource / `10 MiB` logs per workspace), `SECRETS_MANAGER_ENCRYPTION_KEY` rotation, and PostgreSQL backup recovery are local-only; database backups alone cannot decrypt stored secrets without the external encryption key.
- **Disabled in Local Preview:**
  - Payment activation (`DEVELOPER_PLUS` non-purchasable), SMTP email delivery & outbound alert webhooks, arbitrary customer Dockerfiles/code execution, external Git webhooks/cloning, and customer OTLP ingestion.
- **Deferred Infrastructure Engines (~7.91 GiB Host RAM Constraint):**
  - OpenBao, Gitea, Woodpecker CI, Prometheus, Alertmanager, OpenTelemetry Collector, Fluent Bit, OpenSearch, and Perses.

---

## 1. Product Capabilities (v2.0)

- **Eight Core Cloud Services:**
  1. **Object Storage (`SeaweedFS`):** Multi-tenant private buckets, object upload/download/delete, image thumbnails, share links with expiry/revocation, and streamed quota enforcement.
  2. **PostgreSQL Studio (`customer-postgres`):** Isolated databases, schema explorer, table editor, bounded SQL editor with cancellation, query history, backups, and historical connection charts.
  3. **Authentication Studio (`Keycloak`):** Per-instance OIDC realms, custom Appearance Studio, email template previews, security policies, session management, and user management.
  4. **Static Website Hosting (`Caddy` + `CoreDNS`):** ZIP bundle validation, immutable deployments, preview isolation, custom domains, and rollback.
  5. **Container Hosting (`runtime-agent` + `build-agent` + `Traefik` + local OCI `registry:2`):** Approved-fixture builds, digest-pinned OCI images, Traefik dynamic file routing, stats, and bounded logs.
  6. **Cache as a Service (PostgreSQL-backed HTTP Cache):** Logical key-value store with TTL, JSON editor, counters, and hit/miss metrics (not native Redis wire protocol).
  7. **Message Queues (PostgreSQL Transactional Queues):** Transactional lease-based job queues with retry, dead-letter handling, and runnable producer/consumer examples.
  8. **Scheduled Jobs (`@cloud/worker`):** Cron-based recurring jobs targeting authorized Message Queues with overlap/missed policies and execution history.
- **Platform Orchestration, Security & Observability:**
  - **Application Templates & Unified Deployments:** One-click provisioning across 6 starter templates and unified static + container deployment center.
  - **Secrets Manager:** AES-256-GCM encrypted secrets, version history, rotation metadata, access logs, application bindings, and revocation enforcement.
  - **Git Integration & CI/CD (`LOCAL_MANAGED_GIT` + `TRUSTED_FIXTURE_PIPELINE`):** Workspace-isolated Git repositories, immutable trusted-fixture builds, SHA-256 artifact binding, and session-only production approvals.
  - **Observability & Alerts (`BOUNDED_POSTGRES_WORKER_TELEMETRY`):** Worker-driven health & metric sweeps, SVG historical charts, secret-redacted Logs Explorer, durable alert deduplication, and in-dashboard incident delivery.
- **Deferred Engines (Local 7.91 GiB RAM Host):**
  - OpenBao, Gitea, Woodpecker CI, Prometheus, Alertmanager, OpenTelemetry Collector, Fluent Bit, OpenSearch, and Perses are intentionally deferred due to host memory constraints.

## 2. Local Hardware & Startup Commands

- **Tested Local Host:** Windows, ~7.91 GiB RAM, Docker Desktop + Node 20+ + pnpm.
- **Startup / Status / Shutdown:**
  - `.\scripts\local-start.ps1`
  - `.\scripts\local-status.ps1`
  - `.\scripts\local-stop.ps1` (preserves Docker volumes and customer data)
- **Local URLs:**
  - Web Console & Docs: `http://127.0.0.1:3000` (`/docs`, `/dashboard`, `/admin`)
  - Control-Plane API: `http://127.0.0.1:4000/api/v1`
  - Keycloak: `http://127.0.0.1:8080`
  - Caddy Static Sites: `http://127.0.0.1:8088` | Traefik Containers: `http://127.0.0.1:8090`

---

## 2. Project Structure

```text
apps/
  api/                  NestJS control-plane API (port 4000)
  web/                  Next.js 15 dashboard & public portal (port 3000)
  worker/               BullMQ provisioning, outbox, and usage-metering worker
  runtime-agent/        Isolated container runtime HTTP agent (port 4010)
  build-agent/          Isolated container fixture build agent (port 4020)
packages/
  database/             Generated Prisma Client & DB helpers
  database-migrations/  Prisma schema & SQL migrations (67 tables)
  provisioning/         Provider adapters & provisioning contracts
  sdk/                  TypeScript SDK (@cloud/sdk)
  cli/                  Developer Cloud CLI (@cloud/cli, bin: devcloud)
infrastructure/
  compose/              Local Docker Compose stacks (compose.yaml)
  ...                   Local SeaweedFS, Postgres, Caddy, CoreDNS, Traefik configs
deploy/
  docker/               Production multi-stage Dockerfiles (Dockerfile.services, Dockerfile.web)
  production/           Production Compose, .env.production.example, wizard & Ubuntu scripts
  monitoring/           Prometheus & alert rules
  traefik/              Production Traefik static & dynamic TLS configs
  backup/               Restic backup & isolated restore verification scripts
  RUNBOOKS.md           Operational runbooks
  SPRINT_10F_B_CHECKLIST.md  Remaining Linux production qualification checklist
  RELEASE_INVENTORY.md  Sanitized release file inventory
scripts/
  local-start.ps1       Windows PowerShell local startup script
  local-status.ps1      Windows PowerShell health & port status script
  local-stop.ps1        Windows PowerShell shutdown script (preserves volumes)
examples/               End-to-end SDK & service integration examples
```

---

## SeaweedFS object storage

The storage explorer renders optimized WebP previews for supported images.
Authenticated preview URLs accept `variant=thumbnail` for a 320 px bound and
`variant=preview` for a 1280 px bound. Original downloads and expiring share
links remain available. Append the same variant query to an expiring share URL
for inline WebP delivery.

## Console navigation and deployment configuration

Open **Workspaces** in the console sidebar to browse the tenant hierarchy.

```text
/workspaces
  /:workspace
    /operations/:operationId
    /projects/:project
      /credentials
      /environments/:environment
        /databases/:database/{overview,tables,sql-editor,connection,backups,metrics,settings}
        /storage/:bucket
        /applications/:resourceId/:tab
        /auth/:resourceId/:tab
        /static-hosting/:resourceId/:tab
        /queues/:resourceId/:tab
        /schedules/:resourceId/:tab
        /cache/:resourceId/:tab
```

The browser uses same-origin API routes. The web process forwards them to the
control plane. Docker builds use `INTERNAL_API_ORIGIN=http://api:4000` and native
local builds use `http://127.0.0.1:4000` by default. For a split web/API deployment,
set `INTERNAL_API_ORIGIN` when building the web app.

Use [the production environment template](deploy/production/.env.production.example)
with your authorized DNS names, database accounts, backup destination, and
independently generated server secrets. The deployment wizard generates local
secret material for the draft. Keep provider credentials and private keys in
deployment configuration outside the build context. The
[Linux qualification checklist](deploy/SPRINT_10F_B_CHECKLIST.md) tracks public
release prerequisites.

## 3. Prerequisites & Local Startup / Shutdown

### Prerequisites
- **Windows 10/11** with **Docker Desktop** (Linux containers)
- **Node.js 24.x** (`>=24.0.0 <25.0.0`) and **pnpm 10.11.0**
- Configured `.env` at repository root (copied from `.env.example` with local secrets)

### Startup (Preserves Existing Data & Volumes)
```powershell
.\scripts\local-start.ps1
```
This starts Docker infrastructure (`infrastructure/compose/compose.yaml`) without removing volumes, strips privileged DB bootstrap credentials from daemon environments, sets `BUILD_AGENT_URL=http://127.0.0.1:4020`, and starts `runtime-agent`, `build-agent`, `worker`, `api`, and `web`.

### Local service files

Windows local startup places hosting files, managed Git repositories, backups, upload and build staging files, and daemon logs in the sibling `developer-cloud-data` directory. Set `DEVCLOUD_DATA_ROOT` to an absolute path outside the checkout to choose another directory. PostgreSQL, Valkey, SeaweedFS, Keycloak, and registry data persist in their existing Docker volumes.

For an older checkout, stop the daemons and infrastructure first. Move the contents of the old `.data` directory into the external data directory and move `logs` into its `logs` subdirectory before restarting. Preserve the Docker volumes.

### Status Check
```powershell
.\scripts\local-status.ps1
```

### Shutdown
```powershell
# Stop Node.js daemons only (leave Docker infrastructure running):
.\scripts\local-stop.ps1

# Stop Node.js daemons AND Docker containers (preserves all persistent volumes):
.\scripts\local-stop.ps1 -IncludeInfra
```
> **Never** run `docker compose down -v` or reset Main PostgreSQL if you want to preserve existing workspaces, resources, and customer data.

---

## 4. Local Service URLs

| Service | Local URL / Address |
|---|---|
| Web Dashboard & Public Site | `http://127.0.0.1:3000` |
| Control-Plane API | `http://127.0.0.1:4000` |
| API Liveness / Readiness | `http://127.0.0.1:4000/api/v1/health/live`, `/api/v1/health/ready` |
| Public Beta & Pricing Pages | `/`, `/pricing`, `/status`, `/beta`, `/support`, `/legal` |
| Platform Admin & Beta Gates | `http://127.0.0.1:3000/admin`, `/admin/beta` |
| Runtime Agent | `http://127.0.0.1:4010` (Bearer-authenticated) |
| Build Agent | `http://127.0.0.1:4020` |
| Local OCI Registry | `127.0.0.1:5000` |
| Platform PostgreSQL / Customer PostgreSQL | `127.0.0.1:5432` / `127.0.0.1:5433` |
| Valkey | `127.0.0.1:6379` |
| Keycloak | `http://127.0.0.1:8080` |
| SeaweedFS S3 | `http://127.0.0.1:8333` |
| Caddy (Static Sites) / Traefik (Containers) | `http://127.0.0.1:8088` / `http://127.0.0.1:8090` |
| CoreDNS | `127.0.0.1:15353` (UDP/TCP) |

---

## 5. Operator & Developer Quickstarts

### Customer Dashboard Access
1. Open `http://127.0.0.1:3000/signup` (or `/login`) to sign up / sign in via Better Auth.
2. Complete workspace onboarding at `/dashboard/onboarding`, then manage Projects, Resources, API Keys, Usage, and Billing from `/dashboard`.
3. When `inviteOnlyRegistration` is enabled on `/admin/beta`, redeem a single-use email-bound invitation at `/beta` (`POST /api/v1/beta/invitations/redeem`) before signing up.

### Administrator Bootstrap & MFA
- Grant `PLATFORM_OWNER` or `PLATFORM_ADMIN` via `PlatformAdminRole` in Main PostgreSQL (`127.0.0.1:5432`) or by an existing `PLATFORM_OWNER` at `/admin/users`.
- When `ADMIN_MFA_ENFORCED=true`, enroll TOTP MFA via `POST /api/v1/admin/mfa/enroll` and `POST /api/v1/admin/mfa/verify` (sessions are bound in Valkey; one-time recovery codes are issued on enrollment and can be rotated via `POST /api/v1/admin/mfa/regenerate-recovery`).

### TypeScript SDK (`@cloud/sdk`)
```ts
import { DeveloperCloudClient } from '@cloud/sdk';

const client = new DeveloperCloudClient({
  baseUrl: 'http://127.0.0.1:3000',
  apiKey: process.env.DEVCLOUD_API_KEY!,
});

const whoami = await client.whoami();
const workspaces = await client.listWorkspaces();
```
See [examples/README.md](examples/README.md) for runnable scripts (`storage-upload-download.mjs`, `postgres-query.mjs`, `oidc-confidential-client.mjs`, `static-site-deploy.mjs`, `container-lifecycle.mjs`).

### CLI (`@cloud/cli`)
```powershell
node packages/cli/dist/bin.js --help
node packages/cli/dist/bin.js login --base-url http://127.0.0.1:3000
node packages/cli/dist/bin.js whoami
node packages/cli/dist/bin.js workspace list
```

### Five Cloud Service Quickstarts (CLI)
1. **Object Storage:** `devcloud storage buckets create --project <id> --env <id> --name assets` -> `devcloud storage upload <bucketId> hello.txt ./hello.txt`
2. **PostgreSQL Hosting:** `devcloud databases create --project <id> --env <id> --name appdb` -> `devcloud databases stats <dbId>`
3. **Application Auth:** `devcloud auth instances create --project <id> --env <id> --name appauth` -> `devcloud auth instances get <id>` (customize login, registration, reset, and MFA branding via **Dashboard -> Authentication -> Instance -> Appearance Studio**)
4. **Static Hosting:** `devcloud sites create --project <id> --env <id> --name docs --subdomain docs-demo` -> `devcloud sites deploy <siteId> ./examples/static-site-bundle/site.zip`
5. **Container Hosting:** `devcloud builds create --project <id> --env <id> --repo web --file ./examples/static-site-bundle/site.zip --fixture static-nginx-alpine` -> `devcloud containers create --project <id> --env <id> --name web --image <imageKey> --subdomain web-demo`

---

## 6. Current `FREE` Plan & Service Limitations

- **Active Plan:** `FREE` (`v1`, `INR 0.00` monthly base). `DEVELOPER_PLUS` exists in plan metadata as **non-purchasable** (`paidPlans: false`, `paymentCollection: false`).
- **Authoritative `FREE` (`planv_free_v1`) Limits:** Up to `10` total active workspace resources (`5` max workspaces per user in `PlatformBetaControl`):
  - **Object Storage:** `3` buckets / `1024 MiB` enforced storage (hard count & streamed byte limit)
  - **PostgreSQL DBaaS:** `2` databases / `512 MiB` reserved storage / `256 MiB` RAM / `500m` CPU (reserved allocation)
  - **Application Auth (Keycloak):** `1` instance / `256 MiB` RAM / `250m` CPU (`100` users / `3` clients service-level default)
  - **Static Website Hosting:** `3` websites / `450 MiB` storage (hard count & bundle limit)
  - **Container Hosting:** `1` application / `256 MiB` RAM / `250m` CPU (trusted fixture builds & allowlisted images only)
- **Disabled / Restricted Capabilities (Fail-Closed):**
  - `arbitraryBuilds: false` — Only approved fixture builds (`static-nginx-alpine`) and allowlisted/digest-pinned local registry images are permitted.
  - `directS3Writes: false` — Object writes route through the control-plane API with streamed byte-limit checks.
  - `paidPlans: false` & `paymentCollection: false` — No real payment gateway or customer charging is active.
  - Local container hosting runs without Linux `gVisor` (`runsc`) isolation on Windows; public untrusted workloads remain prohibited until Sprint 10F-B Linux qualification.

---

## 7. Production Deployment Files & Image Build

- **Production Artifacts (`deploy/`):**
  - Dockerfiles: `deploy/docker/Dockerfile.services`, `deploy/docker/Dockerfile.web`
  - Production Compose & Env: `deploy/production/docker-compose.yml`, `deploy/production/.env.production.example`
  - Provisioning & Setup Scripts: `deploy/production/scripts/deploy-wizard.mjs`, `deploy/production/scripts/ubuntu-24.04-setup.sh`, `deploy/production/scripts/deploy-up.sh`, `deploy/production/scripts/deploy-manage.sh`
  - Reverse Proxy & Monitoring: `deploy/traefik/traefik.prod.yml`, `deploy/traefik/dynamic.prod.yml`, `deploy/monitoring/prometheus.yml`, `deploy/monitoring/alerts.yml`
  - Backup & Runbooks: `deploy/backup/backup-all.sh`, `deploy/backup/restore-isolated.sh`, `deploy/RUNBOOKS.md`, `deploy/SPRINT_10F_B_CHECKLIST.md`
- **Verified Production API Image Build Command:**
  ```powershell
  docker build --target api -f deploy/docker/Dockerfile.services -t devcloud-api:prod-check .
  ```
  *(Preserved locally as `devcloud-api:prod-check`.)*

---

## 8. Customer-Facing Terminology & Information Visibility Standard

- **Customer-Facing Service Names:** All customer UI, documentation, and API error messages use Developer Cloud product terminology (`PostgreSQL Database`, `Object Storage`, `Authentication`, `Static Hosting`, `Container Hosting`, `Cache`, `Message Queues`, `Scheduled Jobs`, `Secrets Manager`, `Git Repositories`, `CI/CD`, `Deployments`, `Monitoring`, `Alerts`, `Domain Management`, `API Keys`, `Usage & Billing`).
- **Hidden Internal Implementation Details:** Internal engine names, storage/proxy vendors, internal runner enums, and network/process identifiers (e.g., `SeaweedFS`, `Keycloak`, `Caddy`, `Traefik`, `CoreDNS`, `Valkey`, `BullMQ`, `AES_256_GCM_ENV_KEY`, `LOCAL_MANAGED_GIT`, `TRUSTED_FIXTURE_PIPELINE`, `BOUNDED_POSTGRES_WORKER_TELEMETRY`) are omitted from customer views and retained only in `/admin` operator pages and technical architecture docs.
- **Preserved Customer Integration Details:** Customer-required integration parameters—PostgreSQL versions and connection strings, OIDC issuer URLs, client IDs, redirect URLs, JWKS endpoints, S3-compatible/HTTP endpoint limitations, container image references, and permission scopes—remain visible where customers configure or connect applications.
