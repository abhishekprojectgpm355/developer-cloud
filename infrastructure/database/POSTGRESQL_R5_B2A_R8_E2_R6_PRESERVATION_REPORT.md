# PostgreSQL R5-B2A-R8-E2-R6 Preservation & Evidence Reconciliation Report

**Checkpoint:** Sprint `0.2.4.9 — R5-B2A-R8-E2-R6`  
**Status:** `PASS — ALL PROTECTED BASELINES PRESERVED`

## 1. Windows Runtime Artifact Content Verification (F16)

Verified directly on `d:\developer-cloud\infrastructure\security\reports\r5-a-r5-runtime-boundary`:
- `WIN_RT_MANIFEST`: `FileCount=4463`, `TotalBytes=87803821`, `LinkCount=319`, `ManifestSHA256=fc4e9b53e0ceb25f91d3de986e4be560ae28e3f7b85b534e5df41d13e057571b`
- `OWNERSHIP_MANIFEST.txt`: `612` B, `SHA256=909CAAC56FDE107A74576BF53FFECE99B176867B0CAEA3F04287FB008CE229C0`
- `pnpm-lock.yaml` (runtime): `32,763` B, `SHA256=446A4599ACA7167172EAF1B1A407EEC35AF07C229F886878375F19E648CACBE6`
- `pnpm-lock.yaml` (dev): `99,687` B, `SHA256=A6D392F25FD150549ECEA0CF9D84356720F351001A41E1C5192DC4749446EE42`

## 2. R8-E2-R5 Exit-Code-1 Event Reconciliation

- **Event (`2026-11-30T01:13:15Z`):** `run_command` to verify `configSource.entryPoint`, `buildConfig`, and preservation exited `1` (`FileNotFoundException` on `r5-b2a-node-slsa-provenance.quarined.json`).
- **Reason:** Typo in `CommandLine` (`quarined` instead of `quarantined`).
- **Subsequent Action:** Re-ran the read-only check with the exact filename `r5-b2a-node-slsa-provenance.quarantined.json` (`01:13:38Z`, exit `0`). Approved within R8-E2-R5 read-only investigation.
- **Retained Procedural Deviations:** The four earlier R8-E2-R4 bundle-generation filename typos (`01:08:18Z`, `01:08:35Z`, `01:09:00Z`, `01:09:14Z`) remain recorded without modifying historical bundles.
- **Network Accounting:** Zero network operations occurred in R8-E2-R5 or R8-E2-R6. Historical R8-E2-R4 `task-2823` performed 1 bounded SLSA retrieval sequence within source-derived limits (2 `imagetools` CLI calls, max 1 token, max 1 SLSA blob, max 1 CDN redirect, 0 SPDX).

## 3. Post-Execution Preservation Verification

- **Frozen Scripts & Bundles:** All prior frozen scripts (`R8-C`..`R8-E2-R3`), `R8-E2-R5` bundle (`13,571` B, `43AC7990...`), `r5-b2a-node-slsa-provenance.quarantined.json` (`26,356` B, `D61FEEF3...`), and `r5-b2a-node-slsa-diagnostic.json` (`1,956` B, `6A490766...`) matched pre- and post-execution hashes.
- **Protected Configs:** `.env` (`0859AF32...`), `pg_hba.conf` (`98C8B188...`), `postgresql.conf` (`AD9E1A07...`) unchanged.
- **Main Container & DB:** `9949ec321b2e5d6d88bea6f46e1ed8a78b68169695d7816b3af22144c0a2ab56` (`healthy`, `RestartCount=0`, `StartedAt=2026-11-30T00:40:14.7489849Z`), `RoleCredFP=3c87edd7...`, `SchemaFP=6e857983...`, `AclFP=37313387...`.
- **Docker Inventory & Ports:** `Containers=4 Volumes=4 Networks=4 Images=2`, ports `55432`/`55433`/`4409` = `0` listeners.
