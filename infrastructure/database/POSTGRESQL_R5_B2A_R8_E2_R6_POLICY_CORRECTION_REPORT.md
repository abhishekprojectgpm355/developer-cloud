# PostgreSQL R5-B2A-R8-E2-R6 Policy Correction Report

**Checkpoint:** Sprint `0.2.4.9 — R5-B2A-R8-E2-R6: Minimal Exact Source-Mapping Policy Correction and Offline SLSA Acceptance`  
**Status:** `R5-B2A-R8-E2-R6 OFFLINE SLSA ACCEPTANCE COMPLETE — INDEPENDENT REVIEW PENDING`

## 1. Versioned Scripts Created (Offline-Only)

- [run-gate2-attestation-r8e2-r6.ps1](file:///C:/Users/er.dev/.gemini/antigravity/brain/0ba65920-b36a-4ade-b121-9d8ee646c67c/scratch/run-gate2-attestation-r8e2-r6.ps1): `9,652` bytes, `SHA256=3AA5069FDDA721F431836C8F8282746EEA525653927E11218C54445C341525D9`
- [test-r8e2-policy-r6.ps1](file:///C:/Users/er.dev/.gemini/antigravity/brain/0ba65920-b36a-4ade-b121-9d8ee646c67c/scratch/test-r8e2-policy-r6.ps1): `9,572` bytes, `SHA256=F85784643474A882F04B8978BE1D1599A1AFCEA6D30AA324E66D17DE175E5FC7`

Original `Test-SlsaSourceMappingPolicy` in `run-gate2-attestation-r8e1-r1.ps1` was preserved untouched.

## 2. Exact Policy Difference (`Test-SlsaSourceMappingPolicyR8E6`)

1. **Preserved Branch (`LEGACY_FLAT`):** If `configSource.uri -ceq 'https://github.com/nodejs/docker-node'`, delegates to frozen `Test-SlsaSourceMappingPolicy`.
2. **Added Branch (`BUILDKIT_COMPOSITE`):**
   - Requires `predicate.buildType -ceq 'https://mobyproject.org/buildkit@v1'`.
   - Requires `configSource.uri` scalar string, length `99`, exact `-ceq 'https://github.com/nodejs/docker-node.git#1274f3ee37d4d0e59d308ea25b83d9e21e4db862:24/bookworm-slim'`, SHA-256 `1c58b19296d3fc4fb5b2f5bd016a14aaeafb20571ed2ddd2fc632cc1f101664c`.
   - Requires `configSource.entryPoint` scalar string `-ceq 'Dockerfile'`.
   - Rejects conflicting `configSource.digest` if present.
   - Requires **unambiguous** order-independent corroborating material in `predicate.materials` (`Count -eq 1`) with `uri -ceq 'https://github.com/nodejs/docker-node.git#1274f3ee37d4d0e59d308ea25b83d9e21e4db862'` (length `82`, SHA-256 `55c3745231c50f479264e0f16f99b5dce311153e2fe1180d1448fec0ed0fa8cb`) and `digest.sha1 -ceq '1274f3ee37d4d0e59d308ea25b83d9e21e4db862'`.
   - Inspects `NODE_VERSION` across `parameters.NODE_VERSION`, `parameters.args.NODE_VERSION`, and `parameters.args.'build-arg:NODE_VERSION'`; reports `ABSENT` when omitted, or `VERIFIED` only when exact scalar `'24.22.3'`.
