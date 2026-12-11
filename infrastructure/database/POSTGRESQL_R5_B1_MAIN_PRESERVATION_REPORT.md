# PostgreSQL R5-B1 Main Preservation Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-B1: Linux Production Packaging Preflight & Design Freeze` | **Date (UTC):** `2026-11-29`

---

## 1. Main PostgreSQL Container State (Read-Only Preflight)

| Property | Value |
| --- | --- |
| **Container** | `developer-cloud-postgres-1` (`9949ec321b2e5d6d88bea6f46e1ed8a78b68169695d7816b3af22144c0a2ab56`) |
| **StartedAt** | `2026-11-29T14:54:44.3089875Z` *(unchanged since R5-A Final Baseline Closure)* |
| **RestartCount** | `0` |
| **Health** | `healthy` |
| **Docker Inventory** | `4` containers, `4` volumes, `4` networks, `2` images *(unchanged)* |
| **Test Ports (`55432`, `55433`, `4409`)** | `0` listeners each *(all released)* |

## 2. Preserved Accepted Baselines (6/6 Verified)

| Artifact | Size (Bytes) | SHA-256 |
| --- | --- | --- |
| `pnpm-lock.yaml` (dev) | `99,687` | `A6D392F25FD150549ECEA0CF9D84356720F351001A41E1C5192DC4749446EE42` |
| `r5-a-r5-runtime-boundary/pnpm-lock.yaml` | `32,763` | `446A4599ACA7167172EAF1B1A407EEC35AF07C229F886878375F19E648CACBE6` |
| `build-runtime-boundary.mjs` | `16,286` | `2C06869442EB9D59176148B8FE9FD7A923526FFE81C73D83950B17F25F4FE9E0` |
| `test-runtime-boundary.mjs` | `35,202` | `3EBBD6B191D568E339BA1852C8D6083B87029B600D071190768E8669EB251742` |
| `POSTGRESQL_CONTAINER_SECURITY_REVIEW_BUNDLE_R5_A_FINAL_BASELINE.txt` | `2,539,457` | `EDC8E637DF0A72DEA0E9C19BC7872B5422F9B1042449FA69A7FD7B93F846D982` |
| `r5-a-final-baseline-content-manifest-before.json` | `1,174,557` | `F5A73E3F437CF2A4D94613EEA7590FFC9DBA8CCDBAD5BCAE0F9400E0DA35F479` |
