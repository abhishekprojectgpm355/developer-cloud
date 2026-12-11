# PostgreSQL R3 Resource & PID Report (`R3-K` & `R3-R1-J`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **PASS (`pids_limit=100` SUFFICIENT FOR LOCAL TESTS)**

| Stage | `cgroup_pids` | `docker_stats` (`MemUsage \| PIDs`) |
| :--- | ---: | :--- |
| Startup (`R3-G`) | `9` | — |
| Baseline (`R3-I`) | `7` | `35.89 MiB / 1 GiB \| 6` |
| After Prisma (`R3-I`) | `7` | `35.98 MiB / 1 GiB \| 6` |
| During API Burst (`R3-I`) | **`10` (Peak)** | `37.75 MiB / 1 GiB \| 7` |
| After Controlled Restart (`R3-J`) | `7` | `18.36 MiB / 1 GiB \| 6` |
| After Verified Restore (`R3-R1-J`) | `7` | **`47.39 MiB / 1 GiB \| 6`** |

- **OOM / Restarts:** `OOMKilled=false`, `RestartCount=0`, `Health=healthy`. Peak `10` PIDs vs `pids_limit=100` (`10%` utilization; `90` PIDs headroom for `max_connections=50` + background workers). Local observations only, not production capacity benchmarks.
