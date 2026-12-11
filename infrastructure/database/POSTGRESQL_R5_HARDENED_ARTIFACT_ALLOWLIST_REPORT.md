# PostgreSQL R5 Hardened Artifact Allowlist Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R5` | **Date (UTC):** `2026-11-28` | **Status:** `STAGED (27 ALLOWED / 3 EXCLUDED)`

## 1. Deterministic Application `dist/` Allowlist ([build-runtime-boundary.mjs](file:///d:/developer-cloud/infrastructure/database/scripts/build-runtime-boundary.mjs))

- **Allowed `apps/api/dist/` (`5` files):** `app.module.js`, `health.controller.js`, `main.js`, `database/database.module.js`, `database/database.service.js`.
- **Allowed `packages/database/dist/` (`22` files):** `index.js`, `client.js`, `config.js`, `index.d.ts`, `client.d.ts`, `config.d.ts`, plus `generated/prisma/**/*.{js,d.ts}` (`16` files).
- **Excluded (`3` files, `AppDistTestHits=0`):** `apps/api/dist/tests/health.test.js`, `packages/database/dist/tests/config.test.js`, `packages/database/dist/tests/config.test.d.ts`.
- **Fail-Closed Gate:** Any unexpected application-owned file in `apps/api/dist` or `packages/database/dist` throws `Unexpected application file`.
