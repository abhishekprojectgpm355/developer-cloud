# PostgreSQL R5 Runtime Artifact Verification Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R3-J` / `R5-A-R3-K` | **Date (UTC):** `2026-11-28` | **Status:** `PASS (WINDOWS ARTIFACT)`

## 1. Frozen Production Installation (`R5-A-R3-J`)

- **Command:** `pnpm install --frozen-lockfile --prod --prefer-offline` (`exit 0`, `4.4s`, `+121` packages, `devDependencies: skipped`)
- **Post-Install Lockfile Hash:** `446A4599ACA7167172EAF1B1A407EEC35AF07C229F886878375F19E648CACBE6` (unchanged)
- **Artifact Size:** `4,466` files | `87,827,247` bytes (`~83.76 MiB`)

## 2. Actual Artifact & Module Resolution Verification (`R5-A-R3-K`)

- **Required Files Present:**
  - `apps/api/dist/main.js`, `packages/database/dist/index.js`, `packages/database/dist/generated/prisma/client.js`
  - `packages/database/node_modules/@prisma/client/runtime/client.js`
  - `packages/database/node_modules/@prisma/client/runtime/query_compiler_fast_bg.postgresql.js`
  - `packages/database/node_modules/@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.js`
  - `@prisma/adapter-pg`, `pg`
- **Forbidden Files Absent (`ForbiddenArtifactHits=0`):** `prisma` CLI, `@prisma/studio-core`, `elkjs`, `@cloud/database-migrations`, `.env*`, `typescript`, `tsx`, dumps, scanner binaries.
- **Controlled Child-Process Resolution (`NODE_PATH` cleared):** `CHILD_RESOLVE_PASS=TRUE | Count=4` (`@prisma/client/runtime/client`, `@prisma/adapter-pg`, `pg`, `@nestjs/core` all resolved strictly inside `r5-a-r3-runtime-boundary`).
- **Secret Scan:** `3` regex matches were only compiled test/config code (`health.test.js`, `config.js`, `config.test.js`); zero real secrets or `.env*` files.
