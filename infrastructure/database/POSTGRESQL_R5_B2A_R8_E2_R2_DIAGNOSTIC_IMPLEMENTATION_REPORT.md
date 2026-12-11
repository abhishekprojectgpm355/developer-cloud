# PostgreSQL R5-B2A-R8-E2-R2 Diagnostic Implementation Report

**Checkpoint:** Sprint `0.2.4.9 — R5-B2A-R8-E2-R2`  
**Status:** `IMPLEMENTED OFFLINE — NOT EXECUTED LIVE`

## 1. New Versioned Scripts

- [run-gate2-attestation-r8e2-r2.ps1](file:///C:/Users/er.dev/.gemini/antigravity/brain/0ba65920-b36a-4ade-b121-9d8ee646c67c/scratch/run-gate2-attestation-r8e2-r2.ps1): `17,222` bytes, `SHA256=1AA867B339178ADBE7455EB353801FADBFC2D5D504C9F565CFC45D0536F2EF53`
- [test-r8e2-diagnostic-security.ps1](file:///C:/Users/er.dev/.gemini/antigravity/brain/0ba65920-b36a-4ade-b121-9d8ee646c67c/scratch/test-r8e2-diagnostic-security.ps1): `14,914` bytes, `SHA256=718F42A2DDA2B961992AC3232A6614BA889F1E8B1873A5EAF96B341AEBA8F6E3`

All 11 previously frozen scripts were preserved byte-for-byte and reused via dot-sourcing (`run-gate2-attestation-r8e1-r1.ps1` and `mock-http-handler.ps1`).

## 2. Security & Diagnostic Architecture

1. **Pre-Diagnostic Verification Gate:** `Invoke-DiagnosticSlsaPipelineR8E2` activates diagnostic capture **only after** `Invoke-RegistryBlobGetBytes` (exact byte length + SHA-256) and `Invoke-AttestationByteVerification` (strict UTF-8, JSON, statement/predicate validation, subject digest) succeed.
2. **Allowlisted Diagnostic Schema (`New-SlsaSourceDiagnosticR8E2`):**
   - Fixed enums, booleans, lengths, and `UriSHA256`: `SourceMappingStatus`, `RejectionReasonCode`, `UriPresent`, `UriValueType`, `UriLength`, `UriSHA256`, `UriParseStatus`, `SchemeClassification`, `ExpectedHostMatch`, `ExpectedRepositoryPathMatch`, `HasUserInfo`, `HasQuery`, `HasFragment`, `FragmentClassification`, `FragmentSafeValue`, `GitPrefixPresent`, `GitSuffixPresent`, `CanonicalDiagnosticUri`, `CommitPresent`, `ExpectedCommitMatch`, `EntryPointPresent`, `ExpectedEntryPointMatch`, `NodeVersionPresent`, `ExpectedNodeVersionMatch`.
   - `CanonicalDiagnosticUri` is constructed **solely** from approved constants (`https://github.com/nodejs/docker-node`, `git+https://...`, `...git`) when host, path, and absence of userinfo/query/unknown-fragment match; all unknown strings remain redacted.
   - `FragmentSafeValue` is populated **only** when the fragment exactly equals the approved constant `24/bookworm-slim`; otherwise `FragmentClassification = 'REDACTED_UNKNOWN'` and `FragmentSafeValue = $null`.
3. **Quarantine & Fail-Closed Preservation (`Assert-SafeQuarantineDirectory` + `Write-AtomicNewBytes`):**
   - Separate quarantine directory (`r5-b2a-r8-e2-r2-quarantine`) under `d:\developer-cloud\infrastructure\security\reports`, explicitly rejecting any alias to `r5-b2a-r8-e2-attestations`.
   - Validates every existing ancestor from drive root (`d:\`) for `ReparsePoint` attributes and non-directory objects.
   - Uses `[System.IO.FileMode]::CreateNew` (never overwrites existing files).
   - Writes `r5-b2a-node-slsa-provenance.quarantined.json` and `r5-b2a-node-slsa-diagnostic.json` (`AcceptedEvidence=$false`, `PublisherSignatureVerified=$false`, `TreatAsUntrustedLocalEvidence=$true`, `SourceMappingStatus='SOURCE_MAPPING_REJECTED'`), then **re-throws** the strict `Test-SlsaSourceMappingPolicy` exception.
4. **SLSA-Only Live Diagnostic Guard (`Invoke-LiveDiagnosticSlsaR8E2`):**
   - Requires `-AllowLiveExecution`.
   - Limited **exclusively** to the immutable SLSA descriptor (`sha256:d61feef31abd94342b3242c3337a880147ba62d638c67c101fd5bb4752d06c82`, `26,356` bytes) — does **not** retrieve SPDX.

## 3. Proposed Future Bounded Live Diagnostic Invocation (NOT EXECUTED)

```powershell
. 'C:\Users\er.dev\.gemini\antigravity\brain\0ba65920-b36a-4ade-b121-9d8ee646c67c\scratch\run-gate2-attestation-r8e2-r2.ps1'
Invoke-LiveDiagnosticSlsaR8E2 `
  -OutDir 'd:\developer-cloud\infrastructure\security\reports\r5-b2a-r8-e2-attestations' `
  -QuarantineDir 'd:\developer-cloud\infrastructure\security\reports\r5-b2a-r8-e2-r2-quarantine' `
  -AllowLiveExecution
```
