# PostgreSQL R5-B2A-R8-E2-R3 Execution Reconciliation Report

**Checkpoint:** Sprint `0.2.4.9 — R5-B2A-R8-E2-R3`  
**Scope:** Accounting for all unexpected nonzero exits during `R5-B2A-R8-E2-R2`.

## Unexpected Nonzero Exits in R8-E2-R2

| Timestamp (UTC) | Task / Call | Command Purpose | Failure Reason | Subsequent Action | Affected Files | Explicit Approval? | Final Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `2026-11-30T00:47:47Z` | sync `run_command` | Collect Windows, Docker, and report refs | `rg` not installed in PowerShell `PATH` | Re-ran without `rg` (read-only) | None | Within read-only gate | `00:48:02Z` exit `0` |
| `2026-11-30T00:49:57Z` | sync `run_command` | Verify `SchemaFP`, bundles, and `build-runtime-boundary.mjs` | Typo in expected `build-runtime-boundary.mjs` hash (`2C0686942EC4...` vs `2C06869442EB...`) | Corrected expected hash in verification command | None | Within read-only gate | `00:50:39Z` exit `0` |
| `2026-11-30T00:53:05Z` | sync `run_command` | AST check + first run of `DIAG` suite | `test-r8e2-diagnostic-security.ps1` called `New-MockHttpMessageHandler` instead of `InMemoryMockHandler` (`mock-http-handler.ps1`) | Updated `test-r8e2-diagnostic-security.ps1` to use `InMemoryMockHandler` | `test-r8e2-diagnostic-security.ps1` | Within R8-E2-R2 implementation | `task-2762` `DIAG` `16/16 PASS` |
| `2026-11-30T00:54:25Z` | `task-2762` | Sequential run of 8 offline suites ending with legacy `ATT` | Legacy `test-attestation-validator.ps1` failed at `ATT-07` (`Missing required statement fields` vs R8-C `Statement subject must be a non-empty array`) | Executed active `test-att-revalidated.ps1` (`12/12 PASS`, exit `0`) and documented legacy vs revalidated distinction | None | Within R8-E2-R2 testing | `test-att-revalidated.ps1` `12/12 PASS` |
| `2026-11-30T00:56:00Z` | sync `run_command` | Build `R8-E2-R2` review bundle | `r8e2-r2-offline-suites.log` was not written because `task-2762` exited `1` at legacy `ATT` | Read saved `steps/2762/output.txt` + `test-att-revalidated.ps1` output | `POSTGRESQL_CONTAINER_SECURITY_REVIEW_BUNDLE_R5_B2A_R8_E2_R2.txt` | Within R8-E2-R2 deliverables | `00:56:17Z` exit `0` (`105,652` B) |
