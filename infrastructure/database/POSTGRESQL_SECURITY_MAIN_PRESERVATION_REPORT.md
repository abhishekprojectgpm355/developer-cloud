# PostgreSQL Security Main Preservation Report

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **PASS — Main PostgreSQL 100% Preserved**

| Metric | R1-V0 Baseline (`task-1254` / `task-1260` / `task-1265`) | Final Preservation (`task-1286`) | Match |
| :--- | :--- | :--- | :--- |
| **Container Name** | `developer-cloud-postgres-1` | `developer-cloud-postgres-1` | **YES** |
| **Container ID** | `9949ec321b2e5d6d88bea6f46e1ed8a78b68169695d7816b3af22144c0a2ab56` | `9949ec321b2e5d6d88bea6f46e1ed8a78b68169695d7816b3af22144c0a2ab56` | **YES** |
| **StartedAt** | `2026-11-28T09:22:44.3787001Z` | `2026-11-28T09:22:44.3787001Z` | **YES** |
| **RestartCount** | `0` | `0` | **YES** |
| **Health Status** | `running\|healthy` | `running\|healthy` | **YES** |
| **Image Digest** | `sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7` | `sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7` | **YES** |
| **Volume Identity** | `developer-cloud_postgres_data` | `developer-cloud_postgres_data` | **YES** |
| **Main `.env` SHA256** | `0859AF32DEE14929D8056CDC6DD650F78AACF926E840959CEC0131E168ED8881` | `0859AF32DEE14929D8056CDC6DD650F78AACF926E840959CEC0131E168ED8881` | **YES** |
| **`.gitignore` SHA256** | `D2E6DE2429A8C0131DB69654E82A38F53D07C675B38822BABC9215C78AFD2194` | `D2E6DE2429A8C0131DB69654E82A38F53D07C675B38822BABC9215C78AFD2194` | **YES** |
| **`pnpm-lock.yaml` SHA256** | `48D5984E7A5CBD64D2141F318AD0E610DAEC4C14B28B9F0F93B19F418A50BC28` | `48D5984E7A5CBD64D2141F318AD0E610DAEC4C14B28B9F0F93B19F418A50BC28` | **YES** |
| **Role Cred Fingerprint** | `10728fc2809d5270e46d5eb89e9ceed8fe4e0cad6f61ac28c4ce3fb681c8bc4f` | `10728fc2809d5270e46d5eb89e9ceed8fe4e0cad6f61ac28c4ce3fb681c8bc4f` *(Historical: `3c87edd7...`, `6/6` reconciled in `steps/1394`)* | **YES** |
| **Schema Fingerprint** | `509e0278effee470f34d983094e2af14ec0d6d8db5bd619f65d9834a1ef4abc9` | `509e0278effee470f34d983094e2af14ec0d6d8db5bd619f65d9834a1ef4abc9` *(Historical: `6e857983...`, `6/6` reconciled in `steps/1394`)* | **YES** |
| **ACL Fingerprint** | `abca0d2d8446c09d26c236865e48bddb4bef52db4fd6a107209034fc12f9a16e` | `abca0d2d8446c09d26c236865e48bddb4bef52db4fd6a107209034fc12f9a16e` *(Historical: `37313387...`, `6/6` reconciled in `steps/1394`)* | **YES** |

- **Main Verify (`bootstrap.ps1 -Mode Verify -Target Main`):** `R1-V0` `9/9 PASS` (`14.49s`, `task-1254`); `R1` Final `9/9 PASS` (`16.52s`, `task-1286`); `R2-R2` Final `9/9 PASS` (`15.32s`, `task-1443`); `R2-C-R2` Final `9/9 PASS` (`14.20s`, `task-1584`); `R3-R1` Final `9/9 PASS` (`14.60s`, `task-1693`).
- **Inventory:** `4` original containers, `4` original volumes, `4` original networks, `2` images (Bookworm + approved `postgres:17.12-trixie` candidate); zero disposable containers created.
