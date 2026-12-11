# PostgreSQL R5-B2A-R8-E1-R1 Security Regression Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-B2A-R8-E1-R1` | **Date (UTC):** `2026-11-29`  
**Execution:** Sequential offline runs (`task-2599`, `exit 0`, zero network requests)

---

## 1. Suite Summary

| Suite | Script | Controls | Result |
| --- | --- | --- | --- |
| `E1-R1` | `test-r8e1-security-closure-r1.ps1` | `F01`, `F02`, `F03`, `OUT-*` (`12` targeted subcases) | **12/12 PASS** |
| `E1` | `test-r8e1-security-closure.ps1` | `E1-01`..`E1-20` | **20/20 PASS** |
| `BIN` | `test-bin-pipeline.ps1` | `BIN-01`..`BIN-14` | **14/14 PASS** |
| `RED` | `test-redirect-security.ps1` | `RED-01`..`RED-16` | **16/16 PASS** |
| `EXT` | `test-attestation-extended.ps1` | `EXT-01`..`EXT-15` | **15/15 PASS** |
| `HTTP` | `test-http-client.ps1` | `HTTP-01`..`HTTP-06` | **6/6 PASS** |
| `ATT` | `test-att-revalidated.ps1` | `ATT-01`..`ATT-12` | **12/12 PASS** |

## 2. Targeted `E1-R1` Subcase Results (`12/12 PASS`)

- `F01-VALID`: Exact repo, commit, directory (`24/bookworm-slim`), `NodeVersionStatus=VERIFIED` — PASS
- `F01-NODEVER-ABSENT`: Absent `NODE_VERSION` distinguished (`NodeVersionStatus=ABSENT`) — PASS
- `F01-NEGATIVES`: Repo suffix/unrelated, dir suffix/traversal, wrong commit, wrong Node version all rejected without leaking untrusted values — PASS
- `F02-NO-AUTH`: Direct pipeline without auth rejected — PASS
- `F02-PARTIAL`: Partial handler injection rejected — PASS
- `F02-AMBIGUOUS`: Ambiguous live + mock invocation rejected — PASS
- `F03-CANARY`: Fresh mocks (`OkReg=1`, `OkCdn=1`, `FailReg=1`, `FailCdn=0`), exact rejection, zero canary leak across 6 streams — PASS
- `OUT-VALID`: Full synthetic orchestration completed (`CompleteSuccess=True`, `2` files written) — PASS
- `OUT-OVERWRITE`: Existing output file overwrite rejected — PASS
- `OUT-CONTAINMENT`: Outside-root output directory rejected — PASS
- `OUT-PARTIAL`: Second descriptor failure throws cleanly — PASS
- `OUT-PARTIAL-PRESERVED`: First descriptor evidence preserved on second descriptor failure — PASS
