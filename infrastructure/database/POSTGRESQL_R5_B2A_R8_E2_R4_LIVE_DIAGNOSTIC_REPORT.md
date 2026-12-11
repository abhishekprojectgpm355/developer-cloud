# PostgreSQL R5-B2A-R8-E2-R4 Live Diagnostic Report

**Checkpoint:** Sprint `0.2.4.9 — R5-B2A-R8-E2-R4: Bounded Live SLSA Diagnostic`  
**Outcome:** **Outcome B — Source Mapping Rejected (`SOURCE_MAPPING_REJECTED`)**  
**Publisher Trust:** `EXCEPTION ACCEPTED — PUBLISHER SIGNATURE UNVERIFIED`  
**Accepted PostgreSQL Progress:** `18/21 (85.7%)`  
**Security Matrix:** `45 PASS / 4 EVIDENCE GAP / 1 FAIL`  
**Production:** `NO-GO`

## 1. Execution Summary

- **Invocation Count:** `1` (`task-2823`)
- **Start (UTC):** `2026-11-30T01:06:46.2853535Z`
- **Completed (UTC):** `2026-11-30T01:07:00Z`
- **Exit Code:** `1` (original strict source-mapping rejection preserved)
- **Command:** `Invoke-LiveDiagnosticSlsaR8E3 -OutDir 'd:\developer-cloud\infrastructure\security\reports\r5-b2a-r8-e2-attestations' -QuarantineDir 'd:\developer-cloud\infrastructure\security\reports\r5-b2a-r8-e2-r3-quarantine' -AllowLiveExecution`
- **Sanitized Error Output:**
```text
START_UTC=2026-11-30T01:06:46.2853535Z
SLSA configSource.uri rejected by strict identity policy
At C:\Users\er.dev\.gemini\antigravity\brain\0ba65920-b36a-4ade-b121-9d8ee646c67c\scratch\run-gate2-attestation-r8e1-r1.ps1:99 char:5
```

## 2. Request Accounting

- **Observed Execution Facts:** Single `Invoke-LiveDiagnosticSlsaR8E3` call (`task-2823`), no retry, no SPDX retrieval, accepted output directory remained empty (`ItemCount=0`).
- **Source-Derived Network Limits (from frozen `run-gate2-attestation-r8e2-r3.ps1` / `http-client-init.ps1`):**
  - `docker buildx imagetools inspect` (index + attestation manifest)
  - At most 1 registry token request (`Get-RegistryPullTokenBounded`)
  - At most 1 registry SLSA blob request (`Invoke-RegistryBlobGetBytes`)
  - At most 1 approved CDN redirect request (`production.cloudfront.docker.com`, `Auth=NONE`)

## 3. Upstream Verification & Quarantine Artifacts

- **Accepted Directory (`d:\developer-cloud\infrastructure\security\reports\r5-b2a-r8-e2-attestations`):** `Exists=True | ItemCount=0`
- **Quarantine Directory (`d:\developer-cloud\infrastructure\security\reports\r5-b2a-r8-e2-r3-quarantine`):**
  - `r5-b2a-node-slsa-provenance.quarined.json`: `26,356` bytes, `sha256:d61feef31abd94342b3242c3337a880147ba62d638c67c101fd5bb4752d06c82` (raw bytes **not** printed or embedded in reports/bundle).
  - `r5-b2a-node-slsa-diagnostic.json`: `1,956` bytes, `sha256:6a4907665be0bd51e370ba90c40e461be7d9c35e07c22cda2b730ef493e954ad`.
- **Upstream Validation Outcomes:**
  - Descriptor Byte Length: `26356` (**PASS**)
  - Descriptor SHA-256: `sha256:d61feef31abd94342b3242c3337a880147ba62d638c67c101fd5bb4752d06c82` (**PASS**)
  - Subject Validation (`sha256:e0e989b9...`): `VERIFIED` (**PASS**)
  - Predicate Type (`https://slsa.dev/provenance/v0.2`): **PASS**
  - Source Mapping Status: `SOURCE_MAPPING_REJECTED`
  - `AcceptedEvidence=False`, `PublisherSignatureVerified=False`, `TreatAsUntrustedLocalEvidence=True`

## 4. Sanitized Diagnostic Metadata (`r5-b2a-node-slsa-diagnostic.json`)

- `RejectionReasonCode`: `URI_MISMATCH`
- `UriPresent`: `true`, `UriValueType`: `STRING`, `UriLength`: `99`, `UriSHA256`: `1c58b19296d3fc4fb5b2f5bd016a14aaeafb20571ed2ddd2fc632cc1f101664c`
- `UriParseStatus`: `PARSED_ABSOLUTE`, `SchemeClassification`: `HTTPS`, `PortClassification`: `DEFAULT_PORT_OMITTED`
- `ExpectedHostMatch`: `true`, `ExpectedRepositoryPathMatch`: `true`
- `HasUserInfo`: `false`, `HasQuery`: `false`
- `HasFragment`: `true`, `FragmentClassification`: `REDACTED_UNKNOWN`, `FragmentSafeValue`: `null`
- `GitPrefixPresent`: `false`, `GitSuffixPresent`: `true`, `CanonicalDiagnosticUri`: `NONE`
- `CommitPresent`: `false`, `ExpectedCommitMatch`: `false`
- `EntryPointPresent`: `true`, `ExpectedEntryPointMatch`: `false`
- `NodeVersionPresent`: `false`, `ExpectedNodeVersionMatch`: `true`

## 5. Retained Reviewer Limitations

1. Exact live output isolation is accepted only through the reviewed wrapper; the underlying pipeline accepts caller-supplied roots.
2. New F11 regression does not independently demonstrate rejection of an actual filesystem junction.
3. Windows user-space path validation is not a hostile-local-administrator security boundary.
4. Evidence publication does not guarantee crash-atomic or two-file transactional atomicity.
