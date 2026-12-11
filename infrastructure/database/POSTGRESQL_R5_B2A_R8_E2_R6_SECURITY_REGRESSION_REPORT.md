# PostgreSQL R5-B2A-R8-E2-R6 Security Regression Report

**Checkpoint:** Sprint `0.2.4.9 — R5-B2A-R8-E2-R6`  
**Status:** `ALL 9 OFFLINE SUITES PASSED (125/125 PASS)`

## 1. AST Validation & Sequential Suite Results

- `run-gate2-attestation-r8e2-r6.ps1`: `AST_OK` (`9,652` B, `3AA5069F...`)
- `test-r8e2-policy-r6.ps1`: `AST_OK` (`9,572` B, `F8578464...`)

| Suite | Script | Start (UTC) | End (UTC) | Exit Code | Result |
| --- | --- | --- | --- | ---: | --- |
| `POLICY-R6` | `test-r8e2-policy-r6.ps1` | `2026-11-30T01:19:49Z` | `2026-11-30T01:19:50Z` | `0` | `22/22 PASS` |
| `DIAG-R3` | `test-r8e2-diagnostic-security-r3.ps1` | `2026-11-30T01:19:50Z` | `2026-11-30T01:19:51Z` | `0` | `8/8 PASS` |
| `E1-R1` | `test-r8e1-security-closure-r1.ps1` | `2026-11-30T01:19:51Z` | `2026-11-30T01:19:53Z` | `0` | `12/12 PASS` |
| `E1` | `test-r8e1-security-closure.ps1` | `2026-11-30T01:19:53Z` | `2026-11-30T01:19:56Z` | `0` | `20/20 PASS` |
| `BIN` | `test-bin-pipeline.ps1` | `2026-11-30T01:19:56Z` | `2026-11-30T01:19:57Z` | `0` | `14/14 PASS` |
| `RED` | `test-redirect-security.ps1` | `2026-11-30T01:19:57Z` | `2026-11-30T01:19:58Z` | `0` | `16/16 PASS` |
| `EXT` | `test-attestation-extended.ps1` | `2026-11-30T01:19:58Z` | `2026-11-30T01:20:01Z` | `0` | `15/15 PASS` |
| `HTTP` | `test-http-client.ps1` | `2026-11-30T01:20:01Z` | `2026-11-30T01:20:01Z` | `0` | `6/6 PASS` |
| `ATT-REVALIDATED` | `test-att-revalidated.ps1` | `2026-11-30T01:20:01Z` | `2026-11-30T01:20:02Z` | `0` | `12/12 PASS` |
| **Total** | **9 Suites** | — | — | `0` | **`125/125 PASS`** |
