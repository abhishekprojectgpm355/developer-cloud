# PostgreSQL R5-B2A-R8-C Consolidated Implementation Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-B2A-R8-C` / `R5-B2A-R8-C-R1` | **Date (UTC):** `2026-11-29`

---

## 1. HTTP Retrieval Corrections (`http-client-init.ps1`)

- **Binary return preservation:** Added unary comma `,` on both direct (`$regBytes`) and redirected (`$cdnBytes`) returns so `System.Byte[]` is never enumerated into `System.Object[]`.
- **Optional handler / factory injection:** Added `$MessageHandler` on `New-RegistryHttpClient` and `$HandlerFactory` on `Invoke-RegistryBlobGetBytes`. Production default creates fresh `[HttpClientHandler]` with `AllowAutoRedirect=$false`, `UseCookies=$false`, `UseDefaultCredentials=$false`. Null or invalid injected handlers fail closed.
- **Initial destination validation (`Test-ValidRegistryBlobUri`):** Enforces `https`, port `443`, exact `registry-1.docker.io`, empty `UserInfo`/`Query`/`Fragment`, and exact `/v2/library/node/blobs/$ExpectedDigest` before any HTTP request.
- **Bounded response streaming (`Read-BoundedResponseBytes`):** Uses `HttpCompletionOption.ResponseHeadersRead`, `8 MiB` (`8,388,608` B) ceiling, `Content-Length` compatibility check, bounded stream reading with `CancellationTokenSource`, and exact `ExpectedSize` enforcement.
- **Standalone Gate 2 Entrypoint (`run-gate2-attestation.ps1`):** Fail-closed on missing/invalid digests or empty `$AllowedRedirectHosts`, validates Docker `imagetools` exit codes and unique descriptors, not executed live.
