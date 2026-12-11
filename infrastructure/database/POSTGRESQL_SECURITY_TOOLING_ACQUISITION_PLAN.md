# PostgreSQL Security Tooling Acquisition Plan (`R1-P`)

**Project:** Developer Cloud  
**Sprint:** `0.2.4.9` — Security Tooling Acquisition Planning  
**Status:** **`R1 TOOLING ACQUISITION PLAN COMPLETE — AWAITING APPROVAL`**  
**Date (UTC):** `2026-11-28`

---

## 1. Proposed Tools & Provenance (No Floating `latest` URLs)

| Tool | Exact Version & Release Date | Official Asset & Download URL | Size (Bytes) | Official SHA-256 Checksum | Signature / Provenance | License & Commercial Eligibility |
| :--- | :--- | :--- | ---: | :--- | :--- | :--- |
| **Trivy** (`aquasecurity/trivy`) | `v0.76.2` (`2026-11-05T12:50:25Z`) | `trivy_0.76.2_windows-64bit.zip`<br>`https://github.com/aquasecurity/trivy/releases/download/v0.76.2/trivy_0.76.2_windows-64bit.zip` | `53,905,616` | `691f737a7e5566a673c3a74dab9160552ec32101e953b659e5c77443d16dddb6` (`trivy_0.76.2_checksums.txt`) | `trivy_0.76.2_windows-64bit.zip.sigstore.json` & `trivy_0.76.2_checksums.txt.sigstore.json` (Sigstore/Cosign) | `Apache-2.0` — Commercial & internal audit eligible |
| **Syft** (`anchore/syft`) | `v1.57.2` (`2026-11-16T20:05:41Z`) | `syft_1.57.2_windows_amd64.zip`<br>`https://github.com/anchore/syft/releases/download/v1.57.2/syft_1.57.2_windows_amd64.zip` | `30,303,984` | `0a10e03ffd124c304fd7e7491262dba2e5f68eb12378b106d7525146675b2e3a` (`syft_1.57.2_checksums.txt`) | `syft_1.57.2_checksums.txt.sigstore.json` + `syft_1.57.2_windows_amd64.sbom` | `Apache-2.0` — Commercial & internal audit eligible |
| **ScanCode Toolkit** (`aboutcode-org/scancode-toolkit`) | `v32.5.0` (`2026-01-15T23:39:20Z`) | `scancode-toolkit-v32.5.0_py3.14-windows.zip`<br>`https://github.com/aboutcode-org/scancode-toolkit/releases/download/v32.5.0/scancode-toolkit-v32.5.0_py3.14-windows.zip` | `178,619,316` | `74dfca9f0f2a607dbc90cfbfd03df1ed5b3e7e4b3a12dbb028e0d158c1311ec5` (GitHub asset digest; no `checksums.txt` published) | Provenance gap: no standalone `checksums.txt` or `.sigstore.json` asset in `v32.5.0`; verify GitHub asset digest | `Apache-2.0` (code) + `CC-BY-4.0` (data) + bundled Python/binary deps — Internal audit eligible |

- **Checksum Integrity vs. Publisher Authentication:** SHA-256 (`Get-FileHash`) verifies archive integrity against corruption/tampering of the downloaded bytes, whereas Sigstore/Cosign (`.sigstore.json`) cryptographically authenticates the upstream GitHub Actions OIDC publisher identity.

---

## 2. Windows PowerShell 5.1 Compatibility & ScanCode Python Finding

- **Trivy & Syft:** Portable standalone Go binaries (`trivy.exe`, `syft.exe`) — zero external runtime dependencies, no `PATH` or execution policy changes required.
- **ScanCode Toolkit:** Requires Python (`3.10`–`3.14`). Local host currently has `C:\Python315\python.exe` (Python 3.15), which is newer than the `v32.5.0` `py3.14-windows.zip` pre-built release. Execution requires either approved Python `3.14` (or `3.12`) portable/venv setup or WSL2 Linux venv — **do not install Python or modify system PATH without separate approval**.

---

## 3. Isolated Directories, Gitignore & Resource Preflight

- **Proposed Directories (NOT created yet):**
  - `D:\developer-cloud\infrastructure\security\tools\`
  - `D:\developer-cloud\infrastructure\security\cache\`
  - `D:\developer-cloud\infrastructure\security\reports\`
- **Gitignore Status (`git check-ignore`):** Currently **NOT ignored** (`exit 1`). Before acquiring tools, add narrowly scoped `.gitignore` rules:
  - `infrastructure/security/tools/`
  - `infrastructure/security/cache/`
  - `infrastructure/security/reports/*.json` (keep only sanitized Markdown summaries if desired)
- **Resource Preflight (Observed):** `WinFreeGiB=1.93`, `C_FreeGiB=156.7`, `D_FreeGiB=8.79`.
  - Estimated archive sizes: `~251 MiB` total (`51.4 + 28.9 + 170.3 MiB`); extracted tools `~550 MiB`; Trivy DB cache `~600 MiB`; SBOM/JSON outputs `~10–30 MiB`; ScanCode temp `~500 MiB`; total disk needed `~1.7 GiB` (well within `8.79 GiB` free on `D:`).

---

## 4. Proposed Windows PowerShell 5.1 Acquisition Commands (NOT EXECUTED)

```powershell
# Execute ONLY after explicit R1 acquisition approval
$toolsDir = 'D:\developer-cloud\infrastructure\security\tools'
New-Item -ItemType Directory -Path $toolsDir, 'D:\developer-cloud\infrastructure\security\cache', 'D:\developer-cloud\infrastructure\security\reports' -Force | Out-Null

# 1. Trivy v0.76.2
$trivyZip = Join-Path $toolsDir 'trivy_0.76.2_windows-64bit.zip'
Invoke-WebRequest -Uri 'https://github.com/aquasecurity/trivy/releases/download/v0.76.2/trivy_0.76.2_windows-64bit.zip' -OutFile $trivyZip
if ((Get-FileHash $trivyZip -Algorithm SHA256).Hash -cne '691F737A7E5566A673C3A74DAB9160552EC32101E953B659E5C77443D16DDDB6') { throw 'Trivy SHA-256 mismatch' }
Expand-Archive -LiteralPath $trivyZip -DestinationPath (Join-Path $toolsDir 'trivy-0.76.2') -Force

# 2. Syft v1.57.2
$syftZip = Join-Path $toolsDir 'syft_1.57.2_windows_amd64.zip'
Invoke-WebRequest -Uri 'https://github.com/anchore/syft/releases/download/v1.57.2/syft_1.57.2_windows_amd64.zip' -OutFile $syftZip
if ((Get-FileHash $syftZip -Algorithm SHA256).Hash -cne '0A10E03FFD124C304FD7E7491262DBA2E5F68EB12378B106D7525146675B2E3A') { throw 'Syft SHA-256 mismatch' }
Expand-Archive -LiteralPath $syftZip -DestinationPath (Join-Path $toolsDir 'syft-1.57.2') -Force
```
*(ScanCode Toolkit acquisition command deferred pending Python 3.14/WSL runtime decision.)*
