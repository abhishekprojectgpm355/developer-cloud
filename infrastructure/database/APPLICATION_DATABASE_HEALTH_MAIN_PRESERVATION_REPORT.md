# Application Database Health Main Preservation Report

**Sprint:** `0.2.4.8`  
**Date (UTC):** `2026-11-28`  
**Status:** **PASS — Main Database State Preserved (Container Lifecycle Restarted Externally During Idle Gap)**

---

## 1. Main Database State vs. Container Lifecycle Continuity (`HEALTH-AC48`, `HEALTH-AC49`)

- **Main Database State Preservation:** **PASS** — Container ID, image digest, volume identity, `.env` SHA-256, `RoleCredFP`, `RoleAttrs`, `RoleMemberships`, `SchemaFP`, `AclFP`, and `Main Verify 9/9` (`20.04s`) all match the H0 baseline 100%.
- **Main Container Lifecycle Continuity:** **QUALIFIED** — `StartedAt` changed from `2026-11-27T17:13:17.3426441Z` (H0, `task-970`) to `2026-11-28T09:22:44.3787001Z` (H5, `task-1079`) during the ~4-hour gap between `05:11Z` and `09:23Z`. Uninterrupted Main uptime is **not** claimed. The external host/Docker Desktop restart explanation is **reported but not independently established** by container-internal logs.

| Metric | H0 Baseline (`task-970`) | Final Post-H4 (`task-1079`) | Match / Note |
| :--- | :--- | :--- | :--- |
| **Container Name** | `developer-cloud-postgres-1` | `developer-cloud-postgres-1` | **YES** |
| **Container ID** | `9949ec321b2e5d6d88bea6f46e1ed8a78b68169695d7816b3af22144c0a2ab56` | `9949ec321b2e5d6d88bea6f46e1ed8a78b68169695d7816b3af22144c0a2ab56` | **YES** |
| **StartedAt** | `2026-11-27T17:13:17.3426441Z` | `2026-11-28T09:22:44.3787001Z` | **CHANGED** (external restart reported; not independently established) |
| **RestartCount** | `0` | `0` | **YES** |
| **Health Status** | `running\|healthy` | `running\|healthy` | **YES** |
| **Image Digest** | `sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7` | `sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7` | **YES** |
| **Volume Identity** | `developer-cloud_postgres_data` | `developer-cloud_postgres_data` | **YES** |
| **Main `.env` SHA256** | `0859AF32DEE14929D8056CDC6DD650F78AACF926E840959CEC0131E168ED8881` | `0859AF32DEE14929D8056CDC6DD650F78AACF926E840959CEC0131E168ED8881` | **YES** |
| **Role Cred Fingerprint** | `3c87edd7520b05fa49383d0cbbfc27c8c481036659369d9669defabc5ee3919e` | `3c87edd7520b05fa49383d0cbbfc27c8c481036659369d9669defabc5ee3919e` | **YES** |
| **Role Attributes** | `cloud_app:false:false:false:false:true\|cloud_bootstrap:true:true:true:true:true\|cloud_migrator:false:false:false:false:true` | `cloud_app:false:false:false:false:true\|cloud_bootstrap:true:true:true:true:true\|cloud_migrator:false:false:false:false:true` | **YES** |
| **Role Memberships** | `NONE` | `NONE` | **YES** |
| **Schema Fingerprint** | `6e857983788c9ac47b7ea6264b0304165b9c4c11394dfb6a006643f482a437ac` | `6e857983788c9ac47b7ea6264b0304165b9c4c11394dfb6a006643f482a437ac` | **YES** |
| **ACL Fingerprint** | `3731338724a7be740d30396733d317d9f7ca8066d9ec97b69c95890b6bb51530` | `3731338724a7be740d30396733d317d9f7ca8066d9ec97b69c95890b6bb51530` | **YES** |

- **Main Verify (`bootstrap.ps1 -Mode Verify -Target Main`):** `9/9` stages **PASS** (`20.04s`, `task-1079`).
- **Original Inventory:** 4 containers, 4 volumes, 4 networks intact; `.env.prisma-test` absent; ports `4408` and `55432` released.
