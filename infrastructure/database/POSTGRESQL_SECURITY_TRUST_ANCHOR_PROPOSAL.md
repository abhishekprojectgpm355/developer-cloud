# PostgreSQL Security Trust Anchor Proposal (`R1-V`)

**Sprint:** `0.2.4.9` | **Checkpoint:** `R1-V` (Planning & Documentation Only) | **Date (UTC):** `2026-11-28`  
**Target Artifact:** `cosign-windows-amd64.exe` (`sigstore/cosign` `v3.1.6`, `192,786,944` bytes, SHA-256 `0a5abb35f16b18266d6f3991cb69f8933c4449c1eafb475ae57bde554b273ddf`)

---

## 1. Security Distinctions (Non-Equivalent Controls)

| Control | What It Proves | What It Does **Not** Prove |
| :--- | :--- | :--- |
| **Download Transport Authentication** | TLS `1.2+` certificate chain proves `github.com` / GitHub CDN delivered the bytes without in-transit tampering. | Does not prove the GitHub release asset was built by a specific CI workflow or was not replaced on the origin server. |
| **Checksum Integrity** | Local SHA-256 matches `cosign_checksums.txt` / GitHub asset `digest` metadata (`0a5abb35...`), detecting corruption or truncation. | **Not** cryptographic publisher authentication; an attacker who compromises the release page could update both the binary and the checksum file. |
| **Publisher Authentication** | Binds a signing key or ephemeral Fulcio OIDC certificate to an explicit upstream identity (e.g., GitHub Actions OIDC issuer + workflow URI `@refs/tags/...`). | Requires an already-trusted verifier or OS trust mechanism to validate. |
| **Cryptographic Signature Verification** | Mathematical proof that the private key corresponding to the certificate/key signed the artifact digest. | Without identity + trust-root pinning, any valid signature from an untrusted key would succeed. |
| **Transparency-Log Verification** | Rekor inclusion proof / Signed Entry Timestamp (SET) proves the signature was publicly logged at signing time within the short-lived Fulcio cert window. | Requires a Sigstore client (`cosign` / `sigstore`) and public Rekor/TUF trust-root verification. |

---

## 2. Evaluation of Available Bootstrap Trust Mechanisms

1. **Existing Operating-System Trust Facilities (Windows 11):**
   - Windows root CA store authenticates TLS transport to `github.com` (`Invoke-WebRequest` with TLS 1.2+).
   - `Get-AuthenticodeSignature` could inspect PE Authenticode signatures if present, **but** `sigstore/cosign` GitHub releases do not advertise a Microsoft Authenticode code-signing certificate for `cosign-windows-amd64.exe` (and Authenticode status cannot be assumed before download).
2. **Official Signed Release Metadata (`cosign-windows-amd64.exe.sigstore.json`):**
   - `sigstore/cosign` `v3.1.6` publishes `cosign-windows-amd64.exe.sigstore.json`, **however** verifying a `.sigstore.json` bundle requires `cosign` or `sigstore` CLI—neither of which is installed (`task-1189`). Using `cosign.exe` to verify itself before trusting `cosign.exe` is circular.
3. **Existing Package Managers (`winget`, `choco`):**
   - `winget` (`C:\Users\er.dev\AppData\Local\Microsoft\WindowsApps\winget.exe`) and `choco` (`C:\ProgramData\chocolatey\bin\choco.exe`) are present on the host. However, both rely on community/third-party package manifests and install globally outside `D:\developer-cloud\infrastructure\security\tools\`, still without independent offline cryptographic publisher verification of the upstream Sigstore binary.
4. **Official Checksums & Independent GitHub Release Metadata over Authenticated HTTPS:**
   - The exact SHA-256 `0a5abb35f16b18266d6f3991cb69f8933c4449c1eafb475ae57bde554b273ddf` is corroborated across two independent GitHub Release endpoints retrieved over authenticated HTTPS:
     1. `https://github.com/sigstore/cosign/releases/download/v3.1.6/cosign_checksums.txt`
     2. `https://api.github.com/repos/sigstore/cosign/releases/tags/v3.1.6` (`assets[name="cosign-windows-amd64.exe"].digest`)

---

## 3. Proposed Bounded Initial Trust-Anchor Exception

Because no installed tool on this host (`cosign`, `gh`, `sigstore`, `gpg`, `go` are all `NOT INSTALLED`) can verify `application/vnd.dev.sigstore.bundle.v0.3+json` without first bootstrapping a Sigstore verifier, an **explicit, single-artifact initial trust-anchor exception** is proposed for owner approval:

- **Covered Artifact (Exact & Exclusive):**
  - URL: `https://github.com/sigstore/cosign/releases/download/v3.1.6/cosign-windows-amd64.exe`
  - Version: `v3.1.6`
  - Exact Size: `192,786,944` bytes
  - Exact SHA-256: `0a5abb35f16b18266d6f3991cb69f8933c4449c1eafb475ae57bde554b273ddf`
  - Destination: `D:\developer-cloud\infrastructure\security\tools\cosign-v3.1.6\cosign.exe`
- **Trust Basis:** Authenticated HTTPS (`TLS 1.2+`) to `github.com` + exact byte-size match + exact SHA-256 match against both `cosign_checksums.txt` and GitHub Release asset `digest` metadata.
- **Strict Non-Extension Boundary:**
  - This exception **does NOT extend** to `trivy.exe`, `syft.exe`, or any future download.
  - Once `cosign.exe` `v3.1.6` is bootstrapped under this exception, **both** Trivy `v0.76.2` (`trivy_0.76.2_windows-64bit.zip.sigstore.json`) and Syft `v1.57.2` (`syft_1.57.2_checksums.txt.sigstore.json`) **must** pass full cryptographic signature, Fulcio OIDC issuer/identity, and Rekor transparency-log verification before either scanner binary may be executed.
  - No additional verification-tool dependency chain (no `gh`, `python`, `sigstore` pip package, or `gpg`) is introduced.
