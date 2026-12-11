# Developer Cloud — PostgreSQL Atomic Bootstrap Acceptance Report

Date: 2026-11-27  
Sprint: `0.2.4.6C.5.6E.4` — Atomic Wrapper Runtime Verification & Bootstrap Integration  
Scope: Local Windows PowerShell 5.1 + Docker Desktop (WSL2) + PostgreSQL 17.12 Infrastructure

---

## 1. Executive Verdict

**PASS** — Atomic database initialization (`initialize-database.ps1` -> `initialize-database.sql`) is integrated into `bootstrap.ps1`, Compose targeting and process environment override protections are hardened, and all existing-database and isolated fresh end-to-end (`E2EFresh`) regression tests passed without modifying or compromising the main database.

> **Production Readiness Disclaimer**: This acceptance covers local development and isolated fresh-deployment reproducibility only. It does **not** establish production readiness (no TLS/mTLS, no external secret manager, no automated backup/restore drill, and main cluster data checksums remain disabled).

---

## 2. Execution Policy Blocker Root Cause and Resolution

- **Root Cause (Verified)**:
  - `Get-ExecutionPolicy -List` showed `CurrentUser = RemoteSigned` (all other scopes `Undefined`; effective policy `RemoteSigned`).
  - `infrastructure/database/scripts/initialize-database.ps1` carried an NTFS `Zone.Identifier` Alternate Data Stream (`90` bytes, `ZoneId=3`, Mark of the Web).
  - Under `RemoteSigned`, PowerShell blocks unsigned scripts carrying `ZoneId=3`.
- **Resolution (Verified)**:
  - Verified `initialize-database.ps1` size (`4698` bytes), SHA256 (`D215EA4C74B84C48184E23BD7A32DDA699A16C304FEFF135EC5816404017824A`), `initialize-database.sql` SHA256 (`E3EC3367875A066E6FF1942784E41139B3DEBF36429D696B418A06F234CCAEE9`), and PowerShell parser (`0` errors).
  - Executed `Unblock-File -LiteralPath infrastructure/database/scripts/initialize-database.ps1` on that single file only.
  - Confirmed `Zone.Identifier` stream was removed (`:$DATA` only) and SHA256 remained unchanged.
  - No global execution policy was weakened.

---

## 3. Exact Source Files Added and Modified

| File | Action | Purpose |
| --- | --- | --- |
| `infrastructure/database/scripts/target-config.ps1` | Added | Single source of truth for `Main` / `E2EFresh` target profiles, process env override rejection, `.env` parsing, and runtime container identity validation. |
| `infrastructure/database/scripts/bootstrap.ps1` | Modified | Replaced legacy `provision-roles.ps1` + `harden-cluster.sql` with `initialize-database.ps1`, added `-Target`, explicit `-p`/`--env-file`/`-f`, and internal JSON Compose config validation. |
| `infrastructure/database/scripts/initialize-database.ps1` | Modified | Added `-Target` support via `target-config.ps1` and process override rejection while preserving stdin secret passing, TCP bootstrap auth, and error-output suppression. |
| `infrastructure/database/scripts/validate-env.ps1` | Modified | Added `-Target` support, process override rejection (`COMPOSE_*`, `POSTGRES_*`, `VALKEY_*`), and Git ignore/tracking checks per target env file. |
| `infrastructure/database/scripts/test-permissions.ps1` | Modified | Parameterized container target via `-Target` and `target-config.ps1`. |
| `infrastructure/database/scripts/test-session.ps1` | Modified | Parameterized container and env file via `-Target` and `target-config.ps1`. |
| `infrastructure/database/scripts/test-cluster-isolation.ps1` | Modified | Parameterized container and env file via `-Target` and `target-config.ps1`. |
| `infrastructure/database/scripts/initialize-database.sql` | Unchanged | Preserved exact baseline SQL dispatcher (`SHA256` unchanged). |

Legacy scripts (`provision-roles.ps1`, `provision-roles.sql`, `harden-cluster.sql`, `provision-guard.sql`) were retained on disk for historical reference and removed from `bootstrap.ps1`'s normal initialization path.

---

## 4. Earlier Regression Failure Root Causes and Fixes

