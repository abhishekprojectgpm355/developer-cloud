# PostgreSQL R5-B2A-R8-A Source Review Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-B2A-R8-A: Consolidated Source-Level Review Evidence Collection` | **Date (UTC):** `2026-11-29`  
**Status:** **READ-ONLY SOURCE EVIDENCE COLLECTED — NO SCRIPTS MODIFIED OR EXECUTED**

---

## 1. Scratch File Inventory & AST Validation

| File | State | Size (B) | SHA-256 | Encoding | Lines | AST Errors |
| --- | --- | --- | --- | --- | --- | --- |
| `http-client-init.ps1` | EXISTS | `2,430` | `D93EB9D7683ECF98B8901F521702D53B9A25B23DE4A6900A20EC34A52D8DF2A2` | UTF-8 with BOM | `62` | `0` |
| `attestation-validator.ps1` | EXISTS | `2,565` | `3FC377539C7AD59DA5AB10E4A608AC6D78C8A45E084C2D027BCD1FA1FE18A4A8` | UTF-8 with BOM | `70` | `0` |
| `test-http-client.ps1` | EXISTS | `2,406` | `8C81423E5D54BF0A33DBB01CBED264A36B52D92472D5CCB4385162E5AEBA9A8E` | UTF-8 with BOM | `53` | `0` |
| `test-attestation-validator.ps1` | EXISTS | `5,912` | `D04A87778DC44281E6F8F9C81A67712A9FB2898B0E7B3DF8972BDCAF3C60A733` | UTF-8 with BOM | `110` | `0` |
| `test-mem-parser.ps1` | EXISTS | `4,101` | `CD07165DBAC05A5861F9B5CB2EDA9AC7904285D3454AD6D4D8FA1A59B8B965EF` | UTF-8 with BOM | `112` | `0` |
| `test-bin-pipeline.ps1` | ABSENT | — | — | — | — | — |

- No standalone Gate 2 entrypoint script exists; the exact Gate 2 command from `task-2410` (`transcript.jsonl` line `2407`, `step_index: 2410`, `2026-11-29T15:55:29Z`) is preserved verbatim in `POSTGRESQL_CONTAINER_SECURITY_REVIEW_BUNDLE_R5_B2A_R8_A.txt`.

---

## 2. Static Source Analysis — `http-client-init.ps1` (62 lines)

| Component | Exact Lines | Verified Static Implementation |
| --- | --- | --- |
| **Assembly loading** | L1 | `Add-Type -AssemblyName System.Net.Http -ErrorAction Stop` |
| **`New-RegistryHttpClient`** | L3–16 | Creates `[HttpClientHandler]::new()`, sets `AllowAutoRedirect = $false`, creates `[HttpClient]::new($handler, $true)`, `Timeout = 30s`, sets `Bearer` `AuthenticationHeaderValue`, returns `@{ Client; Handler }`. |
| **`Invoke-RegistryBlobGetBytes`** | L18–62 | Calls `New-RegistryHttpClient` (L23), calls `GetAsync($BlobUrl).GetAwaiter().GetResult()` (L25). |
| **Manual redirect handling** | L28–50 | Handles `301, 302, 303, 307, 308`; rejects null `Location` (L30); resolves relative `Location` against `$BlobUrl` (L31–32); creates separate unauthenticated `HttpClient` (`$cdnHandler`, L35–37) so Bearer token is not forwarded. |
| **HTTP status validation** | L41–43, L51–55 | Throws on non-2xx from CDN (L41–43) or non-2xx/non-redirect from registry (L53–55). |
| **Byte retrieval & PS enumeration defect** | L44, L52 | `return $cdnResp.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()` (L44) and `return $resp...` (L52) **omit unary comma `,`**, causing PowerShell 5.1 to unroll `System.Byte[]` into `System.Object[]` on the pipeline. |
| **Disposal** | L45–50, L56–61 | Nested `try/finally` blocks dispose `$cdnResp`, `$cdnClient`, `$resp`, and `$reg.Client` (which owns `$handler` via `$true`). |
| **Testability blocker** | L8, L35 | Both `[HttpClientHandler]::new()` calls are hardcoded; no optional handler / factory injection exists, preventing offline testing without a listening server. |

