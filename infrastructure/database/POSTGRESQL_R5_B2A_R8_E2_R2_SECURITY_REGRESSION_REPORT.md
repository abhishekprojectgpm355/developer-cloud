# PostgreSQL R5-B2A-R8-E2-R2 Security Regression Report

**Checkpoint:** Sprint `0.2.4.9 — R5-B2A-R8-E2-R2`  
**Status:** `ALL 8 ACTIVE OFFLINE SUITES PASSED (111/111 PASS)`

## 1. AST Validation (Windows PowerShell 5.1)

- `run-gate2-attestation-r8e2-r2.ps1`: `AST_OK` (`17,222` bytes, `SHA256=1AA867B339178ADBE7455EB353801FADBFC2D5D504C9F565CFC45D0536F2EF53`)
- `test-r8e2-diagnostic-security.ps1`: `AST_OK` (`14,914` bytes, `SHA256=718F42A2DDA2B961992AC3232A6614BA889F1E8B1873A5EAF96B341AEBA8F6E3`)

## 2. Sequential Offline Suite Results

| Suite | Script | Start (UTC) | End (UTC) | Exit Code | Result |
| --- | --- | --- | --- | ---: | --- |
| `DIAG` | `test-r8e2-diagnostic-security.ps1` | `2026-11-30T00:54:13Z` | `2026-11-30T00:54:15Z` | `0` | `16/16 PASS` |
| `E1-R1` | `test-r8e1-security-closure-r1.ps1` | `2026-11-30T00:54:15Z` | `2026-11-30T00:54:16Z` | `0` | `12/12 PASS` |
| `E1` | `test-r8e1-security-closure.ps1` | `2026-11-30T00:54:16Z` | `2026-11-30T00:54:19Z` | `0` | `20/20 PASS` |
| `BIN` | `test-bin-pipeline.ps1` | `2026-11-30T00:54:19Z` | `2026-11-30T00:54:21Z` | `0` | `14/14 PASS` |
| `RED` | `test-redirect-security.ps1` | `2026-11-30T00:54:21Z` | `2026-11-30T00:54:22Z` | `0` | `16/16 PASS` |
| `EXT` | `test-attestation-extended.ps1` | `2026-11-30T00:54:22Z` | `2026-11-30T00:54:24Z` | `0` | `15/15 PASS` |
| `HTTP` | `test-http-client.ps1` | `2026-11-30T00:54:24Z` | `2026-11-30T00:54:25Z` | `0` | `6/6 PASS` |
| `ATT-REVALIDATED` | `test-att-revalidated.ps1` | `2026-11-30T00:54:36Z` | `2026-11-30T00:54:41Z` | `0` | `12/12 PASS` |
| **Total (Active)** | **8 Suites** | — | — | `0` | **`111/111 PASS`** |

### Legacy Suite Note
- `test-attestation-validator.ps1` (the pre-R8-C legacy ATT suite) exited `1` at `ATT-07` (`2026-11-30T00:54:25Z`) because it asserts the pre-R8-C error string `'Missing required statement fields'`, whereas R8-C frozen `attestation-validator.ps1` throws `'Statement subject must be a non-empty array'`. `test-att-revalidated.ps1` is the active R8-C+ ATT suite and passed `12/12` (`exit 0`).