1. **Task E First Run — Process Override Harness Error**:
   - *Cause*: In the outer test command (`$ErrorActionPreference = 'Stop'`), `bootstrap.ps1` intentionally threw an error on `COMPOSE_PROJECT_NAME=wrong-project`, and PowerShell converted native stderr into a terminating `RemoteException` before `$LASTEXITCODE` was checked.
   - *Fix*: Wrapped the negative test invocation in `try { $ErrorActionPreference = 'Continue' ... } finally { $ErrorActionPreference = 'Stop'; Remove-Item Env:COMPOSE_PROJECT_NAME }`.
2. **Task E First Run — `Set-StrictMode` on `volumes.postgres_data.external`**:
   - *Cause*: `docker compose config --format json` omits `external` when `false`; under `Set-StrictMode -Version Latest`, accessing `$config.volumes.postgres_data.external` threw `PropertyNotFoundStrict`.
   - *Fix*: Guarded with `$config.volumes.postgres_data.PSObject.Properties['external']` in `bootstrap.ps1`.
3. **E2E-02 First Run — `Set-StrictMode` on `services.postgres.ports`**:
   - *Cause*: `compose.fresh-test.yaml` uses `ports: !reset []`, causing `docker compose config --format json` to omit `ports` from `$pg`; under `Set-StrictMode -Version Latest`, accessing `$pg.ports` threw `PropertyNotFoundStrict`.
   - *Fix*: Guarded both `RequireIsolatedNetwork` and `Main` port checks with `$pg.PSObject.Properties['ports']` in `bootstrap.ps1`.

---

## 5. Implementation Architecture

```text
bootstrap.ps1 (-Mode Verify|Start|Initialize -Target Main|E2EFresh)
  ├── target-config.ps1 (profile resolution, process override rejection, runtime container identity)
  ├── validate-env.ps1 (strict .env validation, 3 independent 64-hex secrets, digest-pinned image, git check-ignore)
  ├── docker compose --env-file ... -p ... -f ... config --format json (internal validation, no secret output)
  ├── [Start|Initialize] docker compose up -d --no-deps --wait --wait-timeout 180 postgres
  ├── [Initialize] initialize-database.ps1 -> initialize-database.sql (stdin psql, advisory lock 24040651, FRESH/EXISTING/PARTIAL)
  └── Security Verification Pipeline (Verify, Start, Initialize):
        ├── verify-authentication.sql (SCRAM-SHA-256, 9 HBA rules, verifier format)
        ├── verify-roles.sql (role attributes, cloud schema ownership, privileges)
        ├── test-permissions.ps1 -> test-permissions.sql (transactional CRUD + 11 unauthorized ops blocked + ROLLBACK)
        ├── test-session.ps1 (actual TCP login as cloud_app & cloud_migrator + 3 escalation blocks)
        └── test-cluster-isolation.ps1 (8/8 database isolation checks)
```

---

## 6. E2E Test Results (`Target = E2EFresh`)

| Test ID | Description | Result | Observed Details |
| --- | --- | --- | --- |
| `E2E-01` | Fresh infrastructure validation | **PASS** | `developer-cloud-e2e-fresh-postgres-1` healthy, `NetworkMode=none`, `0` published ports, PostgreSQL `17.12`, `scram-sha-256`, `data_checksums=on`, `0` restricted roles, `0` `cloud` schema, read-only config mounts. |
| `E2E-02` | Partial initialization rejection | **PASS** | Temporary `cloud_app` role created; `bootstrap.ps1 -Mode Initialize -Target E2EFresh` exited nonzero with `Partial initialization rejected`, no completion marker, catalog fingerprint unchanged; temporary role dropped. |
| `E2E-03` | Fresh integrated initialization | **PASS** | `INIT_STATE: FRESH`, `PASS: Atomic initialization transaction completed`, exit code `0`, `11/11` bootstrap stages PASS (`17.77s`), `11/11` unauthorized ops blocked, `3/3` escalation attempts blocked, `8/8` cluster isolation tests, `2/2` restricted-role authentications. |
| `E2E-04` | Repeated initialization | **PASS** | `INIT_STATE: EXISTING`, exit code `0`, `11/11` stages PASS, restricted-role credential fingerprint unchanged. |
| `E2E-05` | Verify mode regression | **PASS** | Exit code `0`, `9/9` stages PASS, restricted-role credential fingerprint unchanged. |
| `E2E-06` | Start mode regression | **PASS** | Exit code `0`, `10/10` stages PASS, restricted-role credential fingerprint unchanged. |
| `E2E-07` | Invalid configuration rejection | **PASS** | `5/5` negative cases rejected before mutation: invalid `-Target`, `COMPOSE_PROJECT_NAME` override, `POSTGRES_PASSWORD` override, invalid credential format, mismatched bootstrap credential. |
| `E2E-08` | Main environment preservation | **PASS** | Main container ID, `.env` hash, and credential fingerprint unchanged; `bootstrap.ps1 -Mode Verify -Target Main` exited `0` (`9/9` stages PASS). |

