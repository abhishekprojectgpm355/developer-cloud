# PostgreSQL R5 Runtime Reproducibility Plan

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R3-L` | **Date (UTC):** `2026-11-28` | **Status:** `DESIGNED (POC VALIDATED)`

## 1. Maintenance & Anti-Drift Controls

- **Source of Truth:** Canonical `package.json`, `apps/api/package.json`, and `packages/database/package.json` remain the sole source of truth.
- **Deterministic Generation:** `build-runtime-boundary.mjs` derives runtime manifests deterministically; `test-runtime-boundary.mjs` (`3/3 PASS`) enforces version synchronization and migration-tooling exclusion.
- **Explicit Lockfile Updates:** Runtime `pnpm-lock.yaml` updates require explicit approval whenever canonical runtime dependencies change.
- **Proposed Durable Repository Location (Awaiting Review):** `infrastructure/packaging/api-runtime/` (containing generated runtime manifests + reviewed runtime `pnpm-lock.yaml`, built from allowlisted `dist/` outputs via `pnpm install --frozen-lockfile --prod`).
- **Separate Review:** Independent runtime SBOM/Trivy scan and separate migration artifact review (`@cloud/database-migrations`) execute in `R5-B` / `R4`.
