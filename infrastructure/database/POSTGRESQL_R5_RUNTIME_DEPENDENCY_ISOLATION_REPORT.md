# PostgreSQL R5 Runtime Dependency Isolation Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R3-F` / `R5-A-R3-M` | **Date (UTC):** `2026-11-28` | **Status:** `PASS (WINDOWS ARTIFACT)`

## 1. Mandatory Isolation Gate (`R5-A-R3-F`)

- **Forbidden Package Hits in Independent Runtime Lockfile:** `0` (`prisma@`, `@prisma/studio-core`, `elkjs@`, `@cloud/database-migrations` completely absent).
- **Development vs. Independent Runtime vs. Migration Closures:**
  - **Development Workspace:** `341` snapshots (`prisma@7.10.1`, `@prisma/studio-core@0.33.0`, `elkjs@0.11.1` present for dev/migrations).
  - **Migration Tooling (`@cloud/database-migrations`):** `138` snapshots (`prisma@7.10.1`, `elkjs@0.11.1` EPL-2.0 review obligation retained under R4).
  - **Independent API Runtime Artifact (`r5-a-r3-runtime-boundary`):** `121` installed pnpm store packages; `ForbiddenArtifactHits=0`; `HasEPL20=False` (`MIT: 91`, `ISC: 7`, `Apache-2.0: 2`, `BSD-3-Clause: 2`, `0BSD: 2`, `UNSPECIFIED: 2`).

## 2. Dependency Security Audits (`R5-A-R3-M`)

- `pnpm audit --json` (dev): `exit 0`
- `pnpm audit --prod --json` (dev): `exit 0`
- `pnpm audit --prod --json` (independent runtime): `exit 0`
- Note: `SEC-AC31` remains `FAIL` and `SEC-AC32` remains `EVIDENCE GAP` until verified on an actual Linux production artifact in `R5-B` / `R5-C`.
