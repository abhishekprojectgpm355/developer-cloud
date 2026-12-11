# Developer Cloud — Local Operational Runbook

## Startup, Status, and Shutdown
- **Fresh clone:** `.\scripts\local-setup.ps1` initializes local infrastructure and waits for the API and login page. Install Node.js 24, pnpm 10.11.0 and Docker Desktop first. Stop any other stack using the same local ports before setup.
- **Start:** `.\scripts\local-start.ps1` (use `-SkipInfra` when Docker Compose services are already healthy).
- **Status:** `.\scripts\local-status.ps1`
- **Stop:** `.\scripts\local-stop.ps1` (preserves Docker volumes and database state).

If you supplied `-ProjectName` during setup, pass the same name to the start, status, and stop scripts.

## Health & Diagnostics
- Control-Plane API: `http://127.0.0.1:4000/api/v1/health/ready`
- Dashboard Web: `http://127.0.0.1:3000/`
- Runtime Agent: `http://127.0.0.1:4010/v1/health`
- Build Agent: `http://127.0.0.1:4020/v1/health`
- Scoped ServiceGateway: `http://127.0.0.1:4005` (internal Docker bridge access only)
- Daemon Logs: `D:\developer-cloud\logs\local-*.out.log` and `local-*.err.log`

## Managed Workloads & Recovery
- Managed containers run on per-workspace `--internal` Docker bridge networks (`dc-net-<workspaceId>`) with `traefik` and `customer-postgres` aliases.
- `ContainerRecoveryReconciler` (`apps/worker`) runs periodically:
  - Restarts/recreates unexpectedly stopped `RUNNING` apps (bounded by `MAX_CONSECUTIVE_RECOVERIES = 3` + exponential backoff).
  - Probes `BACKGROUND_WORKER` heartbeats when `healthHeartbeatPath` is set and restarts `STALLED` workers without spawning duplicate consumers.
  - Never restarts intentionally `STOPPED` applications.
- On API startup, `StaticHostingService.onModuleInit()` regenerates persisted Caddy same-origin backend route overrides (`caddy-config/sites/overrides/*.routes.caddy`).

## Queue Backlog Management
- Filter jobs via Dashboard (**Message Queues -> Jobs**) or CLI (`devcloud queues jobs <queueId> --name <name> --status WAITING`).
- Bulk cancellation requires explicit confirmation (`--confirm` / `confirm: true`) and records an `AuditEvent` (`queue.backlog_cancelled`).
