# PostgreSQL R5-B2A-R8-A Redirect Security Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-B2A-R8-A: Consolidated Source-Level Review Evidence Collection` | **Date (UTC):** `2026-11-29`  
**Inspected File:** `http-client-init.ps1` (`2,430` B, `SHA256=D93EB9D7683ECF98B8901F521702D53B9A25B23DE4A6900A20EC34A52D8DF2A2`)

---

## 1. Historical Redirect Hostname Evidence

- Searched `transcript.jsonl` across all R5-B1 and R5-B2A steps: **no actual `Location` redirect hostname from `registry-1.docker.io` was ever logged or captured** (because `task-2410` returned `Object[]` before inspecting or logging any redirect URI, and `task-2398` failed at `AuthenticationHeaderValue` before any HTTP call).
- **Status:** **`EVIDENCE GAP`** — no new registry request was made during R5-B2A-R8-A to discover it.
- **Policy Note:** Broad wildcard trust for arbitrary subdomains of `docker.com`, `docker.io`, `cloudflarestorage.com`, `amazonaws.com`, `cloudfront.net`, and `gcr.io` is **not approved**.

---

## 2. Redirect Security Control Assessment (`http-client-init.ps1`)

| Security Control | Status | Exact Source Evidence / Gap |
| --- | --- | --- |
| **Automatic redirect prevention** | **PRESENT** | L10: `$handler.AllowAutoRedirect = $false` on registry client. (Note: L35 `$cdnHandler` omits explicit `AllowAutoRedirect = $false`.) |
| **Registry bearer-token isolation** | **PRESENT** | L35–39: `$cdnClient` is created fresh without copying `Authorization` header from `$reg.Client`. |
| **TLS certificate verification** | **PRESENT** | No `ServerCertificateCustomValidationCallback` override or `ServicePointManager` bypass in `http-client-init.ps1`. |
| **Relative redirect resolution** | **PRESENT** | L31–32: Resolves relative `$redirUri` against `$BlobUrl`. |
| **HTTPS-only destination enforcement** | **MISSING** | L28–33: Does not check `$redirUri.Scheme -ceq 'https'` (an `http://` redirect would be followed by `$cdnClient`). |
| **Exact hostname validation** | **MISSING** | L28–33: No hostname validation on `$redirUri.Host`. |
| **Explicit port restrictions** | **MISSING** | L28–33: Does not enforce `$redirUri.IsDefaultPort` / port `443`. |
| **URI userinfo rejection** | **MISSING** | L28–33: Does not reject non-empty `$redirUri.UserInfo` (e.g. `https://user@host/...`). |
| **Maximum redirect count** | **PRESENT (implicit 1)** | L28–50: Manual single-hop redirect only; however, L35 `$cdnHandler` lacks explicit `AllowAutoRedirect = $false`, so a 2nd-hop redirect from CDN would auto-follow via default `HttpClientHandler` (`MaxAutomaticRedirections=50`). |
| **Redirect loop handling** | **UNVERIFIED / PARTIAL** | Registry->CDN is single-hop, but `$cdnHandler` does not explicitly set `AllowAutoRedirect = $false`. |
