# PostgreSQL R5 Main Restart Reconciliation Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A Final Baseline Closure` | **Date (UTC):** `2026-11-29`  
**Container:** `developer-cloud-postgres-1` (`9949ec321b2e5d6d88bea6f46e1ed8a78b68169695d7816b3af22144c0a2ab56`)

---

## 1. Restart Attribution Evidence

| Event | Observed Timestamp (UTC) | Source |
| --- | --- | --- |
| Previous `StartedAt` | `2026-11-28T09:22:44.3787001Z` | Historical baseline (`R5-A-R3`..`R5-A-R5-R3`) |
| Host last boot | `2026-11-29T14:52:26Z` | `Win32_OperatingSystem.LastBootUpTime` |
| Docker Desktop startup | `2026-11-29T14:54:19Z` – `14:54:28Z` | `Get-Process 'Docker Desktop'` |
| Container `FinishedAt` | `2026-11-29T14:54:42.6215541Z` | `docker inspect` |
| Current `StartedAt` | `2026-11-29T14:54:44.3089875Z` | `docker inspect` (`RestartCount=0`, `Health=healthy`) |

**Conclusion:** The `StartedAt` change is conclusively attributed to the **Windows host reboot (`14:52:26Z`) and subsequent Docker Desktop startup (`14:54:19Z`–`14:54:28Z`)**, which restarted the existing container cleanly without recreation or crash (`RestartCount=0`).

---

## 2. Read-Only Database Fingerprint Verification

Recomputed against `developer-cloud-postgres-1` using the exact reconciled historical methodology (`POSTGRESQL_MAIN_FINGERPRINT_RECONCILIATION_REPORT.md`, zero credentials printed):

| Fingerprint | Expected Historical Value | Current Recomputed Value | Match |
| --- | --- | --- | --- |
| **`RoleCredFP`** | `3c87edd7520b05fa49383d0cbbfc27c8c481036659369d9669defabc5ee3919e` | `3c87edd7520b05fa49383d0cbbfc27c8c481036659369d9669defabc5ee3919e` | ✅ **EXACT MATCH** |
| **`SchemaFP`** | `6e857983788c9ac47b7ea6264b0304165b9c4c11394dfb6a006643f482a437ac` | `6e857983788c9ac47b7ea6264b0304165b9c4c11394dfb6a006643f482a437ac` | ✅ **EXACT MATCH** |
| **`AclFP`** | `3731338724a7be740d30396733d317d9f7ca8066d9ec97b69c95890b6bb51530` | `3731338724a7be740d30396733d317d9f7ca8066d9ec97b69c95890b6bb51530` | ✅ **EXACT MATCH** |

---

## 3. Infrastructure & Port Preservation

- **Image:** `postgres:17-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7` *(unchanged)*
- **Volume / Mounts:** `developer-cloud_postgres_data` (`/var/lib/postgresql/data`), `pg_hba.conf` (`:ro`), `postgresql.conf` (`:ro`) *(unchanged)*
- **Network:** `developer-cloud_cloud_internal` (`172.18.0.2`) *(unchanged)*
- **Docker Inventory:** `4` containers, `4` volumes, `4` networks, `2` images *(unchanged)*
- **Ports:** `55432=0`, `55433=0`, `4409=0` *(all released)*
- **Main Verify:** Historical `task-1693` `9/9` evidence reused (not rerun).
