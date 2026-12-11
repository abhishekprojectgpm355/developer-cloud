# PostgreSQL R5-B2A-R8-E2-R5 Provenance Schema Report

**Checkpoint:** Sprint `0.2.4.9 — R5-B2A-R8-E2-R5: Offline Quarantined Provenance Schema Analysis`  
**Status:** `R5-B2A-R8-E2-R5 SOURCE IDENTITY ESTABLISHED — POLICY CORRECTION APPROVAL PENDING`

## 1. Verified Input Artifacts (Offline)

- `POSTGRESQL_CONTAINER_SECURITY_REVIEW_BUNDLE_R5_B2A_R8_E2_R4.txt`: `10,331` B, `SHA256=B90EEB6644F1D461BEF240F3DA4551803DA368BAED16530258BE97886EFC3FE2`
- `r5-b2a-node-slsa-diagnostic.json`: `1,956` B, `SHA256=6A4907665BE0BD51E370BA90C40E461BE7D9C35E07C22CDA2B730EF493E954AD`
- `task-2823.log`: `583` B, `SHA256=13F2DA12D037CD4EA1E190C27F800EDD983BFB930DFFA6C48E7077AC2C5FA1B5`
- Raw Quarantine File (`D:\developer-cloud\infrastructure\security\reports\r5-b2a-r8-e2-r3-quarantine\r5-b2a-node-slsa-provenance.quarantined.json`): `26,356` B, `SHA256=d61feef31abd94342b3242c3337a880147ba62d638c67c101fd5bb4752d06c82` (no reparse points).

## 2. Offline Revalidation Results

- `Invoke-AttestationByteVerification` (frozen `attestation-validator.ps1`): **PASS** (`26,356` B, `sha256:d61feef31abd94342b3242c3337a880147ba62d638c67c101fd5bb4752d06c82`, strict UTF-8, JSON, `_type=https://in-toto.io/Statement/v0.1`, `predicateType=https://slsa.dev/provenance/v0.2`, `subject=sha256:e0e989b967dacc279681ed81774b2ce9eeebbb0efb8e0c427573235bebf1eda1`).
- `Test-SlsaSourceMappingPolicy`: **REJECTED (expected)** (`SLSA configSource.uri rejected by strict identity policy`).

## 3. Exact Schema Field Analysis

| Schema Path | Present | Type | Length | SHA-256 | Match / Structural Classification |
| --- | --- | --- | ---: | --- | --- |
| `predicate.buildType` | `True` | `String` | — | — | Exact `https://mobyproject.org/buildkit@v1` |
| `predicate.buildConfig` | `True` | `Object` | — | — | Keys: `digestMapping, llbDefinition` |
| `predicate.invocation.configSource.uri` | `True` | `String` | `99` | `1c58b19296d3fc4fb5b2f5bd016a14aaeafb20571ed2ddd2fc632cc1f101664c` | **EXACT MATCH** to approved composite constant `https://github.com/nodejs/docker-node.git#1274f3ee37d4d0e59d308ea25b83d9e21e4db862:24/bookworm-slim` |
| `predicate.invocation.configSource.digest` | `False` | `N/A` | `0` | `N/A` | Absent (revision is encoded in `configSource.uri` fragment) |
| `predicate.invocation.configSource.entryPoint` | `True` | `String` | `10` | `dd2c0eb6ea5cfc6c4bd4eac30934e2d5746747af48fef6da689e85b752f39557` | **EXACT MATCH** to approved constant `Dockerfile` (relative to `24/bookworm-slim`) |
| `predicate.invocation.parameters` | `True` | `Object` | — | — | Keys: `args, frontend, secrets`; `NODE_VERSION` **ABSENT** |
| `predicate.invocation.parameters.args` | `True` | `Object` | — | — | Keys: `build-arg:BUILDKIT_DOCKERFILE_CHECK, build-arg:BUILDKIT_SYNTAX, cmdline, context:debian:bookworm-slim, frontend.caps, source`; `NODE_VERSION` **ABSENT** |
| `predicate.materials[0..3]` | `True` | `Object` | `110–201` | various | `REDACTED_UNKNOWN` (`digest` key `sha256`, `Sha1Match=False`) |
| `predicate.materials[4]` | `True` | `Object` | `82` | `55c3745231c50f479264e0f16f99b5dce311153e2fe1180d1448fec0ed0fa8cb` | **EXACT MATCH** to `https://github.com/nodejs/docker-node.git#1274f3ee37d4d0e59d308ea25b83d9e21e4db862` with `digest.sha1 = 1274f3ee37d4d0e59d308ea25b83d9e21e4db862` |

## 4. URI Fragment Determination

The `configSource.uri` fragment (`#1274f3ee37d4d0e59d308ea25b83d9e21e4db862:24/bookworm-slim`) contains a **combination of immutable Git commit (`1274f3ee37d4d0e59d308ea25b83d9e21e4db862`) and build context directory (`24/bookworm-slim`)**, separated by `:`, which matches Docker Buildx (`mobyproject.org/buildkit@v1`) provenance schema.