Post-final-edit `Main` `Initialize` regression (`bootstrap.ps1 -Mode Initialize -Target Main`): **PASS** (`11/11` stages, `17.25s`, `INIT_STATE: EXISTING`).

---

## 7. Main Database Preservation Evidence

- **Container ID**: `9949ec321b2e5d6d88bea6f46e1ed8a78b68169695d7816b3af22144c0a2ab56` (unchanged before and after all tests).
- **Volume**: `developer-cloud_postgres_data` (unchanged).
- **`.env` SHA256**: `0859AF32DEE14929D8056CDC6DD650F78AACF926E840959CEC0131E168ED8881` (unchanged).
- **`.env.fresh-compose` SHA256**: `A1FDBFFC5843E67E3BD494CFAFF20AF6A4C5CC8736C436F91CE6591676B30125` (unchanged).
- **Container state**: `developer-cloud-postgres-1` remained running and healthy (`127.0.0.1:5432->5432/tcp`), never restarted or recreated.

---

## 8. Credential Preservation Comparison Results

- Fingerprints of `pg_authid.rolpassword` for `cloud_app` and `cloud_migrator` were computed in memory only and never written to disk or stdout.
- **Main database**: Before vs. after standalone `initialize-database.ps1`, Task E `Initialize`, `E2E-08` — **UNCHANGED**.
- **E2EFresh database**: Before vs. after `E2E-04`, `E2E-05`, `E2E-06` — **UNCHANGED**.

---

## 9. Container and Volume Inventory Before and After

- **Before Task F**:
  - Containers (`4`): `developer-cloud-postgres-1` (`Up`, healthy), `developer-cloud-postgres-fresh-test` (`Exited`), `developer-cloud-fresh-postgres-1` (`Exited`), `developer-cloud-postgres-fault-test` (`Exited`).
  - Volumes (`4`): `developer-cloud_postgres_data`, `developer-cloud_pg_fresh_test`, `developer-cloud-fresh_postgres_data`, `developer-cloud_pg_fault_test`.
- **During Task F**:
  - Added temporarily: `developer-cloud-e2e-fresh-postgres-1` and `developer-cloud-e2e-fresh_postgres_data`.
- **After Cleanup**:
  - Exact same `4` pre-existing containers and `4` pre-existing volumes; temporary E2E container, volume, and `.env.e2e-fresh` removed.

---

## 10. Resource Utilization

- **Preflight**: Windows FreePhysicalMemory `1.15 GiB`; Disk `C:` `153.01 GiB` free, `D:` `9.12 GiB` free; Docker VM `MemAvailable` `3,352,180 kB` (~`3.20 GiB`), `SwapFree` `1,048,576 kB` / `1,048,576 kB`; Docker data filesystem `/dev/sde` `954G` available (`1%` used).
- **E2EFresh limits applied**: `mem_limit: 1g`, `cpus: 1.0`, `shm_size: 128mb`, `network_mode: none`, `restart: "no"`.

---

## 11. Cleanup Verification

