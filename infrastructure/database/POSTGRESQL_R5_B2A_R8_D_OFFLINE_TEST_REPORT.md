# PostgreSQL R5-B2A-R8-D Offline Test Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-B2A-R8-D: Controlled Redirect Hostname Discovery` | **Date (UTC):** `2026-11-29`  
**Suite:** `test-redirect-discovery.ps1` — **8/8 PASS** (offline in-memory mocks, zero network requests)

| Control | Description | Result |
| --- | --- | --- |
| `DISC-01` | Redirect response records only sanitized hostname (`cdn-node.example.invalid`, `443`, `HasQuery=True`) | ✅ PASS |
| `DISC-02` | Redirect destination receives zero requests (`RegReq=1`) | ✅ PASS |
| `DISC-03` | Direct HTTP 200 response body is not read (`UnreadGuardStream.ReadAttempted=False`) | ✅ PASS |
| `DISC-04` | Invalid scheme (`http`), non-443 port (`8443`), userinfo (`user@`), and IP literal (`127.0.0.1`) fail closed | ✅ PASS |
| `DISC-05` | Synthetic Bearer token and signed-query canaries absent from all captured output | ✅ PASS |
| `DISC-06` | Token endpoint redirect (`307`) rejected without following (`ReqCount=1`) | ✅ PASS |
| `DISC-07` | Responses, clients, and handlers disposed on success (`h1`, `h3`) and failure (`h6`) | ✅ PASS |
| `DISC-08` | Unexpected status (`404`) and missing `Location` fail closed | ✅ PASS |
