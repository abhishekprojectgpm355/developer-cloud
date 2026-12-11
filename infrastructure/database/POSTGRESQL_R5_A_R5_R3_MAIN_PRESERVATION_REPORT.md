# R5-A-R5-R3 Main Preservation Report

**Sprint:** 0.2.4.9  
**Checkpoint:** R5-A-R5-R3  
**Date:** 2026-11-28  
**Verification Time:** 2026-11-28T13:00:00Z (approx.)

---

## 1. Main Container

| Property | Value |
|---|---|
| Container name | `developer-cloud-postgres-1` |
| Container ID | `9949ec321b2e5d6d88bea6f46e1ed8a78b68169695d7816b3af22144c0a2ab56` |
| StartedAt | `2026-11-28T09:22:44.3787001Z` |
| RestartCount | `0` |
| Health | `healthy` |
| Status | Up (confirmed via `docker ps`) |

> [!IMPORTANT]
> Main container state is **unchanged** from R5-A-R3 baseline. No application source, migration, Docker image, or container lifecycle event was performed in R5-A-R5-R3.

---

## 2. Lockfile Preservation

| File | Expected SHA256 | Measured SHA256 | Match |
|---|---|---|---|
| `d:\developer-cloud\pnpm-lock.yaml` (dev) | `A6D392F25FD150549ECEA0CF9D84356720F351001A41E1C5192DC4749446EE42` | `A6D392F25FD150549ECEA0CF9D84356720F351001A41E1C5192DC4749446EE42` | ✅ |
| `r5-a-r5-runtime-boundary\pnpm-lock.yaml` (runtime) | `446A4599ACA7167172EAF1B1A407EEC35AF07C229F886878375F19E648CACBE6` | `446A4599ACA7167172EAF1B1A407EEC35AF07C229F886878375F19E648CACBE6` | ✅ |

---

## 3. Staging Artifact Preservation

### R5-A-R3 Artifact

| Property | Value |
|---|---|
| Path | `infrastructure\security\reports\r5-a-r3-runtime-boundary\` |
| File count | 4,466 |
| Total bytes | 87,827,247 |
| Status | Preserved, untouched |

### R5-A-R5 Artifact (primary validation target)

| Property | Value |
|---|---|
| Path | `infrastructure\security\reports\r5-a-r5-runtime-boundary\` |
| File count | 4,463 |
| Total bytes | 87,803,821 |
| Status | Preserved, untouched — no files added, removed, or modified |

---

## 4. Historical Bundle Preservation

| Bundle | Size | SHA256 |
|---|---|---|
| `POSTGRESQL_CONTAINER_SECURITY_REVIEW_BUNDLE_R5_A_R5_R1.txt` | 274,228 B | `56778F77AB3561C23DCD2B3940F91E10277167F633463345A77AE5E3C707641B` |
| `POSTGRESQL_CONTAINER_SECURITY_REVIEW_BUNDLE_R5_A_R5_R2.txt` | 288,222 B | `E2D8D5F861E82494EA5007935CA14EE23398A810D8867CAB57EE5825C2757BEF` |

All prior bundles in `d:\developer-cloud\infrastructure\database\` verified present and unchanged.

---

## 5. Scope Compliance

| Constraint | Compliant |
|---|---|
| No application source modified | ✅ |
| No dependency manifests modified | ✅ |
| No lockfiles regenerated | ✅ |
| No packages installed or downloaded | ✅ |
| No staging artifact created or modified | ✅ |
| No Docker containers created or pulled | ✅ |
| No Git commits or pushes | ✅ |
| Linux packaging not performed | ✅ |
| Main container untouched | ✅ |
| Only `build-runtime-boundary.mjs` and `test-runtime-boundary.mjs` modified | ✅ |
