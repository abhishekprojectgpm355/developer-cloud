# PostgreSQL R5-A-R1 Execution Evidence Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R1` | **Date (UTC):** `2026-11-28` | **Status:** `HOLD AT R5-A-R1-F`

| Stage | Outcome | Key Evidence |
| --- | --- | --- |
| `R5-A-R1-A` | `PASS` | Original rollback snapshot verified (`D67DCE3D...`), both prior bundles verified (`261,271` B `0530805B...` & `146,082` B `3E770D78...`), recovery snapshot created (`6` files, `2D93B152...`) |
| `R5-A-R1-B` | `PASS` | Main `9949ec32...` unchanged (`4/4/4/2`, ports `0`, `WinFreeGiB=1.98`, `C=153.42 GiB`, `D=6.54 GiB`) |
| `R5-A-R1-C` / `D` | `PASS` | Removed `@cloud/database-migrations` from `packages/database/package.json`; updated root `package.json` & `turbo.json` |
| `R5-A-R1-E` | `PASS` | 1 lockfile regeneration (`99,687` B, `SHA256=A6D392F2...`, `exit 0`, `3.8s`) |
| `R5-A-R1-F` | **`FAIL / HOLD`** | `packages/database` `@prisma/client@7.10.1` still binds `prisma@7.10.1`; `.npmrc` defaults (`undefined`, i.e., `autoInstallPeers=true`, `resolvePeersFromWorkspaceRoot=true`); stopped immediately |
| `R5-A-R1-G`–`K` | **`BLOCKED`** | Frozen install, clean build, offline tests, Windows staging, and `pnpm audit` not executed per `R5-A-R1-F` stop gate |
