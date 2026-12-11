# PostgreSQL R5-A-R3 Execution Evidence Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R3` | **Date (UTC):** `2026-11-28` | **Status:** `VALIDATED (WINDOWS POC)`

| Stage | Task / Command | Exit | Key Evidence |
| --- | --- | --- | --- |
| `R5-A-R3-A` / `B` | Baseline, bundle, snapshot, Main preflight | `0` | Dev lock `A6D392F2...`, 4 bundles intact, Main `9949ec32...` (`4/4/4/2`, ports `0`, `WinFreeGiB=1.95`, `C=153.42`, `D=6.54`) |
| `R5-A-R3-C`–`F` | `build-runtime-boundary.mjs` + `pnpm install --lockfile-only --ignore-scripts --prefer-offline` | `0` | `32,763` B (`446A4599...`), `121` pkgs, `ForbiddenPackageHits=0`, `@prisma/client@7.10.1` unbound |
| `R5-A-R3-G`–`I` | `task-1941` (Dev frozen install, clean build, typecheck, DB `10/10`, API `8/8`, HTTP `1/1`, Boundary `3/3`, `DryRun` `PASS`, `PR-05` `PASS`) | `0` | `DevLockSHA256=A6D392F2...`, `CJS_SMOKE=PASS`, `turbo build --force` `5/5` (`41.7s`) |
| `R5-A-R3-J`–`O` | `task-1946` (Runtime frozen prod install, artifact verification, `pnpm audit`, license & preservation checks) | `0` | `+121` pkgs (`4.4s`), `4,466` files (`87,827,247` B), `ForbiddenArtifactHits=0`, `CHILD_RESOLVE_PASS=TRUE`, `HasEPL20=False`, `DevAuditExit=0`, `DevProdAuditExit=0`, `RuntimeProdAuditExit=0` |
