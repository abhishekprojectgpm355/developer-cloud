# PostgreSQL R5-B2A-R8-E2 Source Mapping Report

**Status:** `HOLD — FAILED AT SLSA configSource.uri POLICY CHECK`  
**Checkpoint:** Sprint `0.2.4.9 — R5-B2A-R8-E2`

## 1. Policy Enforced by Frozen Script

In `Test-SlsaSourceMappingPolicy` ([run-gate2-attestation-r8e1-r1.ps1](file:///C:/Users/er.dev/.gemini/antigravity/brain/0ba65920-b36a-4ade-b121-9d8ee646c67c/scratch/run-gate2-attestation-r8e1-r1.ps1#L83-L125)):

- **Expected `configSource.uri`:** `https://github.com/nodejs/docker-node` (exact case-sensitive `-cne` comparison on line 98).
- **Expected `configSource.digest.sha1`:** `1274f3ee37d4d0e59d308ea25b83d9e21e4db862` (line 101).
- **Expected `configSource.entryPoint`:** `24/bookworm-slim` (line 105).
- **Optional `parameters.NODE_VERSION`:** `24.22.3` if present, otherwise `ABSENT` (lines 109–118).

## 2. Live Execution Outcome

- **Failure Point:** Line 99 (`throw "SLSA configSource.uri rejected by strict identity policy"`).
- **Observed Result:** The live SLSA statement's `predicate.invocation.configSource.uri` did not strictly equal `'https://github.com/nodejs/docker-node'` (or was empty/whitespace), causing immediate rejection before `digest.sha1`, `entryPoint`, or `NODE_VERSION` were evaluated and before any JSON file was written to disk.
- **Note:** Because the live execution stopped immediately on line 99 and no retry or ad-hoc live registry fetch was authorized after failure, the exact live `configSource.uri` string is not recorded in `task-2639` output (the frozen validator intentionally throws a static message without echoing untrusted remote strings).
