# PostgreSQL R5-B2A-R8-C Redirect Security Test Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-B2A-R8-C` / `R5-B2A-R8-C-R1` | **Date (UTC):** `2026-11-29`  
**Suite:** `test-redirect-security.ps1` — **16/16 PASS**

| Control | Test Case | Result |
| --- | --- | --- |
| `RED-01` | Valid exact allowlisted HTTPS destination succeeds (`RegReq=1`, `CdnReq=1`) | ✅ PASS |
| `RED-02` | Empty allowlist rejects redirect before CDN (`CdnReq=0`) | ✅ PASS |
| `RED-03` | Unapproved hostname rejected | ✅ PASS |
| `RED-04` | Lookalike hostname and arbitrary subdomain rejected | ✅ PASS |
| `RED-05` | HTTP downgrade rejected | ✅ PASS |
| `RED-06` | Non-443 port (`8443`) rejected | ✅ PASS |
| `RED-07` | URI userinfo (`user@...`) rejected | ✅ PASS |
| `RED-08` | IP-literal destination (`127.0.0.1`) rejected | ✅ PASS |
| `RED-09` | Relative redirect resolved then validated (`https://registry-1.docker.io/v2/other/blob`) | ✅ PASS |
| `RED-10` | Missing `Location` rejected | ✅ PASS |
| `RED-11` | Second redirect rejected without third request (`CdnReq=1`) | ✅ PASS |
| `RED-12` | Redirect loop back to original URI rejected | ✅ PASS |
| `RED-13` | CDN request contains no Bearer credentials (`Auth=NONE`, `Cookie=False`) | ✅ PASS |
| `RED-14` | Invalid initial registry host rejected before request (`Req=0`) | ✅ PASS |
| `RED-15` | Invalid initial scheme, port, path, and digest all rejected before request | ✅ PASS |
| `RED-16` | Invalid/null injected handler fails closed without real-network fallback | ✅ PASS |

- **Note:** Production redirect allowlist remains empty (`@()`); actual production CDN hostname remains an `EVIDENCE GAP` pending approved discovery.
