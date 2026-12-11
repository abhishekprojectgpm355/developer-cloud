# PostgreSQL Security Publisher Verification Plan (`R1-V`)

**Sprint:** `0.2.4.9` | **Checkpoint:** `R1-V` (Planning & Documentation Only) | **Date (UTC):** `2026-11-28`  
**Status:** **`R1 PUBLISHER VERIFICATION PLAN COMPLETE — AWAITING TRUST ANCHOR APPROVAL`**

> **Scope & Safety Notice:** This is a planning-only document. No Cosign binary was downloaded or executed, neither `trivy.exe` nor `syft.exe` was executed, no directories were created, and no Docker, Main PostgreSQL, `.gitignore`, or source changes were made.

---

## 1. Selected Verification Tool: Sigstore Cosign `v3.1.6`

| Field | Value |
| :--- | :--- |
| **Tool** | Sigstore `cosign` |
| **Exact Version** | `v3.1.6` (latest stable v3 release; chosen over `v2.6.5` because v3 defaults to `--new-bundle-format=true` for `v0.3` Sigstore bundles and includes all security fixes through `2026-11-25`) |
| **Release Publication Date** | `2026-11-25T22:06:06Z` |
| **Official Upstream Repo** | `https://github.com/sigstore/cosign` |
| **Official Release URL** | `https://github.com/sigstore/cosign/releases/tag/v3.1.6` |
| **Windows amd64 Asset Name** | `cosign-windows-amd64.exe` |
| **Official Asset URL** | `https://github.com/sigstore/cosign/releases/download/v3.1.6/cosign-windows-amd64.exe` |
| **Asset Size** | `192,786,944` bytes (`~183.86 MiB`) |
| **Published SHA-256 Checksum** | `0a5abb35f16b18266d6f3991cb69f8933c4449c1eafb475ae57bde554b273ddf` (verified in both `cosign_checksums.txt` and GitHub Release asset `digest` metadata) |
| **Release License** | `Apache-2.0` (`LICENSE`, `11,357` bytes at `https://github.com/sigstore/cosign/blob/v3.1.6/LICENSE`) |
| **Bundled Third-Party Notices** | No separate `NOTICE` or `THIRD_PARTY_NOTICES` file exists at the `v3.1.6` repository root; Go dependencies are statically compiled into the binary and an SPDX/SBOM asset (`cosign-windows-amd64.exe_3.1.6_windows_amd64.sbom.json`, SHA-256 `708ad4033cce05ef22a604ff231cfabdccbea26bb2a9a60df836cb6a386dcebb`) is published alongside the release |
| **Known Security Advisories** | 10 historical advisories reviewed via `https://api.github.com/repos/sigstore/cosign/security/advisories` (including `GHSA-fx35-mq7g-6g98` legacy bundle public-key bypass fixed before `v3.1.6`, `CVE-2026-39395`, `CVE-2026-24122`, `CVE-2026-22703`, `CVE-2024-29902`, `CVE-2024-29903`, `CVE-2023-46737`, `CVE-2022-36056`, `CVE-2022-35929`, `CVE-2022-23649`). `v3.1.6` also updates `sigstore-go` to `v1.4.1` and enforces manifest digest matching (`#5249`). |
| **Required Runtime Dependencies** | None (statically linked Go Windows amd64 PE binary). Outbound HTTPS (`443`) is needed during `verify-blob` for Sigstore TUF trust-root / Rekor verification unless `--trusted-root` is cached locally. |
| **Expected Disk & Memory** | ~`184 MiB` disk for `cosign.exe` + ~`5 MiB` for TUF cache; <`150 MiB` RAM during `verify-blob`. Host currently has `8.79 GiB` free on `D:\`, `156.7 GiB` free on `C:\`, and `1.97 GiB` free RAM (`task-1189`). |
| **Supported Sigstore Bundle Formats** | Native `application/vnd.dev.sigstore.bundle.v0.3+json` (default in v3), `v0.1`/`v0.2` protobuf bundles, and detached `--certificate` / `--signature` files. |
| **Proposed Acquisition Path** | `D:\developer-cloud\infrastructure\security\tools\cosign-v3.1.6\cosign.exe` (inside existing gitignored `/infrastructure/security/tools/`; directory **not created** during planning) |

---

## 2. Revalidation of Existing Local Scanner Artifacts (Read-Only)

All local scanner artifacts in `D:\developer-cloud\infrastructure\security\tools\` were re-hashed read-only without executing any binary:

| Artifact | Expected Size | Observed Size | Observed SHA-256 | Status |
| :--- | ---: | ---: | :--- | :--- |
| `trivy-0.76.2\trivy_0.76.2_windows-64bit.zip` | `53,905,616` | `53,905,616` | `691F737A7E5566A673C3A74DAB9160552EC32101E953B659E5C77443D16DDDB6` | **MATCH** |
| `trivy-0.76.2\trivy.exe` | — | `179,937,280` | `DD07ADF881A72B54D1A922191D62FA939938DF2155BE85A727DA93B67B24E617` | **MATCH** |
| `trivy-0.76.2\checksums.txt` | — | `2,121` | `802E4AC1418ED967CD3C4B901F4F71CA00B7363EDE67778665A22D9F13F58C83` | **PRESENT** |
| `trivy-0.76.2\trivy_0.76.2_windows-64bit.zip.sigstore.json` | — | `10,191` | `1971D5FCF0CB1664D741FD6668D57B7291DCFD3C270B1C84D4B299E88B03ABA4` | **PRESENT** |
| `syft-1.57.2\syft_1.57.2_windows_amd64.zip` | `30,303,984` | `30,303,984` | `0A10E03FFD124C304FD7E7491262DBA2E5F68EB12378B106D7525146675B2E3A` | **MATCH** |
| `syft-1.57.2\syft.exe` | — | `89,475,072` | `5C9D2BA5AFFAE29C3C5BA5796AD28FC72780189FAFCB893544325902A298B17E` | **MATCH** |
| `syft-1.57.2\checksums.txt` | — | `2,690` | `73E421A829285BE9A2AF92D56FF93D8287C34F0515EAAC7C2081F06031CAB4BD` | **PRESENT** |
| `syft-1.57.2\syft_1.57.2_checksums.txt.sigstore.json` | — | `10,178` | `2F1B4A5819F2D759F1CCE46F8E2FFFF31174EC9B0B643595D90D0063EAB88C26` | **PRESENT** |

---

## 3. Trivy `v0.76.2` Publisher Verification Plan

- **Signed Artifact Mapping:** `trivy_0.76.2_windows-64bit.zip.sigstore.json` (`application/vnd.dev.sigstore.bundle.v0.3+json`) signs the **`trivy_0.76.2_windows-64bit.zip`** archive directly (`messageSignature.messageDigest` = `SHA2_256:691f737a7e5566a673c3a74dab9160552ec32101e953b659e5c77443d16dddb6`). `trivy.exe` itself is **not** individually signed.
- **Expected Publisher Identity & Issuer (per official Trivy release verification docs):**
  - `--certificate-oidc-issuer`: `https://token.actions.githubusercontent.com`
  - `--certificate-identity`: `https://github.com/aquasecurity/trivy/.github/workflows/reusable-release.yaml@refs/tags/v0.76.2`
  - Release repository / tag: `aquasecurity/trivy`, `refs/tags/v0.76.2`
  - Rekor transparency-log entry in bundle: `logIndex=3693528468` (`hashedrekord/0.0.1`), verified online against Sigstore Rekor (transparency-log verification **not** disabled).
