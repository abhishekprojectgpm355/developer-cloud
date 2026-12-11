# PostgreSQL R5-A-R2 Execution Evidence Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R2` | **Date (UTC):** `2026-11-28` | **Status:** `HOLD — FALLBACK DESIGN RECOMMENDED`

| Stage | Outcome | Key Evidence |
| --- | --- | --- |
| `R5-A-R2-A` / `B` | `PASS` | `99,687` B lockfile (`A6D392F2...`), 2 snapshots (`D67DCE3D...`, `2D93B152...`), 3 bundles (`261,271` B, `146,082` B, `143,687` B), Main `9949ec32...` (`4/4/4/2`, ports `0`, `WinFreeGiB=1.9`, `C=153.42`, `D=6.54`) |
| `R5-A-R2-C` | `PASS` | `pnpm-lock.yaml` `settings.autoInstallPeers: true`; `@prisma/client@7.10.1` `optional: true` peer `prisma: *` |
| `R5-A-R2-D` / `E` (`E0`–`E3`, `task-1903`) | `PASS` *(negative isolation)* | `E0` (`0.66s`, `A6D392F2...`), `E1` (`0.58s`, `A6D392F2...`), `E2` (`3.89s`, `5516778D...`), `E3` (`4.58s`, `5516778D...`) — all `exit 0`, all retained `prisma@7.10.1` peer |
| `R5-A-R2-E` (`E4` fresh) | `PASS` *(negative isolation)* | `exit 0`, `4.20s`, `99,688` B (`5516778D...`), `dbProd=158`, `apiProd=254`, `migProd=138`, `webProd=55`, `elkjs` still present in `db`/`api` |
| `R5-A-R2-F`–`I` | `PASS` | `0` collateral version/integrity/registry drift; actual workspace & Main `100%` unchanged |
