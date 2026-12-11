# PostgreSQL Container Security & Commercial License Audit Report

**Project:** Developer Cloud  
**Sprint:** `0.2.4.9` — PostgreSQL Container Security & Commercial License Audit  
**Status:** **`R3 ISOLATED HARDENING VALIDATION COMPLETE — R5 APPROVAL PENDING`** *(Runtime matrix reconciled to `19 PASS, 1 EVIDENCE GAP`; R3 hardening matrix `25 PASS, 1 EVIDENCE GAP`; Security audit matrix `45 PASS, 4 EVIDENCE GAP, 1 FAIL`; Main PostgreSQL untouched)*  
**Accepted PostgreSQL Progress:** `18/21` (held; production deployment unauthorized)  
**Date (UTC):** `2026-11-28`

---

## 1. Publisher Authentication & Tooling (`R1-V1` – `R1-V5`)

- **Cosign `v3.1.6`** (`0a5abb35f16b18266d6f3991cb69f8933c4449c1eafb475ae57bde554b273ddf`, `Apache-2.0`, Authenticode `NotSigned`): Acquired under bounded single-artifact trust-anchor exception (`task-1260`).
- **Trivy `v0.76.2`** (`trivy.exe` `DD07ADF881A72B54D1A922191D62FA939938DF2155BE85A727DA93B67B24E617`, `Apache-2.0`): `cosign verify-blob` `Verified OK` (`exit 0`, Rekor `logIndex=3693528468`, identity `https://github.com/aquasecurity/trivy/.github/workflows/reusable-release.yaml@refs/tags/v0.76.2`, `task-1269`).
- **Syft `v1.57.2`** (`syft.exe` `5C9D2BA5AFFAE29C3C5BA5796AD28FC72780189FAFCB893544325902A298B17E`, `Apache-2.0`): `checksums.txt` `cosign verify-blob` `Verified OK` (`exit 0`, Rekor `logIndex=3933780006`, identity `https://github.com/anchore/syft/.github/workflows/release.yaml@refs/heads/main`, tag `v1.57.2` commit `1a72047fd46c72e0a12ee77e24b23d2316753d08`, `task-1269`).
- **ScanCode Toolkit & Python:** Remain **`NOT INSTALLED / UNAUTHORIZED`**.

## 2. Image & Workspace Scan Summary (`R1-S0` – `R1-S4`, `task-1277`)

- **Trivy DB (`R1-S0`):** `trivy-db:2`, `UpdatedAt=2026-11-28T07:04:51.381284779Z` (`3.19` hours old, within 24h policy).
- **Trivy PostgreSQL Image Scan (`R1-S1`):** `postgres:17-bookworm@sha256:1eff563f...` -> **`621`** findings (`CRITICAL=4`, `HIGH=141`, `MEDIUM=242`, `LOW=200`, `UNKNOWN=34`) across `debian 12.15` (`560`) and `usr/local/bin/gosu` (`61`). All Critical and High findings are individually assessed in `POSTGRESQL_VULNERABILITY_FINDINGS_REGISTER.md`.
- **Syft SBOMs (`R1-S2`, `R1-S3`):**
  - Image SBOM (`syft-postgres-image.spdx.json`): **`169`** SPDX packages (`156` `pkg:deb/*`, `4` `pkg:golang/*`).
  - Workspace lockfile SBOM (`syft-workspace-lockfile.spdx.json`): **`342`** SPDX packages.
  - Database package SBOM (`syft-database-pkg.spdx.json`): **`1`** SPDX package (`packages/database`; production runtime image not built yet).
- **Trivy Infrastructure Config Scan (`R1-C1`):** Corrected `trivy.exe config` exited `0` (`trivy-infra-config.json`, `263` bytes, SHA-256 `314B2655757477A210DB2F0D5AB294DE3344123BFCEB85802E1B9744EA7D0C30`, `Detected config files num=0`); manual Compose/PostgreSQL review (`SEC-F02`, `SEC-F03`) remains authoritative.

## 3. Matrix & Main Preservation Summary

- **50-Control Matrix:** `45` `PASS`, `0` `BLOCKED`, `4` `EVIDENCE GAP` (`SEC-AC23`, `SEC-AC24`, `SEC-AC32`, `SEC-AC43`), `1` `FAIL` (`SEC-AC31`), `0` `PENDING APPROVAL`.
- **Main Preservation (`R3-R1` Final, `task-1693`):** 100% historical fingerprint match (`3c87edd7...`, `6e857983...`, `37313387...`); `Main Verify 9/9 PASS` (`14.60s`).
