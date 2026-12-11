# PostgreSQL R5 Linux Packaging Proposal

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A` | **Date (UTC):** `2026-11-28` | **Status:** `PROPOSED (NOT PULLED / NOT BUILT)`

## 1. Proposed Base Image & Provenance Requirements

- **Proposed Base Image:** `node:24.22.3-bookworm-slim` (matches `engines.node: ">=24.0.0 <25.0.0"` and `pnpm` bundled Node.js `v24.22.3`).
- **Platform:** `linux/amd64`.
- **Immutable Digest:** Must be resolved and pinned (`@sha256:...`) via Docker Hub API + `docker manifest inspect --verbose` provenance verification in `R5-B` before any `docker pull` (image **not** pulled in `R5-A`).

## 2. Multi-Stage Build & Artifact Boundaries

- **Build Stage (`linux/amd64`):** `pnpm install --frozen-lockfile` in dev workspace, `@cloud/database-migrations` `prisma generate`, `tsc` build of `@cloud/database` and `@cloud/api`, then assemble independent runtime boundary (`build-runtime-boundary.mjs` + reviewed runtime `pnpm-lock.yaml` + allowlisted `apps/api/dist` and `packages/database/dist` excluding `dist/tests/**`) and run `pnpm install --frozen-lockfile --prod` inside `/out/api`.
- **API Runtime Stage:** Non-root user (`node`), `node:24.22.3-bookworm-slim`, copies only `/out/api` (`apps/api/dist`, `packages/database/dist` + `generated/prisma`, `--prod` `node_modules`), runs with `cloud_app` credentials only. No `prisma` CLI, `@prisma/studio-core`, `elkjs`, `.env*`, or migration credentials.
- **Separate Migration Artifact:** `@cloud/database-migrations` (`prisma@7.10.1`, `prisma.config.ts`, `prisma/schema.prisma`, `prisma/migrations/*`) deployed via `pnpm --filter @cloud/database-migrations deploy --prod`, executed on-demand with `cloud_migrator` only.

## 3. Native Dependencies, Resources & Future Validation

- **Native Dependencies:** Verify whether any native `.node` addons (e.g., `@img/sharp-linux-x64` for web vs API — API has no `sharp` dependency) appear in `Syft` SPDX SBOM of `/out/api`.
- **Resource Estimates:** `>= 1.5 GiB` Windows RAM, `>= 2.0 GiB` Docker VM RAM, `>= 3.0 GiB` disk; API runtime artifact `~80–150 MiB`.
- **Future Scanner Commands (`R5-B`):**
  - `syft.exe <api-image> -o spdx-json=infrastructure/security/reports/r5-api-image.spdx.json`
  - `trivy.exe image --scanners vuln,license --format json --output infrastructure/security/reports/r5-api-image-trivy.json <api-image>` (fresh `<24h` DB, zero suppression).
- **Future Isolated Runtime Validation (`R5-C`):** Execute `R5-AT01`–`R5-AT26` against one disposable `postgres:17.12-trixie` + Linux API runtime container pair.
