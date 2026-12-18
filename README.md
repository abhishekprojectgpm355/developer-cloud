# Developer Cloud

**Local-first, multi-tenant cloud platform** built with **Next.js 15**, **NestJS 11**, **Prisma 7**, **PostgreSQL 17**, **Valkey 8**, **BullMQ**, and **Better Auth**.

> **Release Status:** **Developer Cloud v2.1 Core Platform Complete (Local Preview)** — Qualified Local Core Acceptance.  
> Public production deployment remains **NO-GO** until the [Commercial Launch Backlog](docs/COMMERCIAL_LAUNCH_BACKLOG.md) and [Linux Production Qualification Checklist](deploy/SPRINT_10F_B_CHECKLIST.md) are completed.

[Quickstart](docs/QUICKSTART.md) · [Full-Stack Deployment](docs/FULLSTACK_DEPLOYMENT_GUIDE.md) · [Local Runbook](docs/LOCAL_RUNBOOK.md) · [Release Notes](docs/CORE_RELEASE_NOTES.md) · [Completion Inventory](CORE_PLATFORM_COMPLETION.md)

---

## Table of Contents

- [Core Cloud Services & Platform Capabilities](#core-cloud-services--platform-capabilities)
- [Verification & Capability Matrix](#verification--capability-matrix-local-preview)
- [Project Structure](#project-structure)
- [Local Quick Start](#local-quick-start)
- [Local Service Endpoints](#local-service-endpoints)
- [SDK & CLI Quickstarts](#sdk--cli-quickstarts)
- [Plan Limits & Guardrails (`FREE`)](#plan-limits--guardrails-free)
- [Production Deployment](#production-deployment)
- [Customer-Facing Terminology Standard](#customer-facing-terminology-standard)

---

## Core Cloud Services & Platform Capabilities

### Eight Core Services

| Service | Backing Engine | Key Capabilities |
|---|---|---|
| **Object Storage** | `SeaweedFS` | Multi-tenant private buckets, object upload/download/delete, on-the-fly WebP previews (`variant=thumbnail` 320px / `variant=preview` 1280px), expiring share links with revocation, streamed quota enforcement |
| **PostgreSQL Studio** | `customer-postgres` | Isolated databases, schema explorer, table editor, bounded SQL editor with cancellation, query history, backups, and historical connection charts |
| **Authentication Studio** | `Keycloak` | Per-instance OIDC realms, custom Appearance Studio, email template previews, security policies, session management, and user management |
| **Static Website Hosting** | `Caddy` + `CoreDNS` | ZIP bundle validation, immutable deployments, preview isolation, custom domains, and rollback |
| **Container Hosting** | `runtime-agent` + `build-agent` + `Traefik` + `registry:2` | Approved-fixture builds, digest-pinned OCI images, Traefik dynamic file routing, stats, and bounded logs |
| **Cache as a Service** | PostgreSQL-backed HTTP | Logical key-value store with TTL, JSON editor, counters, and hit/miss metrics (not native Redis wire protocol) |
| **Message Queues** | PostgreSQL Transactional | Transactional lease-based job queues with retry, dead-letter handling, and runnable producer/consumer examples |
| **Scheduled Jobs** | `@cloud/worker` | Cron-based recurring jobs targeting authorized Message Queues with overlap/missed policies and execution history |

### Platform Orchestration, Security & Observability

- **Unified Console & Navigation:** Workspace Overview, categorized collapsible sidebar, `Ctrl+K` tenant-scoped Global Search, Unified Resource Catalog, and dark/light themes.
- **Application Templates & Unified Deployments:** One-click provisioning across 6 starter templates and a unified static + container deployment center.
- **Secrets Manager:** `AES-256-GCM` encrypted secrets, version history, rotation metadata, access logs, application bindings, and revocation enforcement (blocks future resolution/deployments).
- **Git Integration & CI/CD (`LOCAL_MANAGED_GIT` + `TRUSTED_FIXTURE_PIPELINE`):** Workspace-isolated Git repositories, immutable trusted-fixture builds, `SHA-256` artifact binding (`BLOCKED` on modified source), and session-only production approvals.
- **Observability & Alerts (`BOUNDED_POSTGRES_WORKER_TELEMETRY`):** Worker-driven health & metric sweeps, SVG historical charts, secret-redacted Logs Explorer, durable alert deduplication, and in-dashboard incident delivery.
- **Developer Tooling:** Scoped API keys, TypeScript SDK (`@cloud/sdk`), and CLI (`@cloud/cli`, binary `devcloud`).

---

## Verification & Capability Matrix (Local Preview)

- **Implemented & Live-Verified:**
  - Unified Workspace Overview, Global Search (`Ctrl+K`), Unified Resource Catalog, and theme switching.
  - All 8 core cloud services, 6 Application Templates, Unified Deployments, Secrets Manager, Local Managed Git & Trusted Fixture CI/CD, and Bounded Observability & Alerts.
- **Implemented with Known Local Limitations:**
  - `FREE` plan entitlement defaults and PostgreSQL-backed cache/queue physical disk accounting remain bounded under local development admission and are retained in the production qualification backlog.
  - Pipeline restart recovery relies on persisted stage states; automatic mid-stage worker resume for arbitrary external runners is not implemented.
  - Telemetry retention (`24h` / `1440` samples per resource / `10 MiB` logs per workspace), `SECRETS_MANAGER_ENCRYPTION_KEY` rotation, and PostgreSQL backup recovery are local-only; database backups alone cannot decrypt stored secrets without the external encryption key.
- **Disabled in Local Preview:**
  - Payment activation (`DEVELOPER_PLUS` non-purchasable), SMTP email delivery & outbound alert webhooks, arbitrary customer Dockerfiles/code execution, external Git webhooks/cloning, and customer OTLP ingestion.
- **Deferred Infrastructure Engines (~7.91 GiB Host RAM Constraint):**
  - OpenBao, Gitea, Woodpecker CI, Prometheus, Alertmanager, OpenTelemetry Collector, Fluent Bit, OpenSearch, and Perses.

---

## Project Structure

```text
apps/
  api/                  NestJS 11 control-plane API (port 4000)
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
  SPRINT_10F_B_CHECKLIST.md  Linux production qualification checklist
  RELEASE_INVENTORY.md  Sanitized release file inventory
scripts/
  local-start.ps1       Windows PowerShell local startup script
  local-status.ps1      Windows PowerShell health & port status script
  local-stop.ps1        Windows PowerShell shutdown script (preserves volumes)
examples/               End-to-end SDK & service integration examples
```

### Routing & API Forwarding

The browser uses same-origin API routes forwarded by the Next.js web process to the control plane (`INTERNAL_API_ORIGIN=http://api:4000` in Docker builds; `http://127.0.0.1:4000` by default for native local builds). For split web/API deployments, set `INTERNAL_API_ORIGIN` when building `@cloud/web`.

Console workspace hierarchy:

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

---

## Local Quick Start

### Prerequisites

- **Windows 10/11** with **Docker Desktop** (Linux containers) — tested on ~7.91 GiB RAM host
- **Node.js 24.x** (`>=24.0.0 <25.0.0`) and **pnpm 10.11.0**
- Root `.env` file copied from `.env.example` and configured with local secrets

### Startup, Status & Shutdown

```powershell
# Start Docker infrastructure (preserving volumes) and all 5 Node.js daemons
.\scripts\local-start.ps1

# Check container health, TCP ports, and HTTP endpoints
.\scripts\local-status.ps1

# Stop Node.js daemons only (leave Docker infrastructure running)
.\scripts\local-stop.ps1

# Stop Node.js daemons AND Docker containers (preserves persistent volumes)
.\scripts\local-stop.ps1 -IncludeInfra
```

> **Data Persistence:** Windows local startup stores hosting files, managed Git repositories, backups, staging files, and daemon logs in the sibling `developer-cloud-data` directory (override via `DEVCLOUD_DATA_ROOT`). Never run `docker compose down -v` if you want to preserve workspaces and customer data.  
> For older checkouts, stop daemons and infrastructure first, move `.data` contents into the external data directory, and move `logs` into its `logs` subdirectory before restarting.

---

## Local Service Endpoints

| Service | Local URL / Address |
|---|---|
| Web Console & Public Portal | `http://127.0.0.1:3000` |
| Public Auth-Free Pages | `/`, `/services`, `/pricing`, `/docs`, `/status` |
| Auth & Beta Pages | `/login`, `/signup`, `/beta`, `/support`, `/legal` |
| Platform Admin & Beta Gates | `http://127.0.0.1:3000/admin`, `/admin/beta` |
| Control-Plane API | `http://127.0.0.1:4000/api/v1` |
| API Liveness / Readiness | `http://127.0.0.1:4000/api/v1/health/live`, `/api/v1/health/ready` |
| Runtime Agent | `http://127.0.0.1:4010` (Bearer-authenticated) |
| Build Agent | `http://127.0.0.1:4020` |
| Local OCI Registry | `127.0.0.1:5000` |
| Platform / Customer PostgreSQL | `127.0.0.1:5432` / `127.0.0.1:5433` |
| Valkey | `127.0.0.1:6379` |
| Keycloak | `http://127.0.0.1:8080` |
| SeaweedFS S3 | `http://127.0.0.1:8333` |
| Caddy (Static Sites) / Traefik (Containers) | `http://127.0.0.1:8088` / `http://127.0.0.1:8090` |
| CoreDNS | `127.0.0.1:15353` (UDP/TCP) |

---

## SDK & CLI Quickstarts

### Customer & Admin Bootstrap

1. Sign up or sign in at `http://127.0.0.1:3000/signup` (or `/login`) via Better Auth. If `inviteOnlyRegistration` is enabled on `/admin/beta`, redeem a single-use email-bound invitation at `/beta` (`POST /api/v1/beta/invitations/redeem`) first.
2. Complete workspace onboarding at `/dashboard/onboarding`, then manage Projects, Resources, API Keys, Usage, and Billing from `/dashboard`.
3. **Platform Admin:** Grant `PLATFORM_OWNER` or `PLATFORM_ADMIN` via `PlatformAdminRole` in Main PostgreSQL (`127.0.0.1:5432`) or via `/admin/users`. When `ADMIN_MFA_ENFORCED=true`, enroll TOTP MFA via `POST /api/v1/admin/mfa/enroll` and `POST /api/v1/admin/mfa/verify`.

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

Runnable integration scripts (`storage-upload-download.mjs`, `postgres-query.mjs`, `oidc-confidential-client.mjs`, `static-site-deploy.mjs`, `container-lifecycle.mjs`) are available in [examples/README.md](examples/README.md).

### CLI (`@cloud/cli`)

```powershell
node packages/cli/dist/bin.js --help
node packages/cli/dist/bin.js login --base-url http://127.0.0.1:3000
node packages/cli/dist/bin.js whoami
node packages/cli/dist/bin.js workspace list
```

```powershell
# 1. Object Storage
devcloud storage buckets create --project <id> --env <id> --name assets
devcloud storage upload <bucketId> hello.txt ./hello.txt

# 2. PostgreSQL Hosting
devcloud databases create --project <id> --env <id> --name appdb
devcloud databases stats <dbId>

# 3. Application Auth (customize branding in Dashboard -> Authentication -> Instance -> Appearance Studio)
devcloud auth instances create --project <id> --env <id> --name appauth
devcloud auth instances get <id>

# 4. Static Hosting
devcloud sites create --project <id> --env <id> --name docs --subdomain docs-demo
devcloud sites deploy <siteId> ./examples/static-site-bundle/site.zip

# 5. Container Hosting
devcloud builds create --project <id> --env <id> --repo web --file ./examples/static-site-bundle/site.zip --fixture static-nginx-alpine
devcloud containers create --project <id> --env <id> --name web --image <imageKey> --subdomain web-demo
```

---

## Plan Limits & Guardrails (`FREE`)

- **Active Plan:** `FREE` (`planv_free_v1`, `INR 0.00`/month). `DEVELOPER_PLUS` exists in metadata as **non-purchasable** (`paidPlans: false`, `paymentCollection: false`).
- **Workspace Quotas:** Up to `10` active workspace resources (`5` max workspaces per user in `PlatformBetaControl`):
  - **Object Storage:** `3` buckets / `1024 MiB` enforced storage
  - **PostgreSQL DBaaS:** `2` databases / `512 MiB` reserved storage / `256 MiB` RAM / `500m` CPU
  - **Application Auth:** `1` instance / `256 MiB` RAM / `250m` CPU (`100` users / `3` clients default)
  - **Static Hosting:** `3` websites / `450 MiB` storage
  - **Container Hosting:** `1` application / `256 MiB` RAM / `250m` CPU
- **Fail-Closed Guardrails:**
  - `arbitraryBuilds: false` — Only approved fixture builds (`static-nginx-alpine`) and allowlisted/digest-pinned local registry images are permitted.
  - `directS3Writes: false` — Object writes route through the control-plane API with streamed byte-limit checks.
  - `paidPlans: false` & `paymentCollection: false` — No real payment gateway or customer charging is active.
  - Local container hosting runs without Linux `gVisor` (`runsc`) isolation on Windows; public untrusted workloads remain prohibited until Sprint 10F-B Linux qualification.

---

## Production Deployment

- **Templates & Scripts:** Use [deploy/production/.env.production.example](deploy/production/.env.production.example) with your authorized DNS names, database accounts, backup destination, and independently generated server secrets (kept outside the build context). See [deploy/RUNBOOKS.md](deploy/RUNBOOKS.md) and [deploy/SPRINT_10F_B_CHECKLIST.md](deploy/SPRINT_10F_B_CHECKLIST.md).
- **Verified Production API Image Build:**
  ```powershell
  docker build --target api -f deploy/docker/Dockerfile.services -t devcloud-api:prod-check .
  ```

---

## Customer-Facing Terminology Standard

- **Customer-Facing Service Names:** Customer UI, documentation, and API errors use Developer Cloud product terminology (`PostgreSQL Database`, `Object Storage`, `Authentication`, `Static Hosting`, `Container Hosting`, `Cache`, `Message Queues`, `Scheduled Jobs`, `Secrets Manager`, `Git Repositories`, `CI/CD`, `Deployments`, `Monitoring`, `Alerts`, `Domain Management`, `API Keys`, `Usage & Billing`).
- **Hidden Internal Details:** Internal engine names, proxy/storage vendors, runner enums, and network/process identifiers are omitted from customer views and retained only in `/admin` operator pages and architecture docs.
- **Preserved Integration Parameters:** PostgreSQL versions and connection strings, OIDC issuer URLs, client IDs, redirect URLs, JWKS endpoints, S3-compatible/HTTP endpoint notes, container image references, and permission scopes remain visible where customers configure or connect applications.
