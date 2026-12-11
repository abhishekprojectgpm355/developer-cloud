# PostgreSQL Security Trust Anchor Acceptance Report (`R1-V1` – `R1-V2`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **PASS (Bounded Initial Trust-Anchor Exception Executed)**

---

## 1. Authorized Artifact & Bounded Exception Scope

- **Tool:** Sigstore `cosign` (`v3.1.6`, published `2026-11-25T22:06:06Z`, `Apache-2.0`)
- **Official Release URL:** `https://github.com/sigstore/cosign/releases/tag/v3.1.6`
- **Official Asset URL:** `https://github.com/sigstore/cosign/releases/download/v3.1.6/cosign-windows-amd64.exe`
- **Destination:** `D:\developer-cloud\infrastructure\security\tools\cosign-v3.1.6\cosign.exe` (inside gitignored `/infrastructure/security/tools/`)
- **Download Window (`task-1260`):** `2026-11-28T10:06:21.2698341Z` -> `2026-11-28T10:13:07.9465382Z` (`HTTP 200`, TLS `1.2+`)
- **Exact Byte Size:** `192,786,944` bytes (matches GitHub Release asset metadata `192786944`)
- **Exact SHA-256:** `0a5abb35f16b18266d6f3991cb69f8933c4449c1eafb475ae57bde554b273ddf` (matches `cosign_checksums.txt` entry `0a5abb35f16b18266d6f3991cb69f8933c4449c1eafb475ae57bde554b273ddf  cosign-windows-amd64.exe` and GitHub Release asset `digest`)
- **Windows Authenticode Status (`Get-AuthenticodeSignature`):** `NotSigned` (`cosign.exe` is not Microsoft Authenticode-signed; recorded accurately without assuming Authenticode trust)

## 2. Execution Validation (`R1-V2`, `task-1260`, exit `0`)

- **Command:** `& 'D:\developer-cloud\infrastructure\security\tools\cosign-v3.1.6\cosign.exe' version`
- **Observed Output:** `GitVersion: v3.1.6`, `GitCommit: 252f10a80ba871152a12e5ee324ad1e02c85d079`, `BuildDate: 2026-11-25T21:32:12Z`, `GoVersion: go1.27.3`, `Platform: windows/amd64`
- **Supported Bundle & Flags Verified (`verify-blob --help`):** Native `application/vnd.dev.sigstore.bundle.v0.3+json` via `--bundle`, `--certificate-identity`, `--certificate-oidc-issuer`, `--trusted-root`, `--insecure-ignore-tlog=false` (Rekor tlog verification enabled by default).
- **Network Endpoints Used:** `github.com` / `objects.githubusercontent.com` (`TLS 1.2+`) for acquisition; Sigstore TUF/Rekor endpoints during downstream `verify-blob`.

## 3. Residual Risk & Non-Extension

- Cosign `v3.1.6` itself was **not** independently signature-verified prior to execution (bootstrap trust relied on authenticated HTTPS, official GitHub release metadata, `cosign_checksums.txt`, asset `digest`, and exact local byte-size/SHA-256 verification).
- This exception applies **exclusively** to `cosign.exe` `v3.1.6` (`0a5abb35...`) and **does not extend** to Trivy, Syft, other Cosign versions, or future downloads.