- Verified `developer-cloud-e2e-fresh-postgres-1` labels (`com.docker.compose.project=developer-cloud-e2e-fresh`, `com.docker.compose.service=postgres`) and mount (`developer-cloud-e2e-fresh_postgres_data`) before removal.
- Executed narrowly scoped `docker stop`, `docker rm`, `docker volume rm`, and `Remove-Item -LiteralPath '.env.e2e-fresh'`.
- Confirmed `.env.e2e-fresh` exists: `False`, and `docker ps -a` / `docker volume ls` show only the 4 original containers and 4 original volumes.

---

## 12. Source Integrity Verification

All `.ps1` scripts in `infrastructure/database/scripts/` parsed with `0` errors. Secret files `.env` and `.env.fresh-compose` are confirmed `git check-ignore`d and untracked. No secrets were written to source files or this report.

| File | Size (bytes) | SHA256 |
| --- | --- | --- |
| `infrastructure/database/scripts/target-config.ps1` | 4656 | `7072FB3DC3EF4DA4C31D9E89E2C6E4DB3F0C97400F097E6492942AD0D0EEB0DE` |
| `infrastructure/database/scripts/bootstrap.ps1` | 8265 | `3C22BFD600F3B7141E9905EFDB86B26A369B7E5D92840F46024007F16CB12600` |
| `infrastructure/database/scripts/initialize-database.ps1` | 3521 | `58C71BE1A4B7E46C05E7FCC901D5D3F0DA1263C602CBDC21DC0DD32C3BC99E47` |
| `infrastructure/database/scripts/initialize-database.sql` | 4913 | `E3EC3367875A066E6FF1942784E41139B3DEBF36429D696B418A06F234CCAEE9` |
| `infrastructure/database/scripts/validate-env.ps1` | 3235 | `69CECE347BD491336411F6DACBACF79A3956BF1939248AE8A92BBECABF92E143` |
| `infrastructure/database/scripts/test-permissions.ps1` | 838 | `425240D25456853CCA232F78D59703CC5E9EA72999796C27F75F12A5BE87474B` |
| `infrastructure/database/scripts/test-session.ps1` | 2393 | `217DD6F42C5A045E3EC6D3B04DA4C69E8832817D49E0482A31E2181F4414D77F` |
| `infrastructure/database/scripts/test-cluster-isolation.ps1` | 2898 | `9C51A22DD07F35EFEF07E4751A818FA3303C20B724C14C372EC63B5088CF7D2C` |

---

## 13. Security Findings and Remaining Technical Debt

- **Verified**: SCRAM-SHA-256 auth, least-privilege `cloud_app`/`cloud_migrator` roles, `8/8` database isolation, `11/11` unauthorized ops blocked, `3/3` privilege escalation blocked, process env override rejection, Compose JSON target validation, and stdin secret transmission.
- **Technical Debt**:
  - Main cluster (`developer-cloud_postgres_data`) still has `data_checksums` disabled (fresh test clusters have checksums enabled).
  - `infrastructure/database/scripts/` and other project files are currently untracked in Git (no commit created without approval).
  - `E2E-07` tested process override rejection, invalid target, invalid credential format, and mismatched bootstrap credential; it did not test concurrent lock contention through the `bootstrap.ps1` wrapper (concurrency and lock timeout were previously verified at the SQL dispatcher level).
  - **Untested in this sprint**: `Valkey` service startup/auth, Prisma ORM migrations, TLS connections, and backup/restore recovery.

---

## 14. Commercial Software License Considerations

No new software dependencies were introduced. Existing stack components used in this milestone:
- PostgreSQL 17.12: PostgreSQL License (permissive, commercially usable).
- Docker Desktop / WSL2 / Windows PowerShell 5.1: local development runtime tooling; no AGPL/SSPL/BUSL dependencies added.

---

## 15. Updated Milestone Tracker

- **Overall PostgreSQL Infrastructure**: `16/21` milestones (`76.2%`) — advanced from `15/21` upon full fresh installation and integrated atomic bootstrap acceptance.
- **Fresh Installation & Reproducibility**: `18/18` checklist items (`100%`) — advanced from `17/18`.

---

## 16. Recommended Next Implementation Milestone

Review and approve this acceptance report (and optionally commit the verified `infrastructure/database/scripts/` changes), then proceed to **Prisma ORM integration** using the restricted `cloud_migrator` role for schema migrations and `cloud_app` role for runtime queries.
