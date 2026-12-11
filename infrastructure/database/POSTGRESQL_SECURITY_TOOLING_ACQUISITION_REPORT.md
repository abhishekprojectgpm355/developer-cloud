# PostgreSQL Security Tooling Acquisition Report (`R1-A0` – `R1-A4`, `R1-V1` – `R1-V5`)

**Sprint:** `0.2.4.9` | **Status:** **`ACQUIRED & PUBLISHER-AUTHENTICATED`** (`trivy` `v0.76.2`, `syft` `v1.57.2`, `cosign` `v3.1.6`) | **Date (UTC):** `2026-11-28`

---

## 1. Acquisition & Authentication Summary

- **R1-A0 / R1-V0 (Preflight — PASS, `task-1189`, `task-1254`):** `WinFreeGiB=2.04`, `C_FreeGiB=156.22`, `D_FreeGiB=8.46`; Main Verify `9/9` (`14.49s`).
- **R1-A2 (`.gitignore` — PASS, `task-1198`):** `/infrastructure/security/tools/`, `/infrastructure/security/cache/`, `/infrastructure/security/reports/` ignored and verified via `git check-ignore` (`.gitignore` SHA-256 `D2E6DE2429A8C0131DB69654E82A38F53D07C675B38822BABC9215C78AFD2194`).
- **R1-V1 / R1-V2 (Cosign `v3.1.6` Trust-Anchor Bootstrap — PASS, `task-1260`):**
  - `D:\developer-cloud\infrastructure\security\tools\cosign-v3.1.6\cosign.exe` (`192,786,944` bytes, SHA-256 `0a5abb35f16b18266d6f3991cb69f8933c4449c1eafb475ae57bde554b273ddf`, `Apache-2.0`, Authenticode `NotSigned`).
  - Acquired under bounded single-artifact trust-anchor exception; `cosign.exe version` returned `v3.1.6` (`exit 0`).
- **R1-A3 / R1-V3 (Trivy `v0.76.2` — PASS, `task-1198`, `task-1269`):**
  - `trivy_0.76.2_windows-64bit.zip` (`53,905,616` bytes, SHA-256 `691f737a7e5566a673c3a74dab9160552ec32101e953b659e5c77443d16dddb6`) passed `cosign verify-blob` (`Verified OK`, `exit 0`).
  - Extracted `trivy.exe` (`179,937,280` bytes, SHA-256 `DD07ADF881A72B54D1A922191D62FA939938DF2155BE85A727DA93B67B24E617`) verified against zip entry.
- **R1-A3 / R1-V4 (Syft `v1.57.2` — PASS, `task-1198`, `task-1269`):**
  - `checksums.txt` (`2,690` bytes, SHA-256 `73E421A829285BE9A2AF92D56FF93D8287C34F0515EAAC7C2081F06031CAB4BD`) passed `cosign verify-blob` (`Verified OK`, `exit 0`).
  - `syft_1.57.2_windows_amd64.zip` (`30,303,984` bytes, SHA-256 `0a10e03ffd124c304fd7e7491262dba2e5f68eb12378b106d7525146675b2e3a`) and extracted `syft.exe` (`89,475,072` bytes, SHA-256 `5C9D2BA5AFFAE29C3C5BA5796AD28FC72780189FAFCB893544325902A298B17E`) verified against the authenticated manifest and zip entry.
- **ScanCode Toolkit & Python:** Remain **`NOT INSTALLED / UNAUTHORIZED`**.
