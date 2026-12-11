# PostgreSQL R5 Implementation Plan

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-P1` | **Date (UTC):** `2026-11-28` | **Status:** `PROPOSED — IMPLEMENTATION APPROVAL PENDING`

## 1. Proposed File & Manifest Changes (Not Yet Executed)

1. Create `packages/database-migrations/package.json` owning `prisma@7.10.1` CLI, `prisma.config.ts`, and `prisma/migrations`.
2. Update [packages/database/package.json](file:///d:/developer-cloud/packages/database/package.json) to remove `prisma` from `devDependencies` (retaining `@prisma/client`, `@prisma/adapter-pg`, `pg`, and `src/generated/prisma` runtime output).
3. Refresh `pnpm-lock.yaml` once under an approved execution checkpoint so `@cloud/database`'s `@prisma/client@7.10.1` snapshot no longer binds `prisma@7.10.1` as an optional peer.
4. Configure Linux multi-stage build using `pnpm --filter @cloud/api deploy --prod` (`injectWorkspacePackages=true` or `--legacy` evaluated cleanly) after source-only clean build (`tsc`).

## 2. Security Matrix Ownership (`R5-P1-K`)

- **`SEC-AC31`:** Remains **`FAIL`** until actual Linux production artifact inspection proves `elkjs@0.11.1` / `@prisma/studio-core` / `prisma` exclusion.
- **`SEC-AC32`:** Remains **`EVIDENCE GAP`** until actual production artifact is built and inspected.
- **`SEC-AC23` & `SEC-AC24`:** Remain **`EVIDENCE GAP`** pending sufficient R4 license evidence (including `@img/sharp-linux-x64` if present in Linux build).
- **`SEC-AC43`:** Assigned separately to future Compose/IaC configuration audit checkpoint (not closed by R5).
- **`TRIXIE-RT17` & `R3-AC21`:** Retained as **`EVIDENCE GAP`** (no new container created during R5-P1).