- **Post-Verification Archive-to-Executable Chain:** After `cosign verify-blob` prints `Verified OK` for `trivy_0.76.2_windows-64bit.zip`, inspect the zip entry `trivy.exe` in `trivy_0.76.2_windows-64bit.zip` (via .NET `ZipFile::OpenRead`) and verify its SHA-256 equals the extracted `trivy-0.76.2\trivy.exe` (`DD07ADF881A72B54D1A922191D62FA939938DF2155BE85A727DA93B67B24E617`).

---

## 4. Syft `v1.57.2` Publisher Verification Plan

- **Signed Manifest Mapping:** `syft_1.57.2_checksums.txt.sigstore.json` (`application/vnd.dev.sigstore.bundle.v0.3+json`) signs the **`checksums.txt`** manifest (`messageSignature.messageDigest` = `SHA2_256:73e421a829285be9a2af92d56ff93d8287c34f0515eaac7c2081f06031cab4bd`). Neither `syft_1.57.2_windows_amd64.zip` nor `syft.exe` is directly signed by this bundle.
- **Expected Publisher Identity & Issuer (per official Anchore Syft release verification docs):**
  - `--certificate-oidc-issuer`: `https://token.actions.githubusercontent.com`
  - `--certificate-identity-regexp`: `^https://github\.com/anchore/syft/\.github/workflows/release\.yaml@refs/(heads/main|tags/v1\.57\.2)$` (Anchore's `release.yaml` runs via `workflow_dispatch` on `refs/heads/main`, matching the Fulcio SAN `https://github.com/anchore/syft/.github/workflows/release.yaml@refs/heads/main`; official Anchore docs use `https://github\.com/anchore/syft/\.github/workflows/.+`, and this anchored pattern is strictly narrower).
  - Rekor transparency-log entry in bundle: `logIndex=3933780006` (`hashedrekord/0.0.1`), verified online against Sigstore Rekor.
- **4-Step Verification Chain:**
  1. Run `cosign verify-blob` on the unmodified `syft-1.57.2\checksums.txt` using `syft_1.57.2_checksums.txt.sigstore.json`.
  2. Confirm the verified `checksums.txt` contains the exact line `0a10e03ffd124c304fd7e7491262dba2e5f68eb12378b106d7525146675b2e3a  syft_1.57.2_windows_amd64.zip`.
  3. Verify `syft_1.57.2_windows_amd64.zip` SHA-256 matches that authenticated entry.
  4. Verify extracted `syft-1.57.2\syft.exe` (`5C9D2BA5AFFAE29C3C5BA5796AD28FC72780189FAFCB893544325902A298B17E`) matches the `syft.exe` entry inside `syft_1.57.2_windows_amd64.zip`.

---

## 5. Proposed PowerShell 5.1 Commands (NOT EXECUTED)

> **Security Restrictions:** No command below disables `--certificate-identity` / `--certificate-identity-regexp`, `--certificate-oidc-issuer`, Rekor transparency-log verification (`--insecure-ignore-tlog` is never used), or TLS certificate validation. `PATH` and PowerShell execution policy are never modified.

```powershell
# 1. Resource Preflight & Safe Directory Validation
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$driveD = Get-PSDrive D
$os = Get-CimInstance Win32_OperatingSystem
[pscustomobject]@{
  D_FreeGiB = [math]::Round($driveD.Free / 1GB, 2)
  WinFreeGiB = [math]::Round($os.FreePhysicalMemory * 1KB / 1GB, 2)
}
git check-ignore -v 'infrastructure/security/tools/cosign-v3.1.6/cosign.exe'

# 2. Isolated Directory & Official Download (ONLY AFTER TRUST ANCHOR APPROVAL)
$cosignDir = 'D:\developer-cloud\infrastructure\security\tools\cosign-v3.1.6'
New-Item -ItemType Directory -Force -Path $cosignDir | Out-Null
$cosignExe = Join-Path $cosignDir 'cosign.exe'
$cosignBundle = Join-Path $cosignDir 'cosign-windows-amd64.exe.sigstore.json'
$cosignChecksums = Join-Path $cosignDir 'cosign_checksums.txt'

Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/sigstore/cosign/releases/download/v3.1.6/cosign-windows-amd64.exe' -OutFile $cosignExe
Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/sigstore/cosign/releases/download/v3.1.6/cosign-windows-amd64.exe.sigstore.json' -OutFile $cosignBundle
Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/sigstore/cosign/releases/download/v3.1.6/cosign_checksums.txt' -OutFile $cosignChecksums

# 3. Size & SHA-256 Verification (Approved Initial Trust-Anchor Exception)
$item = Get-Item $cosignExe
if ($item.Length -ne 192786944) { throw "Unexpected size: $($item.Length)" }
$actualHash = (Get-FileHash -Path $cosignExe -Algorithm SHA256).Hash.ToLowerInvariant()
$expectedHash = '0a5abb35f16b18266d6f3991cb69f8933c4449c1eafb475ae57bde554b273ddf'
if ($actualHash -ne $expectedHash) { throw "SHA-256 mismatch: $actualHash" }

# 4. Exact Absolute-Path Execution & Version Verification
& $cosignExe version

# 5. Optional Self-Check of Cosign Bundle (Informational after trust-anchor acceptance)
& $cosignExe verify-blob $cosignExe `
  --bundle $cosignBundle `
  --certificate-oidc-issuer 'https://token.actions.githubusercontent.com' `
  --certificate-identity-regexp '^https://github\.com/sigstore/cosign/\.github/workflows/.*@refs/tags/v3\.1\.6$'

# 6. Trivy v0.76.2 Signature Verification
& $cosignExe verify-blob 'D:\developer-cloud\infrastructure\security\tools\trivy-0.76.2\trivy_0.76.2_windows-64bit.zip' `
  --bundle 'D:\developer-cloud\infrastructure\security\tools\trivy-0.76.2\trivy_0.76.2_windows-64bit.zip.sigstore.json' `
  --certificate-oidc-issuer 'https://token.actions.githubusercontent.com' `
  --certificate-identity 'https://github.com/aquasecurity/trivy/.github/workflows/reusable-release.yaml@refs/tags/v0.76.2'

# 7. Syft v1.57.2 Manifest Signature Verification
& $cosignExe verify-blob 'D:\developer-cloud\infrastructure\security\tools\syft-1.57.2\checksums.txt' `
  --bundle 'D:\developer-cloud\infrastructure\security\tools\syft-1.57.2\syft_1.57.2_checksums.txt.sigstore.json' `
  --certificate-oidc-issuer 'https://token.actions.githubusercontent.com' `
  --certificate-identity-regexp '^https://github\.com/anchore/syft/\.github/workflows/release\.yaml@refs/(heads/main|tags/v1\.57\.2)$'

# 8. Scanner Archive & Executable Integrity Verification (Read-Only Zip Inspection)
Add-Type -AssemblyName System.IO.Compression.FileSystem
function Test-ZipExeHash([string]$ZipPath, [string]$ExePath, [string]$EntryName) {
  $zip = [System.IO.Compression.ZipFile]::OpenRead($ZipPath)
  try {
    $entry = $zip.GetEntry($EntryName)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    $stream = $entry.Open()
    try {
      $zipExeHash = ([BitConverter]::ToString($sha.ComputeHash($stream))).Replace('-', '')
    } finally { $stream.Dispose(); $sha.Dispose() }
  } finally { $zip.Dispose() }
  $diskHash = (Get-FileHash -Path $ExePath -Algorithm SHA256).Hash
  if ($zipExeHash -ne $diskHash) { throw "Extracted exe mismatch for $EntryName" }
  "OK $EntryName SHA256=$diskHash"
}
Test-ZipExeHash 'D:\developer-cloud\infrastructure\security\tools\trivy-0.76.2\trivy_0.76.2_windows-64bit.zip' 'D:\developer-cloud\infrastructure\security\tools\trivy-0.76.2\trivy.exe' 'trivy.exe'
Test-ZipExeHash 'D:\developer-cloud\infrastructure\security\tools\syft-1.57.2\syft_1.57.2_windows_amd64.zip' 'D:\developer-cloud\infrastructure\security\tools\syft-1.57.2\syft.exe' 'syft.exe'
```

---

## 6. Network, Privacy & Existing Evidence Review

- **Network & Privacy:** `cosign verify-blob` requires outbound HTTPS (`443`) to Sigstore's public TUF trust-root CDN and Rekor transparency log to retrieve public root/intermediate certificates and verify SET/inclusion proofs. Only public release bundle metadata and SHA-256 digests are exchanged; no repository files, `.env`, database contents, credentials, or private SBOMs are uploaded.
- **Existing Evidence Review (`R1-A0`–`R1-A4`, `R1-S5`):**
  - `trivy.exe` and `syft.exe` were **never executed**; no Trivy DB was downloaded; no vulnerability or SBOM scan was run.
  - Publisher authentication remains `PENDING APPROVAL` (`SEC-AC05` in `POSTGRESQL_CONTAINER_SECURITY_TEST_MATRIX.md`, totals: `39` `PASS`, `7` `BLOCKED`, `2` `EVIDENCE GAP`, `1` `FAIL`, `1` `PENDING APPROVAL` = `50`).
  - Main PostgreSQL preservation evidence (`task-1205`, `9/9` Verify PASS, 100% fingerprint match) and `.gitignore` rules (`/infrastructure/security/tools/`, `/infrastructure/security/cache/`, `/infrastructure/security/reports/`) remain intact.
- **Remaining Evidence Gaps:**
  1. Owner approval of the bounded initial trust-anchor exception for `cosign-windows-amd64.exe` `v3.1.6` (see `POSTGRESQL_SECURITY_TRUST_ANCHOR_PROPOSAL.md`).
  2. Execution of `cosign.exe verify-blob` against Trivy `v0.76.2` and Syft `v1.57.2` once acquired.
  3. Downstream scanner execution (`R1-S0`–`R1-S4`), which remains blocked until publisher authentication passes.
