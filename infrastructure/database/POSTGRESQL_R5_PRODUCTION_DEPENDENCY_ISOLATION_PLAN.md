# PostgreSQL R5 Production Dependency Isolation Plan (`R5-P`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **PROPOSED — AWAITING APPROVAL (`SEC-AC31` / `SEC-AC32`)**

1. **Root Cause (`SEC-AC31`):** `@cloud/api` depends on `@cloud/database`, which has `@prisma/client@7.10.1` -> `prisma@7.10.1` (optional peer) -> `@prisma/studio-core@0.33.0` -> `elkjs@0.11.1` (`EPL-2.0`).
2. **Proposed Production Packaging Strategy (`R5-P1`):**
   - **Recommended (Strategy B):** Separate `@cloud/database` runtime from `@cloud/database-migrations` (`prisma` CLI + `prisma.config.ts` + `migrations`), refresh `pnpm-lock.yaml` once under an approved execution checkpoint so `@prisma/client` in `@cloud/database` no longer binds `prisma` as an optional peer, and package `@cloud/api` via `pnpm --filter @cloud/api deploy --prod` in the Linux build stage. (Manual `node_modules` deletion is explicitly **rejected**.)
   - Run Syft SBOM, Trivy vuln/license scan (`v0.76.2` / `v1.57.2`), and `R5-AT01`–`R5-AT26` on the **built Linux production artifact** before closing `SEC-AC31` and `SEC-AC32`.
