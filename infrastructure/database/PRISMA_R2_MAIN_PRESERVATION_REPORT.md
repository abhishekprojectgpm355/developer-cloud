# Prisma R2 Main Preservation Report

**Sprint:** `0.2.4.7.R2`  
**Date (UTC):** `2026-11-28`  
**Status:** **PASS — Main PostgreSQL 100% Preserved & Disposable Resources Absent**

---

## 1. Before vs. After Fingerprint Comparison (`R2-AC55` – `R2-AC58`)

| Metric | R2 Baseline (`task-831`) | Final Post-R2-G3 (`task-922`) | Match |
| :--- | :--- | :--- | :--- |
| **Container Name** | `developer-cloud-postgres-1` | `developer-cloud-postgres-1` | **YES** |
| **Container ID** | `9949ec321b2e5d6d88bea6f46e1ed8a78b68169695d7816b3af22144c0a2ab56` | `9949ec321b2e5d6d88bea6f46e1ed8a78b68169695d7816b3af22144c0a2ab56` | **YES** |
| **StartedAt** | `2026-11-27T17:13:17.3426441Z` | `2026-11-27T17:13:17.3426441Z` | **YES** |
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

---

## 2. Final Inventory, Main Verify & Cleanup Confirmation (`task-915`, `task-922`)

- **Containers (4 original, 0 disposable):** `developer-cloud-postgres-1` (Up, healthy), `developer-cloud-postgres-fault-test` (Exited), `developer-cloud-fresh-postgres-1` (Exited), `developer-cloud-postgres-fresh-test` (Exited).
- **Volumes (4 original, 0 disposable):** `developer-cloud_postgres_data`, `developer-cloud-fresh_postgres_data`, `developer-cloud_pg_fault_test`, `developer-cloud_pg_fresh_test`.
- **Networks (4 original, 0 disposable):** `bridge`, `developer-cloud_cloud_internal`, `host`, `none`.
- **`.env.prisma-test` & Port `55432`:** Absent and released.
- **Final Main Verify (`bootstrap.ps1 -Mode Verify -Target Main`):** **9/9 stages PASS** (`15.18s`).
