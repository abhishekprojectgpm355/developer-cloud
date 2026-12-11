# PostgreSQL R5-B2A-R8-E2-R2 Main Preservation Reconciliation Report

**Checkpoint:** Sprint `0.2.4.9 — R5-B2A-R8-E2-R2`  
**Status:** `PASS — MAIN DATABASE STATE 100% PRESERVED`

## 1. Restart Chronology Investigation

**Conclusion:** The `StartedAt` change from `2026-11-29T14:54:44.3089875Z` to `2026-11-30T00:40:14.7489849Z` was caused by a **host sleep/power-off cycle and Docker Desktop restart**, and the `2026-11-30T00:41:54Z` notice refers to the **Antigravity IDE/agent server restart** upon session resumption. Windows itself did **not** cold-reboot (`LastBootUpTime` remained `2026-11-29T14:52:26Z`).

| Timestamp (UTC) | Component | Event / Evidence |
| --- | --- | --- |
| `2026-11-29T14:52:26Z` | Windows OS | `LastBootUpTime` (`Win32_OperatingSystem` & Hyper-V start) |
| `2026-11-29T14:54:44.3089875Z` | Main Container | Previous `developer-cloud-postgres-1` `StartedAt` |
| `2026-11-29T17:20:01Z` – `17:37:42Z` | Windows OS | Sleep / wake (`Microsoft-Windows-Power-Troubleshooter`, Event ID `1`) |
| `2026-11-29T17:38:24Z` – `17:38:33Z` | Windows OS | `Explorer.EXE` / `winlogon.exe` power-off/sleep (`Event ID 1074`, Sleep Time `17:38:33Z`) |
| `2026-11-30T00:39:28Z` – `00:39:31Z` | Windows OS | Wake from low-power state (`Microsoft-Windows-Power-Troubleshooter`, Event ID `1`) |
| `2026-11-30T00:39:58Z` – `00:40:08Z` | Docker Desktop | `com.docker.backend` (`00:39:58Z`), `Docker Desktop` (`00:39:58Z`–`00:40:08Z`) started |
| `2026-11-30T00:40:14.7489849Z` | Main Container | `developer-cloud-postgres-1` (`9949ec32...`) started (`RestartCount=0`, `Health=healthy`) |
| `2026-11-30T00:41:54Z` | Antigravity Server | System notice: *"All your subagents and background tasks have been stopped due to server restart."* |

## 2. Historical Database Fingerprint Reproduction (Before & After)

All three historical fingerprints from `POSTGRESQL_MAIN_FINGERPRINT_RECONCILIATION_REPORT.md` (`step 739` / `task-1121` / `task-1205`) were deterministically reproduced **to the exact byte** both before diagnostic implementation and after all offline tests:

| Fingerprint | Historical Expected | Observed (Pre- & Post-R8-E2-R2) | Exact Methodology |
| --- | --- | --- | --- |
| `RoleCredFP` | `3c87edd7520b05fa49383d0cbbfc27c8c481036659369d9669defabc5ee3919e` | `3c87edd7520b05fa49383d0cbbfc27c8c481036659369d9669defabc5ee3919e` | `encode(sha256(convert_to(string_agg(rolname \|\| ':' \|\| rolpassword, ',' ORDER BY rolname), 'UTF8')), 'hex')` over `WHERE rolname IN ('cloud_app','cloud_migrator')` |
| `SchemaFP` | `6e857983788c9ac47b7ea6264b0304165b9c4c11394dfb6a006643f482a437ac` | `6e857983788c9ac47b7ea6264b0304165b9c4c11394dfb6a006643f482a437ac` | `encode(sha256(convert_to(jsonb_build_object('roles', ..., 'schemas', ..., 'tables', ..., 'default_acl', ...)::text, 'UTF8')), 'hex')` |
| `AclFP` | `3731338724a7be740d30396733d317d9f7ca8066d9ec97b69c95890b6bb51530` | `3731338724a7be740d30396733d317d9f7ca8066d9ec97b69c95890b6bb51530` | `encode(sha256(convert_to((SELECT string_agg(nspname \|\| ':' \|\| COALESCE(nspacl::text,''), ',' ORDER BY nspname) FROM pg_namespace WHERE nspname IN ('public','cloud')) \|\| '\|' \|\| COALESCE((SELECT string_agg(defaclobjtype::text \|\| ':' \|\| defaclacl::text, ',' ORDER BY defaclobjtype::text) FROM pg_default_acl), ''), 'UTF8')), 'hex')` |

### R8-E2 Role Fingerprint Reconciliation
- **R8-E2 Reported `RoleCredFP`:** `ad18b4edde8b82ffb5d2c53bb86b65178646bc74881e4fff758086bb9fa76ef3`
- **Reconciled Query:** `SELECT encode(sha256(convert_to(string_agg(rolname || ':' || rolsuper::text || ':' || rolcanlogin::text || ':' || coalesce(rolpassword,''), '|' ORDER BY rolname), 'UTF8')), 'hex') FROM pg_authid;`
- **Explanation:** The R8-E2 query hashes **all** `pg_authid` roles (`|`-delimited with `rolsuper` and `rolcanlogin`) rather than only `cloud_app` and `cloud_migrator` (`,`-delimited). Both queries deterministically hash the exact same unchanged `pg_authid` state.

## 3. Docker Inventory, Containers, and Ports

- **Main Container:** `/developer-cloud-postgres-1`, ID `9949ec321b2e5d6d88bea6f46e1ed8a78b68169695d7816b3af22144c0a2ab56`, Image `postgres:17-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7`, `Status=Up`, `RestartCount=0`, `Health=healthy`.
- **Other Containers (3 exited):** `developer-cloud-postgres-fault-test` (`f5029dab9136`), `developer-cloud-fresh-postgres-1` (`0db016ad99cc`), `developer-cloud-postgres-fresh-test` (`2e8c3dd1c854`).
- **Docker Inventory:** `Containers=4 Volumes=4 Networks=4 Images=2`
- **Reserved Ports:** `55432 = 0`, `55433 = 0`, `4409 = 0` listeners.
