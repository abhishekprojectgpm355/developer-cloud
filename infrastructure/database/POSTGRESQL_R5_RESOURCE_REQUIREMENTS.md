# PostgreSQL R5 Resource & Scanner Requirements

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-P1-J` | **Date (UTC):** `2026-11-28` | **Status:** `PLANNED`

## 1. Authenticated Scanners (Reuse Only)

- **Trivy:** `v0.76.2` (`DD07ADF881A72B54D1A922191D62FA939938DF2155BE85A727DA93B67B24E617`) — fresh `trivy-db:2` (`<24h`) required before future scans; zero finding suppression; no external upload.
- **Syft:** `v1.57.2` (`5C9D2BA5AFFAE29C3C5BA5796AD28FC72780189FAFCB893544325902A298B17E`) — SPDX JSON SBOM on built Linux artifact.

### Planned Future Commands (Not Executed in R5-P1)

- `syft.exe <artifact-or-image> -o spdx-json=infrastructure/security/reports/r5-api-artifact.spdx.json`
- `trivy.exe image --scanners vuln,license --format json --output infrastructure/security/reports/r5-api-artifact-trivy.json <image>`

## 2. Resource Estimates (Sequential Workstation Execution)

- **Windows Free RAM Required:** `>= 1.5 GiB` (current observed baseline: `1.88 GiB` in `steps/1677`).
- **Docker VM Available RAM Required:** `>= 2.0 GiB` (current observed baseline: `3.09 GiB`).
- **Disk Space (`D:` / `C:`):** `>= 3.0 GiB` free for multi-stage build cache, temporary `pnpm deploy` staging, and Trivy/Syft outputs (current: `C=153.53 GiB`, `D=6.54 GiB`).
- **Estimated API Runtime Artifact Size:** `~80–150 MiB` (Node.js runtime + `apps/api/dist` + `packages/database/dist` + `--prod` `node_modules`).
- **Temporary Storage:** `~300–500 MiB` during build & scan; cleaned up immediately after verification.
- **Isolated Runtime Test Lifecycle:** One sequential disposable PostgreSQL + API runtime container pair on isolated network/port, retired via ownership-verified cleanup after `R5-AT01`–`R5-AT26`.
