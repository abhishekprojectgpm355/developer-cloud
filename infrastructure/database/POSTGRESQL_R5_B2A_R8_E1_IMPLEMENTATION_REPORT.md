# PostgreSQL R5-B2A-R8-E1 Implementation Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-B2A-R8-E1: Restricted Attestation Retrieval Preparation and Offline Security Closure` | **Date (UTC):** `2026-11-29`

---

## 1. Versioned R8-E1 Scripts Created (Existing Frozen Scripts Unchanged)

- **`run-gate2-attestation-r8e1.ps1`** (`9,264` B, `SHA256=7CC0A7519481FD446E901FD4D8B30FC1E48ED3F2544B57B012E701C361197072`, `AST_Errors=0`)
  - Reuses `http-client-init.ps1`, `attestation-validator.ps1`, and `discover-redirect-hosts.ps1` (`Get-RegistryPullTokenBounded`, `Invoke-RegistryBlobGetBytes`, `Invoke-AttestationByteVerification`) without modifying any frozen R8-C or R8-D script.
  - Locks immutable production scope (`docker.io/library/node`, `linux/amd64`, index `sha256:873f586f...`, platform `sha256:e0e989b9...`, config `sha256:bf02aa31...`, attestation manifest `sha256:bbd1de49...`, SLSA `sha256:d61feef3...` `26,356` B, SPDX `sha256:1634ed2d...` `2,573,092` B, `application/vnd.in-toto+json`).
  - Passes explicit per-invocation redirect allowlist `@('production.cloudfront.docker.com')` without globally modifying `http-client-init.ps1`.
  - Includes an **offline invocation guard** (`-AllowLiveExecution` switch required; fails closed otherwise) and rejects any non-production repository, platform, digest, or allowlist expansion (`E1-20`).
- **`mock-http-handler-r8e1.ps1`** (`2,984` B, `SHA256=757E08CB5B0272C974870511ECED912D4E52079BE2051EB657EAE35F94109D97`, `AST_Errors=0`)
  - C# 5 compatible `TrackingDisposeStream` and `TrackingHttpContent` (omitting `Content-Length` to exercise bounded stream overflow/underflow branches directly).
- **`test-r8e1-security-closure.ps1`** (`20,226` B, `SHA256=747241FEF918BC7DD07EC9CCD4B3F712BA55407FDDAE64985582B6AB0D7121B0`, `AST_Errors=0`)

## 2. Proposed Exact R8-E2 Live Invocation (Not Executed in R8-E1)

```powershell
. 'C:\Users\er.dev\.gemini\antigravity\brain\0ba65920-b36a-4ade-b121-9d8ee646c67c\scratch\run-gate2-attestation-r8e1.ps1'
Invoke-LiveGate2AttestationR8E1 -OutDir 'd:\developer-cloud\infrastructure\security\reports' -AllowLiveExecution
```
