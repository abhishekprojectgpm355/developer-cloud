# PostgreSQL Security Audit Evidence Closure Report (`R1-C0` – `R1-C2`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **`R1 AUDIT EVIDENCE CLOSURE COMPLETE — R2 REMEDIATION PLAN AWAITING APPROVAL`**

---

## 1. Execution Evidence Reconciliation (`R1-C0`)

Every historical failed execution in Sprint `0.2.4.9` is preserved and reconciled below:

| # | Task / Step | Command / Scope | Exit | Failure Cause | Sanitized Output | Subsequent Execution | Separate Approval? | Corrective Action | Final Outcome | Missing Evidence |
| :--- | :--- | :--- | ---: | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `steps/1125` | `docker image inspect` / `dpkg-query` | `1` | Go template `.Config.User` syntax & PowerShell `${Package}` interpolation | Template / `dpkg-query` syntax error | `task-1126` | No (within S2/S4) | Fixed template & escaped `${Package}` | **PASS** | None |
| 2 | `steps/1265` | `cosign.exe verify-blob` (Trivy `v0.76.2`) | `1` | PowerShell 5.1 `$ErrorActionPreference='Stop'` + `2>&1` treated `cosign.exe` stderr `Verified OK` as `NativeCommandError` | `cosign.exe : Verified OK` (`NativeCommandError`) | `task-1269` | No (within R1-V3) | Wrapped native call with `$ErrorActionPreference='Continue'` + `$LASTEXITCODE` check | **PASS** | None |
| 3 | `steps/1275` | `R1-S0` (`trivy.exe`) | `1` | PowerShell automatic `$args` variable shadowed by `Invoke-Native` parameter `$Args` | `trivy.exe` printed help; `Missing Trivy DB metadata` | `task-1277` | No (within R1-S0) | Renamed parameter from `$Args` to `$CmdArgs` | **PASS** (`R1-S0..S3`) | None |
| 4 | `task-1277` (`R1-S4`) | `trivy.exe config --offline-scan ... D:\developer-cloud\infrastructure` | `1` | `trivy config` does not support `--offline-scan` | `FATAL Fatal error unknown flag: --offline-scan` | Stopped; corrected in `R1-C1` | **Yes** (`R1-C1` authorized) | Removed `--offline-scan`, scoped target to `infrastructure\compose` | **PASS** (`exit 0`) | None |
| 5 | `steps/1306` | Initial `POSTGRESQL_CONTAINER_SECURITY_REVIEW_BUNDLE.txt` secret check | `1` | Regex matched placeholder URL in `packages/database/prisma.config.ts` | `LogCredentialUrlMatches=1` | `steps/1310` | No (read-only verify) | Inspected match (`postgresql://offline_placeholder_do_not_use:invalid@127.0.0.1:1/invalid?schema=cloud`); **0 real secrets** | **PASS** (`RealSecretMatches=0`) | None |

---

## 2. Corrected Trivy Configuration Scan (`R1-C1`)

- **Verified Executable:** `D:\developer-cloud\infrastructure\security\tools\trivy-0.76.2\trivy.exe` (SHA-256 `DD07ADF881A72B54D1A922191D62FA939938DF2155BE85A727DA93B67B24E617`)
- **Command:** `& 'D:\developer-cloud\infrastructure\security\tools\trivy-0.76.2\trivy.exe' config --cache-dir 'D:\developer-cloud\infrastructure\security\cache\trivy' --skip-check-update --format json --output 'D:\developer-cloud\infrastructure\security\reports\trivy-infra-config.json' 'D:\developer-cloud\infrastructure\compose'`
- **Result:** Exit `0` | `trivy-infra-config.json` (`263` bytes, SHA-256 `314B2655757477A210DB2F0D5AB294DE3344123BFCEB85802E1B9744EA7D0C30`).
- **Observed Behavior:** `trivy config` fell back to embedded checks (no cached `trivy-checks` bundle in `cache\trivy\policy\content`) and reported `Detected config files num=0` because Docker Compose YAML (`compose.yaml`) is not covered by Trivy's default IaC misconfig scanners (`dockerfile`, `terraform`, `helm`, `kubernetes`, `cloudformation`, `azure-arm`, `ansible`). Manual Compose & PostgreSQL config review (`SEC-F02`, `SEC-F03`) remains the authoritative control evidence.

---

## 3. SBOM & Dependency Coverage Reconciliation (`R1-C2`)

- **Existing SPDX JSON Outputs:**
  - `syft-postgres-image.spdx.json`: `1,541,049` bytes, SHA-256 `50F739DDE93DAC047D58E044FA77F8C7D0E5B0EF1486DF2B0EBDD615037FFA7E`, **`169`** packages (`156` `pkg:deb/*`, `4` `pkg:golang/*`, plus container/OS metadata entries) — reconciles with **`155`** `dpkg-query` packages + `usr/local/bin/gosu` (`go1.24.6`).
  - `syft-workspace-lockfile.spdx.json`: `671,556` bytes, SHA-256 `4908134EF22FE6C48BC4D0865C031DDBCEB0FAB8DF5D7A582E50A19C93E0F6D4`, **`342`** packages (resolved `pnpm-lock.yaml` graph).
  - `syft-database-pkg.spdx.json`: `925` bytes, SHA-256 `655A9C591128FC715251DDEB84B0301589DD2C2792392AF562D229E0385F2E32`, **`1`** package (`packages/database` directory has no standalone lockfile/installed `node_modules` at package root in a hoisted `pnpm` workspace).
- **Separate Workspace Dependency Closures (`pnpm list --depth=Infinity --json`, `task-1335`):**
  - **`@cloud/api` Production Closure:** `255` unique resolved packages (includes `elkjs@0.11.1` via `prisma` peer).
  - **`@cloud/api` Full Closure (with devDependencies):** `286` unique resolved packages.
  - **`@cloud/database` Runtime / Full Closure:** `158` unique resolved packages (`ProdUnique=158`, `FullUnique=158`; migration CLI `prisma@7.10.1` is currently in dependencies/peer closure).
  - **`@cloud/web` Production / Full Closure:** `55` unique prod / `59` unique full packages.
  - **Native Binaries:** `@img/sharp-win32-x64@0.34.5`, `@img/sharp-win32-x64@0.35.5` (Windows host dev; Linux production `@img/sharp-linux-x64` not yet built), `@prisma/engines@7.10.1`.
  - **Actual Production Runtime Artifact:** **Not yet built** (`SEC-AC32` remains pending future production build verification).
