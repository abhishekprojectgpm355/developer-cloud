# Platform Architecture

Developer Cloud is a NestJS + Next.js + PostgreSQL + Valkey + SeaweedFS + Keycloak + Docker control plane organized around a strict tenant-scoped resource hierarchy:

`Platform -> Account -> Workspace -> Project -> Environment -> Resource -> Child Entities`

- **Control Plane (`apps/api`):** Versioned under `/api/v1` with centralized URL resolution (`src/config/platform-urls.ts`), fail-closed production guards (`src/config/production-guard.ts`), and server-side workspace authorization (`WorkspaceAuthzService`).
- **Background Workers (`apps/worker`):** BullMQ operation processor, outbox dispatcher, metering collector, telemetry collector, container recovery reconciler, scheduler, and subscription renewal worker.
- **Agents (`apps/runtime-agent`, `apps/build-agent`):** Token-authenticated local/Linux execution boundaries.
