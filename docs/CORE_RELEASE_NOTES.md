# Developer Cloud — Core Release Notes (Sprint 35)

## Summary
Sprint 35 completes the core local Developer Cloud platform milestone prior to commercial launch preparation.

## Key Enhancements
- **First-Class `BACKGROUND_WORKER` Hosting:** Strict `workloadType` enum validation (`WEB_SERVICE` | `BACKGROUND_WORKER`), private internal-only execution (no public ingress), safe `entrypoint`/`command` overrides, and dashboard workload type selection.
- **Real Worker Health & Bounded Recovery:** Added `STARTING`, `HEALTHY`, `DEGRADED`, `STALLED`, `STOPPED`, `FAILED`, and `RECOVERING` states; private `/tmp/...` worker heartbeat probing (`probeManagedWorkerHeartbeat`); bounded stalled-worker recovery without duplicate consumers.
- **Versioned Deployment Config Snapshots:** `ContainerDeployment.configSnapshotJson` records immutable configuration (digest, workload type, entrypoint/command, limits, health config, service bindings) while keeping plaintext secrets out of snapshots and failing closed on revoked secrets across deploy, start, restart, and rollback.
- **Persistent Same-Origin Routing:** `GET/PUT/DELETE /static-sites/:siteId/backend-routes` enforces same-project/same-environment boundaries, rejects reserved prefixes, restores previous Caddy config on reload failure, persists routes in `StaticSite.configJson`, regenerates overrides on startup, and exposes a Dashboard configuration card.
- **Queue Backlog Management:** Added job filtering by `name`, `status`, and `olderThanHours`, plus explicit-confirmation `POST /queues/:queueId/backlog/cancel` with audit logging and Dashboard UI controls.
- **SDK & CLI Parity:** Extended `@cloud/sdk` and `@cloud/cli` for worker creation/updates, env vars, service bindings, recovery events, database backups/restore, backend routing, queue backlog management, and schedule pause/resume/runs.