---

## 3. Static Source Analysis — `attestation-validator.ps1` (70 lines)

| Control | Lines | Status |
| --- | --- | --- |
| Descriptor digest format (`^sha256:[a-f0-9]{64}$`) | L9–11 | **PRESENT** |
| Strict `System.Byte[]` enforcement | L12–14 | **PRESENT** |
| Exact descriptor byte-length check | L15–17 | **PRESENT** |
| SHA-256 verification before decoding | L19–28 | **PRESENT** |
| Strict UTF-8 decoding (`throwOnInvalidBytes=$true`) | L30–31 | **PRESENT** |
| Terminating JSON parsing (`ConvertFrom-Json -ErrorAction Stop`) | L32 | **PRESENT (with PS 5.1 `MaxJsonLength` risk — see below)** |
| Required statement fields (`_type`, `predicateType`, `subject`, `predicate`) | L34–40 | **PRESENT** |
| Predicate type validation | L42–44 | **PRESENT** |
| Subject collection array wrapping (`@($statement.subject)`) | L46–49 | **PRESENT** |
| Malformed subject digest rejection & exact `linux/amd64` binding | L51–62 | **PRESENT** |
| Unexpected success-stream output | L64–69 | **NONE** (only hashtable returned) |

### Additional Implementation Defects Discovered (Not Fixed)
1. **PowerShell 5.1 `ConvertFrom-Json` 2 MB `MaxJsonLength` Limit (Critical Risk for Live SPDX):** In PowerShell 5.1, `ConvertFrom-Json` delegates to `System.Web.Script.Serialization.JavaScriptSerializer` with a fixed `MaxJsonLength` of `2,097,152` characters (~2 MB) and exposes no `-MaxJsonLength` parameter. The live `node:24.22.3-bookworm-slim` `https://spdx.dev/Document` attestation blob is **`2,573,092` bytes** (`> 2,097,152`), so line 32 is expected to fail on the live SPDX blob unless `JavaScriptSerializer` with a higher `MaxJsonLength` is used.
2. **Weak `$statement.predicate` check (L38):** Only checks `$null -eq $statement.predicate`; an empty object or primitive value passes.
3. **Subject `name` not validated (L52–58):** Checks `s.digest.sha256` format, not `s.name`.
4. **Non-positive `$Descriptor.size` not explicitly rejected (L15):** Relies on `$RawBytes.LongLength -ne [long]$Descriptor.size`.

---

## 4. Existing Regression Evidence Mapping

| Suite | Controls | What It Actually Tested | Integrated Coverage? |
| --- | --- | --- | --- |
| `test-mem-parser.ps1` | `MEM-01`..`MEM-10` (`10/10 PASS`) | Isolated `Invoke-ApprovedMemParser` function over synthetic `@(...)` string arrays | Isolated parser unit test (also verified live in `task-2380`) |
| `test-attestation-validator.ps1` | `ATT-01`..`ATT-12` (`12/12 PASS`) | Isolated `Invoke-AttestationByteVerification` over synthetic in-memory `[byte[]]` | Isolated validator only — did **not** cross `Invoke-RegistryBlobGetBytes` return boundary |
| `test-http-client.ps1` | `HTTP-01`..`HTTP-06` (`6/6 PASS`) | Isolated `New-RegistryHttpClient` initialization, header, timeout, disposal | Isolated init only — did **not** call `Invoke-RegistryBlobGetBytes` or test `byte[]` return |
| Proposed `BIN-01`..`BIN-14` | `BIN-01`..`BIN-14` (**NOT RUN**) | Integrated `Invoke-RegistryBlobGetBytes` -> `Invoke-AttestationByteVerification` | Blocked pending R5-B2A-R8-A design approval |
