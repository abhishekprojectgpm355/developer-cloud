# PostgreSQL Security Publisher Verification Report (`R1-V3` – `R1-V5`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **PASS (`R1-V5` Gate Satisfied for Trivy `v0.76.2` & Syft `v1.57.2`)**

---

## 1. Trivy `v0.76.2` Publisher Authentication (`R1-V3`, `task-1269`, exit `0`)

- **Signed Artifact:** `D:\developer-cloud\infrastructure\security\tools\trivy-0.76.2\trivy_0.76.2_windows-64bit.zip` (`53,905,616` bytes, SHA-256 `691f737a7e5566a673c3a74dab9160552ec32101e953b659e5c77443d16dddb6`)
- **Bundle:** `trivy_0.76.2_windows-64bit.zip.sigstore.json` (`application/vnd.dev.sigstore.bundle.v0.3+json`)
- **Upstream Workflow & Tag Evidence:** `aquasecurity/trivy` tag `v0.76.2` -> commit `3f6334d223b52188324af3b9923b4249cd206652` (`task-1260`); official Trivy release docs specify `.github/workflows/reusable-release.yaml@refs/tags/<tag>` with GitHub Actions OIDC.
- **Exact Verification Command:**
  ```powershell
  & 'D:\developer-cloud\infrastructure\security\tools\cosign-v3.1.6\cosign.exe' verify-blob `
    'D:\developer-cloud\infrastructure\security\tools\trivy-0.76.2\trivy_0.76.2_windows-64bit.zip' `
    --bundle 'D:\developer-cloud\infrastructure\security\tools\trivy-0.76.2\trivy_0.76.2_windows-64bit.zip.sigstore.json' `
    --certificate-oidc-issuer 'https://token.actions.githubusercontent.com' `
    --certificate-identity 'https://github.com/aquasecurity/trivy/.github/workflows/reusable-release.yaml@refs/tags/v0.76.2'
  ```
- **Result:** Exit `0`, Output: `Verified OK`
- **Verified Identity & Issuer:** `https://github.com/aquasecurity/trivy/.github/workflows/reusable-release.yaml@refs/tags/v0.76.2` | `https://token.actions.githubusercontent.com`
- **Transparency-Log Evidence:** Rekor `logIndex=3693528468` (`hashedrekord/0.0.1`, `integratedTime=1793882839`), online Rekor verification enabled.
- **Zip-to-Executable Integrity:** Streaming SHA-256 of `trivy.exe` inside `trivy_0.76.2_windows-64bit.zip` matches extracted `trivy.exe`: `DD07ADF881A72B54D1A922191D62FA939938DF2155BE85A727DA93B67B24E617`.

---

## 2. Syft `v1.57.2` Publisher Authentication (`R1-V4`, `task-1269`, exit `0`)

- **Signed Artifact:** `D:\developer-cloud\infrastructure\security\tools\syft-1.57.2\checksums.txt` (`2,690` bytes, SHA-256 `73E421A829285BE9A2AF92D56FF93D8287C34F0515EAAC7C2081F06031CAB4BD`)
- **Bundle:** `syft_1.57.2_checksums.txt.sigstore.json` (`application/vnd.dev.sigstore.bundle.v0.3+json`)
- **Upstream Main-Branch Release Association (`task-1254`, `task-1260`):**
  - `anchore/syft` `v1.57.2/.github/workflows/release.yaml` uses `on: workflow_dispatch` (which runs on `refs/heads/main` and tags the latest `main` commit with the release tag).
  - GitHub tag `v1.57.2` points to commit `1a72047fd46c72e0a12ee77e24b23d2316753d08`, which matches the Fulcio certificate commit OID (`1.3.6.1.4.1.57264.1.3` = `1a72047fd46c72e0a12ee77e24b23d2316753d08`).
  - GitHub Release `v1.57.2` (`target_commitish=main`, `published=2026-11-16T20:05:41Z`) publishes `syft_1.57.2_checksums.txt` (`sha256:73e421a829285be9a2af92d56ff93d8287c34f0515eaac7c2081f06031cab4bd`) and `syft_1.57.2_windows_amd64.zip` (`sha256:0a10e03ffd124c304fd7e7491262dba2e5f68eb12378b106d7525146675b2e3a`).
- **Exact Verification Command (Exact Identity, No Broad Regex):**
  ```powershell
  & 'D:\developer-cloud\infrastructure\security\tools\cosign-v3.1.6\cosign.exe' verify-blob `
    'D:\developer-cloud\infrastructure\security\tools\syft-1.57.2\checksums.txt' `
    --bundle 'D:\developer-cloud\infrastructure\security\tools\syft-1.57.2\syft_1.57.2_checksums.txt.sigstore.json' `
    --certificate-oidc-issuer 'https://token.actions.githubusercontent.com' `
    --certificate-identity 'https://github.com/anchore/syft/.github/workflows/release.yaml@refs/heads/main'
  ```
- **Result:** Exit `0`, Output: `Verified OK`
- **Transparency-Log Evidence:** Rekor `logIndex=3933780006` (`hashedrekord/0.0.1`, `integratedTime=1794859476`), online Rekor verification enabled.
- **4-Step Manifest-to-Executable Chain:**
  1. `checksums.txt` passed `cosign verify-blob` (`Verified OK`).
  2. Exactly 1 matching entry found: `0a10e03ffd124c304fd7e7491262dba2e5f68eb12378b106d7525146675b2e3a  syft_1.57.2_windows_amd64.zip`.
  3. Local `syft_1.57.2_windows_amd64.zip` (`30,303,984` bytes) SHA-256 matches `0a10e03ffd124c304fd7e7491262dba2e5f68eb12378b106d7525146675b2e3a`.
  4. Streaming SHA-256 of `syft.exe` inside the zip matches extracted `syft.exe`: `5C9D2BA5AFFAE29C3C5BA5796AD28FC72780189FAFCB893544325902A298B17E` (`syft.exe` was authenticated via the signed `checksums.txt` manifest, not individually signed).
