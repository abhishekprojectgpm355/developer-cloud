# PostgreSQL Trixie Port Compatibility & Recovery Report (`R2-C-R2`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **`PASS — REPLACEMENT LIFECYCLE VALIDATED ON PORT 55432`**

---

## 1. Root Cause Reconciliation (`task-1539`)

- **Command / PID / Port:** `Start-TrixieApiProcess` (`node "D:\developer-cloud\apps\api\dist\main.js"`, `PID=12396`, `API_PORT=4409`, `POSTGRES_PORT=55433`, harness exit `1`).
- **Error:** `Error: Unexpected POSTGRES_PORT. Only 5432 or 55432 is permitted. at parseValidatedPort (D:\developer-cloud\packages\database\dist\config.js:25:15)`.
- **Root Cause:** Production validator `parseValidatedPort` permits only `5432` (Main) or `55432` (`PrismaTest`). Earlier `R2-C3` infrastructure planning bound the isolated Trixie container to `55433` — an infrastructure planning oversight, **not** a PostgreSQL 17.12 Trixie incompatibility. `parseValidatedPort` was **not** modified.

## 2. Lifecycle Accounting (`2` Lifecycles, `1` Authorized Replacement, `0` Unauthorized Recreations)

| Lifecycle | Run ID | Full Container ID | Port | Outcome | Retirement / Cleanup |
| :--- | :--- | :--- | ---: | :--- | :--- |
| **#1 (Original)** | `trixie-20261128T105920Z-7229274b` | `163d58030f71402404516fae73902a07b0d2830d259c816f74c3c520e41eab0f` | `55433` | `R2-C5`, `R2-C6` (`8/8`), `R2-C7` (`14/14`) PASS; `R2-C8` blocked (`task-1539`) | Ownership-verified retirement (`task-1560`, archived `trixie-ownership-retired-55433.json`) |
| **#2 (Replacement)** | `trixie-20261128T111305Z-1afc9728` | `ff809b70a85e566075a38787193ce996b4d8c35e62937b5886aeca9a84ffb0dc` | `55432` | Full `R2-C5`–`R2-C13` PASS (`task-1567`, `steps/1578`, `steps/1580`) | Ownership-verified cleanup (`task-1584`, archived `trixie-ownership-retired-55432.json`) |

## 3. Test-Only Source Changes & Offline Validator Evidence (`R2-C-R2-D`)

- `compose.pg17-trixie-test.yaml` (`SHA-256=88D5218584EE434372BAA9709C4B9565DF9B784F131D7A18B0989398E26EEA8D`): updated host port `55433:5432` -> `55432:5432`.
- `test-pg17-trixie-harness.ps1` (`SHA-256=8B21EA4A986ED6CA970D80D88FDB4D6AD98D036111B3DD77FA4B409AF3A01703`, `AST_Errors=0`): updated `New-TrixieApiProcessEnvironment` to require `55432` and reject `5432`/`55433`.
- **Actual Built Validator (`loadRuntimeDatabaseConfig`, `steps/1555`):** `11/11` offline assertions PASS (accepts `55432` candidate env; rejects `55433`, `DATABASE_URL`, `PRISMA_MIGRATION_DATABASE_URL`, `POSTGRES_PASSWORD`, `POSTGRES_MIGRATOR_PASSWORD`, `cloud_bootstrap`, `cloud_migrator`, wrong DB/schema, missing password).
