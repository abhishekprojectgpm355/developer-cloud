# PostgreSQL R5-B2A-R8-C Integrated Pipeline Test Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-B2A-R8-C` / `R5-B2A-R8-C-R1` | **Date (UTC):** `2026-11-29`  
**Results:** `BIN`: **14/14 PASS** | `EXT`: **15/15 PASS** | `HTTP`: **6/6 PASS** | `ATT` (revalidated): **12/12 PASS**

---

## 1. `BIN-01`..`BIN-14` (`test-bin-pipeline.ps1`, 14/14 PASS)

- `BIN-01`: Direct HTTP success returns `System.Byte[]` (`248` B, `ReqCount=1`) — PASS
- `BIN-02`: Redirect success returns `System.Byte[]` (`242` B, `RegReq=1`, `CdnReq=1`) — PASS
- `BIN-03`: Multi-byte response preserved as `Byte[]` — PASS
- `BIN-04`: Single-byte response preserved as `System.Byte[]` (`0x7B`) — PASS
- `BIN-05`: Empty response rejected at retrieval (`size=0`) and validator (`Byte[]` len `0`) — PASS
- `BIN-06`: All `248` bytes identical across boundary — PASS
- `BIN-07`: Zero success-stream contamination — PASS
- `BIN-08`: HTTP `404` failed closed — PASS
- `BIN-09`: Registry saw `Bearer`; CDN saw `NONE` — PASS
- `BIN-10`: `http://` scheme and unapproved host rejected before CDN (`CdnReq=0`) — PASS
- `BIN-11`: Complete SLSA pipeline passed — PASS
- `BIN-12`: Complete SPDX pipeline passed — PASS
- `BIN-13`: Modified bytes failed descriptor SHA-256 verification — PASS
- `BIN-14`: Incorrect subject digest failed subject verification — PASS

## 2. `EXT-01`..`EXT-15` (`test-attestation-extended.ps1`, 15/15 PASS)

- `EXT-01`: Large SPDX-shaped statement (`2,200,255` B) parsed & verified — PASS
- `EXT-02`: Oversized descriptor (`8,388,609` B > `8 MiB`) rejected before retrieval — PASS
- `EXT-03`: Oversized response body rejected — PASS
- `EXT-04`: Truncated response body rejected — PASS
- `EXT-05`: Incorrect `Content-Length` rejected — PASS
- `EXT-06`: Missing `Content-Length` read cleanly (`10` B) — PASS
- `EXT-07`: Unsupported `_type` rejected — PASS
- `EXT-08`: Primitive/array `predicate` rejected — PASS
- `EXT-09`: Missing/empty `subject.name` rejected — PASS
- `EXT-10`: Non-array `subject` rejected — PASS
- `EXT-11`: Negative descriptor size rejected — PASS
- `EXT-12`: Malformed expected subject digest rejected — PASS
- `EXT-13`: Excessive nesting (`150` brackets, `RecursionLimit`) rejected — PASS
- `EXT-14`: Body-read timeout/cancellation fails closed (`A task was canceled.`) — PASS
- `EXT-15`: Handlers disposed on both success and failure — PASS

## 3. Revalidated `HTTP` (`6/6`) & `ATT` (`12/12`)

- `test-http-client.ps1`: `6/6 PASS` (unchanged script).
- `test-att-revalidated.ps1`: `12/12 PASS` (separately versioned copy adapting `ATT-07` / `ATT-10` to strengthened `_type` and `subject.name` checks while preserving `test-attestation-validator.ps1` unchanged).
