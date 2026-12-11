# Container Image Inventory

Observed local Docker images and digests on the host:

| Image | Tag | Digest | Role |
| --- | --- | --- | --- |
| `postgres` | `17-bookworm` | (local pinned tag) | Control-plane DB |
| `postgres` | `17.12-trixie` | (local pinned tag) | Customer & Keycloak DB |
| `valkey/valkey` | `8.1.1` | (local pinned tag) | Cache, locks & BullMQ |
| `chrislusf/seaweedfs` | `4.34` | (local pinned tag) | Object storage (S3/Filer/Master/Volume) |
| `quay.io/keycloak/keycloak` | `26.8.2` | (local pinned tag) | Customer OIDC authentication |
| `traefik` | `v3.3.6` | (local pinned tag) | App runtime gateway |
| `caddy` | `2.10.0-alpine` | (local pinned tag) | Static site gateway |
| `coredns/coredns` | `1.12.1` | (local pinned tag) | Local test DNS |
| `registry` | `2` | (local pinned tag) | Local OCI registry |
| `127.0.0.1:5000/.../studenthub-backend` | `v3` | `sha256:7fe302ec11ed26310dfd90dbf3cf1c11d925ad1faf34a6f4d6499141da7b78d3` | Managed StudentHub backend |
| `127.0.0.1:5000/.../studenthub-worker` | `v3` | `sha256:0bda2e41df2da5022d661b95abd61a5aeeac5540c94703b78dc3c91f1cae253d` | Managed StudentHub worker |

Pinned tags are preserved only for local development; production staging requires immutable `@sha256:...` digests and Trivy/Syft verification.
