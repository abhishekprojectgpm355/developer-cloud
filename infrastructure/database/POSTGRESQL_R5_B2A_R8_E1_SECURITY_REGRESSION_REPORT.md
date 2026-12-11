# PostgreSQL R5-B2A-R8-E1 Security Regression Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-B2A-R8-E1` | **Date (UTC):** `2026-11-29`  
**Total Executed:** **`83/83 PASS`** (`E1`: `20/20`, `BIN`: `14/14`, `RED`: `16/16`, `EXT`: `15/15`, `HTTP`: `6/6`, `ATT`: `12/12`)

---

## 1. `E1-01`..`E1-20` Results (`test-r8e1-security-closure.ps1`, `20/20 PASS`)

| Control | Description | Result |
| --- | --- | --- |
| `E1-01` | Exact `production.cloudfront.docker.com` accepted with 1 CDN hop | ✅ PASS |
| `E1-02` | Lookalike, subdomain, suffix, and trailing-dot variants rejected (`Disallowed redirect destination host`) | ✅ PASS |
| `E1-03` | Invalid scheme, port, userinfo, fragment, and IP literal rejected with exact reasons | ✅ PASS |
| `E1-04` | Redirect loop and second CDN hop rejected | ✅ PASS |
| `E1-05` | Registry saw `Bearer`; CDN saw `NONE` | ✅ PASS |
| `E1-06` | Token endpoint rejects redirects (`HTTP 307`), userinfo, fragments, unexpected scope | ✅ PASS |
| `E1-07` | Oversized token response (`> 65536` B) and empty token rejected | ✅ PASS |
| `E1-08` | Direct registry response preserves `System.Byte[]` (`465` B) | ✅ PASS |
| `E1-09` | CDN response preserves `System.Byte[]` (`465` B) | ✅ PASS |
| `E1-10` | Streaming overflow with absent `Content-Length` reaches stream-size enforcement (`read=14 exceeds expected=10`) | ✅ PASS |
| `E1-11` | Streaming underflow with absent `Content-Length` reaches final byte-length check (`read=6 expected=10`) | ✅ PASS |
| `E1-12` | Same-length modified content rejected by SHA-256 validation | ✅ PASS |
| `E1-13` | Large synthetic SPDX statement (`2,200,274` B) parsed successfully | ✅ PASS |
| `E1-14` | Incorrect predicate type and subject binding rejected | ✅ PASS |
| `E1-15` | Synthetic source-mapping mismatch rejected (`SLSA configSource.uri mismatch`) | ✅ PASS |
| `E1-16` | All PowerShell streams captured; synthetic Bearer and signed-query canaries absent | ✅ PASS |
| `E1-17` | Streams, `HttpContent`, and `InMemoryMockHandler` disposed on both success and failure | ✅ PASS |
| `E1-18` | Cooperative cancellation fails closed (`A task was canceled.`) without claiming hard wall-clock deadline | ✅ PASS |
| `E1-19` | Complete offline orchestration for both synthetic descriptor roles (`Tok=1`, `Reg=2`, `Cdn=2`) | ✅ PASS |
| `E1-20` | Unexpected repository, digest, allowlist expansion, or missing `-AllowLiveExecution` rejected offline | ✅ PASS |
