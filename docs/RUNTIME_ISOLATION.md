# Developer Cloud — Runtime Isolation & gVisor Integration

## 1. Centralized Runtime Policy (`apps/runtime-agent/src/docker-cli.ts`)
Every managed container (`WEB_SERVICE` and `BACKGROUND_WORKER`) is created with:
- Non-root `USER` (verified on trusted private registry images; root UID `0` rejected)
- `--read-only` root filesystem + bounded `--tmpfs` (`noexec,nosuid,nodev`)
- `--cap-drop=ALL` + `--security-opt no-new-privileges:true`
- `--pids-limit`, `--memory`, `--memory-swap`, `--cpus`
- Bounded `json-file` logging (`max-size=5m`, `max-file=2`)
- Per-workspace `--internal` Docker bridge (`dc-net-<workspaceId>`) with `traefik` and `customer-postgres` aliases only
- When `REQUIRE_GVISOR=true`, `--runtime runsc` is mandatory with zero fallback to `runc`.

## 2. Capability State Model (`GET /v1/capabilities`)
`getRuntimeCapabilities()` distinguishes four non-interchangeable states:
1. `configured`: `REQUIRE_GVISOR=true`
2. `available`: `docker info` reports `runsc`
3. `exercised`: `runsc` actually executed a container in the current runtime-agent process
4. `qualified`: `platform === 'linux' && GVISOR_QUALIFIED === 'true' && available`

## 3. Current Status
- **Local Windows Docker Desktop:** `configured: false`, `available: false`, `exercised: false`, `qualified: false`. Workspace Docker bridges isolate workspaces from each other and host agents, but are **not** hostile multi-tenant sandboxing.
- **Linux Preparation:** [install-gvisor-ubuntu24.sh](file:///D:/developer-cloud/infrastructure/production/scripts/install-gvisor-ubuntu24.sh) pins gVisor `20250210.0` with SHA-512 verification for Ubuntu 24.04 LTS.
