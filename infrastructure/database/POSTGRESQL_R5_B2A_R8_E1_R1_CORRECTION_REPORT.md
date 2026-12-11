# PostgreSQL R5-B2A-R8-E1-R1 Targeted Security Correction Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-B2A-R8-E1-R1` | **Date (UTC):** `2026-11-29`

---

## 1. Targeted Findings Remediated (`run-gate2-attestation-r8e1-r1.ps1`)

1. **Finding F01 — Strict Source-Mapping Identity (`Test-SlsaSourceMappingPolicy`):**
   - Replaced unanchored regex matching with exact `-ceq` identity checks:
     - Repository: exact `https://github.com/nodejs/docker-node`
     - Commit: exact `1274f3ee37d4d0e59d308ea25b83d9e21e4db862`
     - Directory: exact `24/bookworm-slim`
     - `NODE_VERSION`: if present, exact `24.22.3` (`NodeVersionStatus='VERIFIED'`); if absent, `NodeVersionStatus='ABSENT'`.
   - Removed untrusted source-mapping field values from exception messages.
2. **Finding F02 — Underlying Pipeline Live Authorization (`Invoke-AttestationPipelineR8E1`):**
   - Added `[switch]$AllowLiveExecution` to `Invoke-AttestationPipelineR8E1` before network access or output-directory creation:
     - Offline mode requires **both** `$TokenHandlerFactory` and `$BlobHandlerFactory` (partial or missing factories fail closed).
     - Live mode (`-AllowLiveExecution`) rejects any supplied synthetic handler factory (`Ambiguous invocation`).
     - `Invoke-LiveGate2AttestationR8E1` propagates `-AllowLiveExecution` only after immutable scope checks pass.
   - *(Note: This is an accidental-execution guard, not a hostile-code sandbox.)*
3. **Finding F03 — `E1-16` Fresh-Handler Canary Test:**
   - Replaced reused mocks with fresh independent `[InMemoryMockHandler]` instances for success (`OkReg=1`, `OkCdn=1`) and expected failure (`FailReg=1`, `FailCdn=0`), asserting exact rejection reason (`Disallowed redirect destination host: evil.example.invalid`) and zero canary leakage across all 6 PowerShell streams.
4. **Output Evidence Safety (`Assert-SafeOutputDirectory`):**
   - Enforces canonical `$AllowedOutputRoot` (`d:\developer-cloud\infrastructure\security\reports`), rejects reparse points/symlinks/junctions on output path and ancestors, refuses to overwrite existing output evidence files, preserves partial evidence on mid-run failure, and returns `CompleteSuccess=$true` only after both descriptors and source mapping pass.

## 2. Exact Proposed Future R8-E2 Invocation (Not Executed)

```powershell
. 'C:\Users\er.dev\.gemini\antigravity\brain\0ba65920-b36a-4ade-b121-9d8ee646c67c\scratch\run-gate2-attestation-r8e1-r1.ps1'
Invoke-LiveGate2AttestationR8E1 -OutDir 'd:\developer-cloud\infrastructure\security\reports' -AllowLiveExecution
```
