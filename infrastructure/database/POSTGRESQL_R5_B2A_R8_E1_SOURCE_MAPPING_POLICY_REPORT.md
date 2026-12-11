# PostgreSQL R5-B2A-R8-E1 Source Mapping Policy Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-B2A-R8-E1` | **Date (UTC):** `2026-11-29`

---

## 1. SLSA v0.2 Upstream Source Mapping Policy (`Test-SlsaSourceMappingPolicy`)

- **Expected Upstream Repository:** `https://github.com/nodejs/docker-node` (`predicate.invocation.configSource.uri`)
- **Expected Immutable Commit:** `1274f3ee37d4d0e59d308ea25b83d9e21e4db862` (`predicate.invocation.configSource.digest.sha1`)
- **Expected Directory:** `24/bookworm-slim` (`predicate.invocation.configSource.entryPoint`)
- **Expected Node Version:** `24.22.3` (`predicate.invocation.parameters.NODE_VERSION`, if present)

## 2. Offline Verification & Live Gap

- Tested offline with synthetic SLSA v0.2 schema-compatible fixtures in `E1-15` (mismatch rejected) and `E1-19` (valid match accepted).
- **Retained Limitation:** Because live attestation download is not authorized in R8-E1, the exact field structure of the live `node:24.22.3-bookworm-slim` SLSA statement (`sha256:d61feef3...`) has not yet been inspected; R8-E2 must validate `Test-SlsaSourceMappingPolicy` against the actual downloaded SLSA statement.
