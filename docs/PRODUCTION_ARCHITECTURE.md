# Developer Cloud — Production Architecture (Single-Node Reference)

> **Status:** Production packaging & Compose foundation implemented; **not yet deployed or qualified on a Linux server**. Single-node deployment does **not** provide multi-node high availability.

## 1. Provisional Target Host Sizing (Planning Reference Only)
- **OS:** Ubuntu Server 24.04 LTS (x86-64)
- **Compute / RAM:** 4 vCPU, 16 GiB RAM
- **Storage:** 160 GiB SSD/NVMe + separate offsite backup destination (`BACKUP_DESTINATION_URI`)
- **Network:** Public IPv4 (`80/tcp`, `443/tcp` only)

## 2. Network Segmentation (`infrastructure/production/compose.yaml`)
| Network | Internal Only | Attached Services | Purpose |
|---|---|---|---|
| `edge_public` | No | `traefik`, `caddy`, `web`, `api`, `keycloak` | Public HTTPS ingress (`80`/`443` on Traefik only) |
| `control_plane` | Yes | `web`, `api` | Internal SSR/API proxy (`http://api:4000`) |
| `data_services` | Yes | `postgres`, `customer-postgres`, `valkey`, `keycloak-postgres`, `keycloak`, `seaweedfs`, `api`, `worker`, `migrate` | Platform & backing data plane (no host port exposure) |
| `customer_db_internal` | Yes | `customer-postgres` | Isolated customer PostgreSQL connectivity |
| `runtime_mgmt` | Yes | `runtime-agent`, `registry`, `api`, `worker`, `traefik` | Managed container orchestration & private OCI pulls |
| `build_isolated` | Yes | `build-agent`, `registry`, `api`, `worker` | Trusted build execution & registry push |
| `observability_internal` | Yes | `api`, `worker` | Internal telemetry & metrics |

## 3. Security Boundaries & Hostile Isolation Prerequisite
- **No exposed management/data ports:** PostgreSQL, Valkey, SeaweedFS, Registry, `runtime-agent` (`4010`), `build-agent` (`4020`), and `ServiceGateway` (`4005`) have zero host port bindings.
- **Container hardening:** `read_only: true`, `tmpfs`, `cap_drop: [ALL]`, `no-new-privileges: true`, non-root `USER node`, bounded `mem_limit` and `cpus`.
- **Hostile workload isolation:** Ordinary Docker networking (`--internal` bridges) isolates workspaces from each other and from host management ports, but **is not hostile multi-tenant sandboxing**. `REQUIRE_GVISOR=true` (`CONTAINER_RUNTIME=runsc`) and `ALLOW_UNTRUSTED_PUBLIC_WORKLOADS=false` remain enforced until gVisor/runsc is qualified on Ubuntu 24.04 LTS in Sprint 37.
