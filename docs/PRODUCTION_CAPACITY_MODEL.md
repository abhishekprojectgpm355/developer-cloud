# Developer Cloud — Production Capacity Model

## 1. Separation of Entitlements vs Physical Capacity
- **Customer Plan Entitlements (`FREE` defaults):** Unchanged; per-workspace overrides (`WorkspaceEntitlementOverride`) remain explicitly audited via `PlatformAdminAuditEvent`.
- **Physical Ceiling Guard:** `AdminService.updateCapacityConfig` enforces `maxGlobalMemoryMb <= PHYSICAL_MEMORY_MB` when `PHYSICAL_MEMORY_MB` is configured, preventing logical capacity from exceeding physical host headroom.

## 2. Provisional 16 GiB Single-Node Memory Budget
| Component | Compose `mem_limit` | Purpose |
|---|---:|---|
| OS & Kernel / Docker Overhead | ~2048 MiB | Ubuntu 24.04 LTS, page cache, containerd |
| `postgres` (Control Plane) | 1024 MiB | Platform DB |
| `customer-postgres` | 1536 MiB | Isolated customer DBs |
| `valkey` | 512 MiB | BullMQ / locks / cache |
| `keycloak` + `keycloak-postgres` | 1536 MiB | OIDC realms & users |
| `seaweedfs` + `registry` | 768 MiB | Object storage & private OCI registry |
| `api` + `worker` + `web` | 2304 MiB | Control plane & dashboard |
| `runtime-agent` + `build-agent` | 768 MiB | Runtime & build agents |
| `traefik` + `caddy` | 512 MiB | Ingress & static hosting |
| **Platform + OS Subtotal** | **~11,008 MiB** | **~5,376 MiB remaining** |

- **Customer Workload & Safety Headroom (~5,376 MiB):** Supports customer `CONTAINER_APP` web services & background workers (256 MiB each), deployment candidate overlap (rolling replacement before old container stop), build bursts, and safety headroom.
- **No customer count claim:** Supported multi-tenant customer counts will not be advertised until Linux load & qualification testing is completed.
