# PostgreSQL R5-B2A-R8-E2-R1 Source Mapping Diagnostic Report

**Status:** `R5-B2A-R8-E2-R1 DIAGNOSTIC REVIEW READY — IMPLEMENTATION APPROVAL PENDING`  
**Checkpoint:** Sprint `0.2.4.9 — R5-B2A-R8-E2-R1: Read-Only Source Mapping Failure Investigation`  
**Authoritative Previous Bundle Verified:** `POSTGRESQL_CONTAINER_SECURITY_REVIEW_BUNDLE_R5_B2A_R8_E2.txt` (`11,968` bytes, `SHA256=BCF1A2EC6E0716A049A1DC5236117FD998529AD1E97B3553B1705B396EAA526B`)  
**Frozen Scripts Verified:** `11/11` unchanged.

## 1. Evidence Availability Finding

`ACTUAL_CONFIG_SOURCE_URI_UNAVAILABLE`

### Why the Rejected URI Was Never Captured
1. In [run-gate2-attestation-r8e1-r1.ps1](file:///C:/Users/er.dev/.gemini/antigravity/brain/0ba65920-b36a-4ade-b121-9d8ee646c67c/scratch/run-gate2-attestation-r8e1-r1.ps1#L96-L100), `Test-SlsaSourceMappingPolicy` extracts `$uri = [string]$cs.uri` and checks:
   ```powershell
   if ([string]::IsNullOrWhiteSpace($uri) -or ($uri -cne $ExpectedRepoUrl)) {
     throw "SLSA configSource.uri rejected by strict identity policy"
   }
   ```
   The thrown exception is a static string that does not include the observed `$uri` value.
2. [task-2639.log](file:///C:/Users/er.dev/.gemini/antigravity/brain/0ba65920-b36a-4ade-b121-9d8ee646c67c/.system_generated/tasks/task-2639.log) records only `START_UTC=2026-11-29T17:02:02.9309519Z` followed by that static exception at line 99.
3. Because `Test-SlsaSourceMappingPolicy` executes on line 180 of `Invoke-AttestationPipelineR8E1` **before** `[System.IO.File]::WriteAllBytes($outPath, $rawBytes)` on line 183, the SLSA JSON file (`r5-b2a-node-slsa-provenance.json`) was never written to `D:\developer-cloud\infrastructure\security\reports\r5-b2a-r8-e2-attestations` (`Exists=True | ItemCount=0`).
4. Per the R5-B2A-R8-E2-R1 boundary, no new network request was made to recover the value, and no value was guessed or reconstructed.

## 2. What Passed Before Rejection in `task-2639`

Based on the sequential control flow in `Invoke-LiveGate2AttestationR8E1` (lines 205–256) and `Invoke-AttestationPipelineR8E1` (lines 130–203) of [run-gate2-attestation-r8e1-r1.ps1](file:///C:/Users/er.dev/.gemini/antigravity/brain/0ba65920-b36a-4ade-b121-9d8ee646c67c/scratch/run-gate2-attestation-r8e1-r1.ps1):

1. Offline/live guard and immutable scope parameter validation passed (lines 217–229).
2. `docker buildx imagetools inspect` verified the index digest (`sha256:873f586f...`), platform digest (`sha256:e0e989b9...`), config digest (`sha256:bf02aa31...`), attestation manifest digest (`sha256:bbd1de49...`), and both SLSA and SPDX descriptors (lines 231–253).
3. `Assert-SafeOutputDirectory` created `D:\developer-cloud\infrastructure\security\reports\r5-b2a-r8-e2-attestations` (line 154).
4. `Get-RegistryPullTokenBounded` succeeded (line 159).
5. `Invoke-RegistryBlobGetBytes` retrieved the first descriptor (`SLSA`, `26,356` bytes, `sha256:d61feef31abd94342b3242c3337a880147ba62d638c67c101fd5bb4752d06c82`) over the approved redirect host `production.cloudfront.docker.com` (line 174).
6. `Invoke-AttestationByteVerification` verified exact byte size, SHA-256 digest, UTF-8 decoding, JSON parsing, subject digest (`sha256:e0e989b9...`), and `predicateType` (`https://slsa.dev/provenance/v0.2`) (line 177).
7. `Test-SlsaSourceMappingPolicy` verified `predicate` and `predicate.invocation.configSource` were non-null (lines 91–95), and then rejected `$cs.uri` at line 98–99 (`$uri -cne 'https://github.com/nodejs/docker-node'`).

## 3. Preservation Snapshot (Read-Only)

- **Output Directory:** `D:\developer-cloud\infrastructure\security\reports\r5-b2a-r8-e2-attestations` (`Exists=True`, `ItemCount=0`).
- **Protected Configs:**
  - `d:\developer-cloud\.env`: `853` bytes, `SHA256=0859AF32DEE14929D8056CDC6DD650F78AACF926E840959CEC0131E168ED8881`
  - `d:\developer-cloud\infrastructure\database\config\pg_hba.conf`: `909` bytes, `SHA256=98C8B1885C7B43DDE6DB0D1A64653387C578ADB30667BED67D0A8CA1EDA8C486`
  - `d:\developer-cloud\infrastructure\database\config\postgresql.conf`: `934` bytes, `SHA256=AD9E1A07B4EA0745741CA3012518323039768FE173CBDA07989A5B039E8CF9DD`
- **Main Container (`developer-cloud-postgres-1`):** `9949ec321b2e5d6d88bea6f46e1ed8a78b68169695d7816b3af22144c0a2ab56`, `postgres:17-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7`, `StartedAt=2026-11-30T00:40:14.7489849Z` (after server restart at `2026-11-30T00:41:54Z`), `RestartCount=0`, `Health=healthy`.
- **Docker Inventory:** `Containers=4 Volumes=4 Networks=4 Images=2`.
