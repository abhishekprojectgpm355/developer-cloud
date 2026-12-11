# PostgreSQL R5-B2A-R8-A Proposed Implementation Diff (Unapplied — Review Only)

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-B2A-R8-A` | **Date (UTC):** `2026-11-29`  
**Status:** **PROPOSED FOR REVIEW ONLY — NOT APPLIED**

---

## 1. Testability & Redirect Design

- **Byte-array preservation:** Add unary comma `,` on both `return` statements (`L44`, `L52`) so `System.Byte[]` is never enumerated into `System.Object[]`.
- **In-memory mock handler injection (no listening server, no external deps):**
  - Add optional `[System.Net.Http.HttpMessageHandler]$MessageHandler = $null` to `New-RegistryHttpClient` and optional `[scriptblock]$HandlerFactory = $null` to `Invoke-RegistryBlobGetBytes`.
  - Production default (`$null`) always constructs a fresh `[System.Net.Http.HttpClientHandler]::new()` with `AllowAutoRedirect = $false` — the production default path cannot accidentally use a test handler.
  - Both direct (`200`) and redirected (`307` -> CDN `200`) paths use the exact same `Invoke-RegistryBlobGetBytes` code; an in-memory `HttpMessageHandler` records `SeenUris`, `SeenAuthSchemes`, and request count, failing if any unexpected extra HTTP request is issued.
- **Narrow redirect validation (NO blanket wildcard domain list):**
  - Require `$redirUri.Scheme -ceq 'https'`, `$redirUri.IsDefaultPort` (port `443`), empty `$redirUri.UserInfo`, and `$cdnHandler.AllowAutoRedirect = $false` (strictly single-hop, zero auto-redirects).
  - Allow only an explicit `[string[]]$AllowedRedirectHosts` parameter (exact hostname match, e.g., when passed by caller or `EVIDENCE GAP` recorded until single-hop CDN host is observed under approved Gate 2, rather than blanket `*.docker.com`/`*.cloudflarestorage.com`/etc. wildcards).

---

## 2. Proposed Minimal Diff (`http-client-init.ps1` — UNAPPLIED)

```diff
--- a/http-client-init.ps1
+++ b/http-client-init.ps1
@@ -1,19 +1,27 @@
 Add-Type -AssemblyName System.Net.Http -ErrorAction Stop
 
 function New-RegistryHttpClient {
   param(
     [Parameter(Mandatory=$true)][string]$Token,
-    [int]$TimeoutSeconds = 30
+    [int]$TimeoutSeconds = 30,
+    [System.Net.Http.HttpMessageHandler]$MessageHandler = $null
   )
-  $handler = [System.Net.Http.HttpClientHandler]::new()
-  # Do not auto-forward Authorization header to unrelated CDN redirect destinations
-  $handler.AllowAutoRedirect = $false
+  if ($null -eq $MessageHandler) {
+    $handler = [System.Net.Http.HttpClientHandler]::new()
+    # Do not auto-forward Authorization header to unrelated CDN redirect destinations
+    $handler.AllowAutoRedirect = $false
+  } else {
+    $handler = $MessageHandler
+  }
   $client = [System.Net.Http.HttpClient]::new($handler, $true)
   $client.Timeout = [TimeSpan]::FromSeconds($TimeoutSeconds)
   $client.DefaultRequestHeaders.Authorization =
     [System.Net.Http.Headers.AuthenticationHeaderValue]::new('Bearer', $Token)
   return @{ Client = $client; Handler = $handler }
 }
 
 function Invoke-RegistryBlobGetBytes {
   param(
     [Parameter(Mandatory=$true)][string]$BlobUrl,
-    [Parameter(Mandatory=$true)][string]$Token
+    [Parameter(Mandatory=$true)][string]$Token,
+    [string[]]$AllowedRedirectHosts = @(),
+    [scriptblock]$HandlerFactory = $null
   )
-  $reg = New-RegistryHttpClient -Token $Token -TimeoutSeconds 30
+  $regHandler = if ($null -ne $HandlerFactory) { & $HandlerFactory 'registry' } else { $null }
+  $reg = New-RegistryHttpClient -Token $Token -TimeoutSeconds 30 -MessageHandler $regHandler
   try {
     $resp = $reg.Client.GetAsync($BlobUrl).GetAwaiter().GetResult()
     try {
       $code = [int]$resp.StatusCode
       if ($code -eq 301 -or $code -eq 302 -or $code -eq 303 -or $code -eq 307 -or $code -eq 308) {
         $redirUri = $resp.Headers.Location
         if ($null -eq $redirUri) { throw "Redirect ($code) without Location header" }
         if (-not $redirUri.IsAbsoluteUri) {
           $redirUri = [System.Uri]::new([System.Uri]::new($BlobUrl), $redirUri)
         }
+        if ($redirUri.Scheme -cne 'https') { throw "Disallowed redirect scheme: $($redirUri.Scheme)" }
+        if (-not $redirUri.IsDefaultPort) { throw "Disallowed redirect port: $($redirUri.Port)" }
+        if (-not [string]::IsNullOrEmpty($redirUri.UserInfo)) { throw "Redirect URI userinfo forbidden" }
+        if ($AllowedRedirectHosts.Count -gt 0 -and ($AllowedRedirectHosts -notcontains $redirUri.Host)) {
+          throw "Disallowed redirect host: $($redirUri.Host)"
+        }
         # Fetch redirect target using a separate unauthenticated HttpClient (never forward Bearer token)
-        $cdnHandler = [System.Net.Http.HttpClientHandler]::new()
+        $cdnHandler = if ($null -ne $HandlerFactory) { & $HandlerFactory 'cdn' } else {
+          $h = [System.Net.Http.HttpClientHandler]::new()
+          $h.AllowAutoRedirect = $false
+          $h
+        }
         $cdnClient = [System.Net.Http.HttpClient]::new($cdnHandler, $true)
         $cdnClient.Timeout = [TimeSpan]::FromSeconds(30)
         try {
           $cdnResp = $cdnClient.GetAsync($redirUri).GetAwaiter().GetResult()
           try {
             if (-not $cdnResp.IsSuccessStatusCode) {
               throw "CDN blob fetch failed with HTTP $([int]$cdnResp.StatusCode)"
             }
-            return $cdnResp.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
+            return ,($cdnResp.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult())
           } finally {
             $cdnResp.Dispose()
           }
         } finally {
           $cdnClient.Dispose()
         }
       } elseif ($resp.IsSuccessStatusCode) {
-        return $resp.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
+        return ,($resp.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult())
       } else {
         throw "Registry blob fetch failed with HTTP $code"
       }
```

> [!NOTE]
> Also note for review: in `attestation-validator.ps1`, PowerShell 5.1 `ConvertFrom-Json` has a 2 MB `MaxJsonLength` limit that will likely reject the `2,573,092`-byte live SPDX attestation unless `[System.Web.Script.Serialization.JavaScriptSerializer]` with increased `MaxJsonLength` is authorized separately.
