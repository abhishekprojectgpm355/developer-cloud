# PostgreSQL R5-B2A-R8-D Discovery Implementation Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-B2A-R8-D: Controlled Redirect Hostname Discovery` | **Date (UTC):** `2026-11-29`

---

## 1. Discovery Scripts & Frozen R8-C Verification

- **`discover-redirect-hosts.ps1`:** `6,889` bytes, `SHA256=A86F485CC8BD85E194AB9810F0FA5476B9C34B2A20D66FB49A451A7FFA639457`, `AST_Errors=0`
- **`test-redirect-discovery.ps1`:** `6,312` bytes, `SHA256=18AE75A30221096F3D0CAF438C9E975FD686FD9D5F503685B0830CD3DC92F266`, `AST_Errors=0`
- **Frozen R8-C-R1 scripts (verified identical before and after):**
  - `http-client-init.ps1`: `485CCC4B8F3E69C8DB7535B86AB1BB3DD9072A0D12CDB2C340129FADF25D7CBF`
  - `attestation-validator.ps1`: `113065FD40219DF65EC26B358EF85A43A4D8D830B2E9820CEAF2E9ED66765582`
  - `run-gate2-attestation.ps1`: `8B833063C1CC0ED21507AA1220FC586CF727C2238B7284F89758A8390AA7F389` *(not executed)*
  - `mock-http-handler.ps1`: `87DF45F18FC178ED00299644E15185EFE31C35F46A0A7FCF87DE1B34CAF1B57A`

## 2. Security Controls Implemented

- **Token Acquisition (`Get-RegistryPullTokenBounded`):** Enforces `https://auth.docker.io:443/token?service=registry.docker.io&scope=repository:library/node:pull`, `AllowAutoRedirect=$false`, `UseCookies=$false`, `UseDefaultCredentials=$false`, rejects `3xx` redirects, bounded `65,536`-byte stream read, never logs token.
- **Redirect Discovery (`Invoke-RegistryRedirectDiscovery`):** Reuses `Test-ValidRegistryBlobUri` and `New-RegistryHttpClient` (`AllowAutoRedirect=$false`, `ResponseHeadersRead`), disposes HTTP 200 without reading body (`DIRECT_RESPONSE`), resolves relative `Location` in memory on `3xx`, enforces `https` + port `443` + empty `UserInfo`/`Fragment` + no IP literals + no loops, returns only `{ Status, HttpStatus, NormalizedHost, Scheme, Port, HasQuery }`, never follows redirect and never logs `Location` or query string.
- **Retained R8-C Limitations (§8):** `EXT-03/04` stream overflow/underflow masked by `Content-Length` check; cooperative cancellation; `run-gate2-attestation.ps1` token acquisition needs redirect-policy review before R8-E; immutable upstream source mapping remains a separate live requirement.
