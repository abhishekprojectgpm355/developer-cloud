# PostgreSQL Security Execution Evidence Report

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28`

| Task / Step | Stage | Exit | Summary |
| :--- | :--- | :--- | :--- |
| `task-1121` | S0 / S1 | `0` | Initial baseline, Main fingerprints, Docker inventory, Main Verify `9/9` (`16.44s`). |
| `steps/1125` | S2 / S4 | `1` | Initial `docker image inspect` / `dpkg-query` syntax error; corrected in `task-1126`. |
| `task-1126` | S2 / S4 | `0` | Image metadata (`Debian 12`, `PostgreSQL 17.12`, `155` packages), container `HostConfig` & mounts. |
| `task-1131` | S2 / S3 / S4 | `0` | `pnpm audit` (`0`), `pnpm audit --prod` (`0`), `pnpm licenses list --json` (`12` SPDX groups), secret scan (`254` files, `0` hits). |
| `task-1135` | S2 / S3 | `0` | `pnpm -r why` paths (`effect@3.22.1`, `elkjs@0.11.1`, `@img/sharp-win32-x64@0.35.5`, `caniuse-lite`, `graceful-fs`, `postgres@3.4.7`). |
| `task-1141` | S4 / S5 | `0` | `/proc/1/status` (`Uid: 999`, `Gid: 999`), S5 Main Verify `9/9` (`14.79s`). |
| `task-1189` | R1-A0 / R1-A1 | `0` | Preflight, Main Verify `9/9` (`15.09s`), `cosign`/`gh`/`sigstore` = `NOT INSTALLED`, Trivy/Syft release metadata verified. |
| `task-1198` | R1-A2 / R1-A3 | `0` | `.gitignore` verified; Trivy `v0.76.2` & Syft `v1.57.2` downloaded, SHA-256 & zip entries verified, stopped at `R1-A4`. |
| `task-1205` | R1-S5 | `0` | Final Main fingerprints & Main Verify `9/9` (`16.56s`). |
| `task-1254` | R1-V0 | `0` | Preflight (`WinFree=2.04GiB`, `C=156.22GiB`, `D=8.46GiB`), Main Verify `9/9` (`14.49s`), `anchore/syft` `release.yaml` `workflow_dispatch` verified. |
| `task-1260` | R1-V1 / R1-V2 | `0` | `cosign.exe` `v3.1.6` (`192,786,944` bytes, SHA-256 `0a5abb35...`, Authenticode `NotSigned`) acquired & `version` validated. |
| `steps/1265` | R1-V3 | `1` | PowerShell `2>&1` + `$ErrorActionPreference='Stop'` terminated on `cosign.exe` writing `Verified OK` to stderr; fixed via `$ErrorActionPreference='Continue'` wrapper in `task-1269`. |
| `task-1269` | R1-V3 / R1-V4 / R1-V5 | `0` | Trivy `v0.76.2` & Syft `v1.57.2` Cosign `verify-blob` `Verified OK`, manifest/zip-to-exe SHA-256 verified. |
| `steps/1275` | R1-S0 | `1` | PowerShell automatic `$args` shadowing in `Invoke-Native` helper; fixed by renaming parameter to `$CmdArgs` in `task-1277`. |
| `task-1277` | R1-S0 – R1-S4 | `1` | `R1-S0` (`trivy-db:2`, `3.19h` old), `R1-S1` (`621` CVEs), `R1-S2` (`169` image SPDX pkgs), `R1-S3` (`342` workspace / `1` db SPDX pkgs) **PASS**; `R1-S4` (`trivy config`) stopped at `exit 1` (`unknown flag: --offline-scan`). |
| `task-1286` | Final Preservation | `0` | Main fingerprints 100% matched; Final Main Verify `9/9` (`16.52s`). |
| `steps/1318` | R1-C1 | `0` | Before-preservation fingerprints; corrected `trivy config` (`exit 0`, `263` bytes). |
| `task-1335` | R1-C2 / R2-P / R2-P3 | `0` | `pnpm` dependency closures (`255`/`158`/`55` prod), `node_modules` license files, Trivy `621`/`263`/`62` High normalization, Docker Hub `17.12-trixie` metadata. |
| `steps/1340` | R1-C3 & After Preservation | `0` | `155/155` `/usr/share/doc/*/copyright` present, `gosu 1.20 (go1.24.6)`, after-preservation fingerprints 100% matched. |
| `task-1378` | R2-A0 / R2-A1 | `1` | `R2-A0` preflight & `Main Verify 9/9` (`14.41s`) **PASS**; `R2-A1` stopped at `exit 1` (`The remote name could not be resolved: 'hub.docker.com'`). |
| `steps/1394` | R2-R1-B / R2-R1-C | `0` | Fingerprint reconciliation **PASS (6/6 exact match)**; DNS & TCP 443 diagnostics **PASS** for all 4 Docker/GitHub hosts. |
| `task-1403` | R2-R1-E / R2-R1-F | `1` | Docker Hub & Dockerfile provenance **PASS**; `docker manifest inspect --verbose` timed out (`TLS handshake timeout`) and `R2-R1-F` hit PowerShell `$2` interpolation error before `docker pull`. |
| `task-1424` | R2-R2-B/D/E/F | `0` | Historical fingerprints matched (`3c87edd7...`/`6e857983...`/`37313387...`); Docker VM RAM `3.18 GiB`; `docker manifest inspect --verbose` & immutable commit `ac9627dc...` **PASS**. |
| `task-1430` | R2-A2 | `1` | `docker pull` `postgres:17.12-trixie@sha256:97fb5337...` **PASS** (`exit 0`); post-pull `docker image inspect --format {{.Config.User}}` template error (`exit 1`). |
| `task-1437` | R2-B0 / B1 / B2 / B4 | `0` | Trixie post-pull inspect (`665,176,852` B), Bookworm comparative Trivy (`3,291,877` B), Trixie Trivy (`2,405,595` B), Trixie Syft SBOM (`1,521,598` B) **PASS**. |
| `task-1443` | R2-B3 / R2-B4 / Preservation | `0` | Bookworm (`621`) vs Trixie (`445`), SBOM (`169` vs `161`), Final historical fingerprints 100% matched, Final Main Verify `9/9 PASS` (`15.32s`). |
| `task-1480`–`task-1584` | R2-C / R2-C-R1 / R2-C-R2 | `0` | Isolated Trixie runtime validation (`16/20 PASS, 4 EVIDENCE GAP` reconciled in `R2-F`), cleanup verified (`4/4/4/2`), Final `Main Verify 9/9` (`14.20s`). See `POSTGRESQL_TRIXIE_RUNTIME_EXECUTION_EVIDENCE_REPORT.md` & `POSTGRESQL_TRIXIE_FINAL_EVIDENCE_CLOSURE_REPORT.md`. |
| `task-1615` | R2-F | `0` | Reconciled Syft `150` vs `145` (`2` duplicates + `3` cataloger delta), verified `trixie-synthetic-backup.dump` (`17,902` B), verified read-only Main preservation (`3c87edd7...`, `6e857983...`, `37313387...`). |
| `steps/1677` | R3-R1-B/C/D/E | `0` | Hardened lifecycle ownership (`71575b44...`), resource preflight, Main `3/3` FP, backup integrity (`17,594` B, `TOC_Lines=28`). |
| `steps/1681` | R3-R1-D/F/G/H/J | `0` | `aclexplode` diagnosis, `developer_cloud_r3_restore_verified` ownership-preserving `pg_restore` (`ExitCode=0`), `OrigSnap == VerifiedSnap` (`DATA:1050`, `CONS`, `IDXS`, `ACLS` 100% match), DDL denied (`42501`), `HBA_DirectLoginBlocked=PASS (exit=2)`, `PID_OBS=7` (`47.39MiB`). |
| `step_index: 1687` | R3-R1-K (Failed) | `1` | `sh: 1: sort\r: not found` -> `dpkg-query export failed`; inline retry without stop was a procedural deviation (`POSTGRESQL_R3_FINAL_EVIDENCE_RECONCILIATION_REPORT.md`). |
| `steps/1686` (`step_index: 1689`) | R3-R1-K | `0` | `trixie-runtime-packages.txt` (`145` dpkg), Syft `150` (`145 + 2 + 3`) reconciled, `/usr/share/doc/*/copyright` & `gosu` SHA-256 (`b1892636...`) verified. |
| `task-1693` | R3-R1-M/N | `0` | Ownership-verified cleanup (`trixie-hardened-ownership-retired.json`), ports `55432`/`55433`/`4409` released, inventory `4/4/4/2`, `Main Verify 9/9 PASS` (`14.60s`). See `POSTGRESQL_R3_EXECUTION_EVIDENCE_REPORT.md`. |
| `R5-P1` | Packaging Feasibility | `0` | Read-only dependency graph, Prisma WASM/runtime import analysis, pnpm `10.11.0` deploy evaluation, Strategy B plan, Main preservation (`9949ec32...` `4/4/4/2`), R3 & bundle reconciliation. |
| `step_index: 1761` | R5-P1 (Failed) | `1` | `Select-String` wrong filename `...AUDIT_MATRIX.md` (reconciled in `R5-A0`). |
| `R5-A` | Workspace Separation | `HOLD` | `@cloud/database-migrations` created, Prisma files moved (SQL hashes preserved), `pnpm-lock.yaml` regenerated (`99,799` B, `B94B9E06...`); stopped at `R5-A8` (`@prisma/client@7.10.1` still binds `prisma@7.10.1` optional peer in `packages/database`). |
| `R5-A-R1` | Peer Isolation Recovery | `HOLD` | Removed `@cloud/database-migrations` from `packages/database/package.json`, moved generation to root `package.json` & `turbo.json`, regenerated `pnpm-lock.yaml` (`99,687` B, `A6D392F2...`); stopped at `R5-A-R1-F` (`@prisma/client@7.10.1` still binds `prisma@7.10.1` via pnpm defaults). |
| `R5-A-R2` | Isolated Peer Investigation | `HOLD` | Ran isolated `E0`–`E3` (`task-1903`, `exit 0`) & fresh `E4` (`exit 0`, `99,688` B `5516778D...`); proved `auto-install-peers=false` & `resolve-peers-from-workspace-root=false` do not unbind `prisma@7.10.1` in shared workspace; recommended separate runtime dependency-resolution boundary. |
