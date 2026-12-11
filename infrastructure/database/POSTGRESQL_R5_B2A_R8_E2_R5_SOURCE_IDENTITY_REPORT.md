# PostgreSQL R5-B2A-R8-E2-R5 Source Identity Report

**Checkpoint:** Sprint `0.2.4.9 — R5-B2A-R8-E2-R5`  
**Final Status:** `R5-B2A-R8-E2-R5 SOURCE IDENTITY ESTABLISHED — POLICY CORRECTION APPROVAL PENDING`

## 1. Independent Source Identity Conclusions

| Dimension | Classification | Evidence Establishing Conclusion |
| --- | --- | --- |
| **Repository identity** | `VERIFIED_STRUCTURED_REPRESENTATION` | `predicate.invocation.configSource.uri` matches `https://github.com/nodejs/docker-node.git#1274f3ee37d4d0e59d308ea25b83d9e21e4db862:24/bookworm-slim` (`SHA256=1c58b192...`), corroborated by `predicate.materials[4].uri` (`https://github.com/nodejs/docker-node.git#1274f3ee37d4d0e59d308ea25b83d9e21e4db862`). |
| **Immutable source revision** | `VERIFIED_STRUCTURED_REPRESENTATION` | Exact 40-hex commit `1274f3ee37d4d0e59d308ea25b83d9e21e4db862` in `configSource.uri` fragment (`#<commit>:<dir>`) and `predicate.materials[4].digest.sha1`. (`configSource.digest` is absent in BuildKit v1 SLSA v0.2). |
| **Build context directory** | `VERIFIED_STRUCTURED_REPRESENTATION` | Exact directory `24/bookworm-slim` in `configSource.uri` fragment (`#<commit>:<dir>`). |
| **Dockerfile entry point** | `VERIFIED_EXACT` | `predicate.invocation.configSource.entryPoint` is exact `Dockerfile` (`Len=10`, `SHA256=dd2c0eb6...`), resolved relative to build context `24/bookworm-slim`. |
| **Node version evidence** | `ABSENT` | `NODE_VERSION` is not present in `predicate.invocation.parameters` or `predicate.invocation.parameters.args`. Not claimed verified from SLSA provenance. |
| **Publisher signature** | `UNVERIFIED` | `EXCEPTION ACCEPTED — PUBLISHER SIGNATURE UNVERIFIED`. |

## 2. Retained Baseline Status

- Accepted PostgreSQL progress: `18/21 (85.7%)`
- Security matrix: `45 PASS / 4 EVIDENCE GAP / 1 FAIL`
- Production deployment: `NO-GO`
