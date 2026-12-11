# PostgreSQL R2 Controlled Recovery Report (`R2-R2-A` – `R2-R2-F`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **`PASS — CANDIDATE ACQUIRED & COMPARATIVE EVALUATION COMPLETE`**

---

## 1. Execution Evidence Reconciliation (`R2-R2-A`)

| # | Task / Step | Command / Scope | Exit | Sanitized Error | Cause | Subsequent Execution | Approved? | Procedural Deviation |
| :--- | :--- | :--- | ---: | :--- | :--- | :--- | :--- | :--- |
| 1 | `steps/1391` | Initial `R2-R1-B` `psql` (`defaclobjtype \|\| ':'`) | `1` | `ERROR: operator is not unique: "char" \|\| unknown` | PG17 `defaclobjtype` `"char"` requires `::text` cast in `psql -Atc` | `steps/1394` (`::text` added) | Yes (within `R2-R1-B`) | None |
| 2 | `steps/1394` | `R2-R1-B` & `R2-R1-C` | `0` | None | Reproduced all 6 historical & `task-1378` fingerprints + DNS/TCP443 `OK` | — | Yes | None |
| 3 | `task-1403` | `docker manifest inspect --verbose ...` | `1` | `Get "https://registry-1.docker.io/v2/...": net/http: TLS handshake timeout` | Transient TLS handshake timeout to `registry-1.docker.io` | `task-1424` (`exit 0`) | Yes (`R2-R2-E`) | Script continued into `R2-R1-F` because `$LASTEXITCODE` was not checked after `docker manifest inspect` (`R2-R2-C` added explicit `$LASTEXITCODE` checks) |
| 4 | `task-1403` | `R2-R1-F` (`awk` `$2` in double quotes) | `1` | `Cannot convert value "MemAvailable:    3336768 kB" to type "System.Int32"` | PowerShell interpolated `$2` before `wsl` | `task-1424` (`wsl cat /proc/meminfo`) | Yes (`R2-R2-D`) | Stopped before `docker pull` |
| 5 | `task-1430` | `R2-A2` post-pull `docker image inspect --format ... {{.Config.User}}` | `1` | `template parsing error: map has no entry for key "User"` | `docker pull` itself succeeded (`exit 0`); Docker v29 `Config` map omits empty `User` | `task-1437` (`docker image inspect \| ConvertFrom-Json`) | Yes (`R2-A2`) | None |

## 2. Frozen Methodology, Resource Preflight & Provenance (`R2-R2-B` – `R2-R2-F`, `task-1424`)

- **Historical Fingerprints (`R2-R2-B`):** `RoleCredFP=3c87edd7520b05fa49383d0cbbfc27c8c481036659369d9669defabc5ee3919e`, `SchemaFP=6e857983788c9ac47b7ea6264b0304165b9c4c11394dfb6a006643f482a437ac`, `AclFP=3731338724a7be740d30396733d317d9f7ca8066d9ec97b69c95890b6bb51530` (**MATCH**).
- **Corrected Resource Preflight (`R2-R2-D`):** `Docker VM available RAM: 3.18 GiB (3334384 KiB)`, `WinFreeGiB=2.56`, `C_FreeGiB=156.24`, `D_FreeGiB=6.55`.
- **Registry Provenance (`R2-R2-E`):** `docker manifest inspect --verbose` exited `0` (`ManifestRef=docker.io/library/postgres:17.12-trixie@sha256:e711be2c7ff64c9eb8883fc87571621be6caa2f943d825a49e5d20ac5b0221d7`); immutable `docker-library/postgres` commit `ac9627dcf544a8454f212a12ddeebfcdc0803d3e` (`2026-11-18T20:24:43Z`, `Update to gosu 1.20 (#1430)`).
