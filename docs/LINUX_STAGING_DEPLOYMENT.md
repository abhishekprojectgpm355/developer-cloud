# Linux Staging Deployment & Capacity Planning (Ubuntu 24.04 LTS)

## Capacity Estimate
| Tier | vCPU | RAM | Storage | Notes |
| --- | --- | --- | --- | --- |
| **Minimum Staging** | 4 vCPU | 16 GiB | 160 GB NVMe | Control plane + PostgreSQL + Valkey + SeaweedFS + Keycloak + limited customer workloads |
| **Preferred Staging** | 8 vCPU | 32 GiB | 320 GB NVMe | Adds headroom for Docker builds, `runsc` isolation, Prometheus/Loki/Fluent Bit, and isolated DR restore drills |

> Offsite `restic` backup storage must reside on separate external object/S3-compatible storage (not the same host).

## Handover Script
Run `deploy/linux/sprint43-staging-handover.sh` on Ubuntu 24.04 LTS after provisioning host, `docker`, `runsc`, `restic`, `syft`, and `trivy`.
