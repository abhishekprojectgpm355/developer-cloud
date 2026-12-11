# PostgreSQL R5-B2A-R8-E2-R5 Policy Proposal (Design Only)

**Checkpoint:** Sprint `0.2.4.9 — R5-B2A-R8-E2-R5`  
**Status:** `DESIGN ONLY — NOT IMPLEMENTED OR EXECUTED`

## 1. Root Cause of Policy Mismatch

`Test-SlsaSourceMappingPolicy` in `run-gate2-attestation-r8e1-r1.ps1` assumed a flat SLSA v0.2 layout (`configSource.uri = https://github.com/nodejs/docker-node`, `configSource.digest.sha1 = 1274f3ee...`, `configSource.entryPoint = 24/bookworm-slim`). Actual Docker Buildx (`https://mobyproject.org/buildkit@v1`) SLSA v0.2 provenance encodes:
- `configSource.uri` = `https://github.com/nodejs/docker-node.git#1274f3ee37d4d0e59d308ea25b83d9e21e4db862:24/bookworm-slim`
- `configSource.digest` = absent
- `configSource.entryPoint` = `Dockerfile`

## 2. Smallest Exact Policy Correction

Keep all existing strict checks, and support **only** the two explicitly enumerated exact representations (no wildcard, substring, arbitrary normalization, or unverified fragment acceptance):

1. **Approved Composite BuildKit Representation:**
   - `$expectedCompositeUri = "${ExpectedRepoUrl}.git#${ExpectedCommit}:${ExpectedDirectory}"`
   - Require `$cs.uri -ceq $expectedCompositeUri`
   - Require `$cs.entryPoint -ceq 'Dockerfile'`
   - Require `predicate.buildType -ceq 'https://mobyproject.org/buildkit@v1'`
   - Require no conflicting `configSource.digest.sha1` (if present, must `-ceq $ExpectedCommit`).
   - Optionally corroborate `predicate.materials` contains an entry with `uri -ceq "${ExpectedRepoUrl}.git#${ExpectedCommit}"` and `digest.sha1 -ceq $ExpectedCommit`.
2. **Optional `NODE_VERSION`:** If `NODE_VERSION` is present in `parameters` or `parameters.args`, it must `-ceq $ExpectedNodeVersion`; if absent, report `NodeVersionStatus = 'ABSENT'`.

## 3. Proposed Synthetic Test Cases (Positive & Negative)

1. **Positive:** Exact observed legitimate representation (`https://github.com/nodejs/docker-node.git#1274f3ee37d4d0e59d308ea25b83d9e21e4db862:24/bookworm-slim` + `entryPoint='Dockerfile'` + `buildType='https://mobyproject.org/buildkit@v1'`) -> ACCEPTED (`NodeVersionStatus='ABSENT'`).
2. **Wrong repository:** `https://github.com/other/docker-node.git#1274f3ee...:24/bookworm-slim` -> REJECTED.
3. **Wrong commit:** `https://github.com/nodejs/docker-node.git#0000000000000000000000000000000000000000:24/bookworm-slim` -> REJECTED.
4. **Wrong directory:** `https://github.com/nodejs/docker-node.git#1274f3ee...:24/alpine` -> REJECTED.
5. **Wrong Dockerfile entry point:** `Dockerfile.evil` or `../Dockerfile` -> REJECTED.
6. **Extra fragment components:** `...#1274f3ee...:24/bookworm-slim:extra` -> REJECTED.
7. **Ambiguous separators:** `...#1274f3ee.../24/bookworm-slim` or `;` -> REJECTED.
8. **Encoded traversal:** `...#1274f3ee...:24%2F..%2Fbookworm-slim` -> REJECTED.
9. **Nonstandard port:** `https://github.com:8443/nodejs/docker-node.git#1274f3ee...:24/bookworm-slim` -> REJECTED.
10. **Userinfo and query parameters:** `https://user@github.com/...` or `...?foo=bar#...` -> REJECTED.
11. **Conflicting source identity fields:** Composite URI matches, but `configSource.digest.sha1` has a different commit -> REJECTED.
12. **Missing mandatory source identity:** Missing `configSource.uri` or `entryPoint` -> REJECTED.
13. **Absent vs mismatched `NODE_VERSION`:** Absent -> `NodeVersionStatus='ABSENT'` (accepted); `24.99.0` -> REJECTED.
