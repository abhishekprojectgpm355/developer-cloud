# PostgreSQL Security Remediation Plan (`R1` – `R6`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **R5-A INDEPENDENT RUNTIME BOUNDARY VALIDATED — LINUX PACKAGING APPROVAL PENDING** *(See `POSTGRESQL_R5_INDEPENDENT_RUNTIME_BOUNDARY_DESIGN.md`, `POSTGRESQL_R5_A_R3_TEST_MATRIX.md`, `POSTGRESQL_R5_LINUX_PACKAGING_PROPOSAL.md`)*

---

## R1 — Security Tooling Acquisition & Scanning (`COMPLETE`)

- **Completed:** Cosign `v3.1.6` (trust-anchor bootstrap), Trivy `v0.76.2` (`R1-S0` DB prep, `R1-S1` image CVE scan, `R1-C1` `trivy config` `exit 0`), Syft `v1.57.2` (`R1-S2` image SBOM, `R1-S3` workspace/database SBOM), `R1-C2` dependency closures, `R1-C3` lightweight copyright/license collection (`155/155` `/usr/share/doc/*/copyright` present).
- **ScanCode Toolkit / Python:** Remain unauthorized.

## R2 — Vulnerability Remediation (`PROPOSED`)
- Address `SEC-F07`: review `621` Trivy findings (`4` Critical, `141` High) on `postgres:17-bookworm@sha256:1eff563f...`; test updated digest or `postgres:17-alpine` on disposable `E2EFresh` / `PrismaTest` first.

## R3 — Container Hardening (`ISOLATED VALIDATION COMPLETE — R3-R1`)
- Isolated hardened `postgres:17.12-trixie` validation (`cap_drop: [ALL]` + minimal `cap_add`, `pids_limit: 100`, `read_only: true` + `tmpfs`) passed (`25 PASS, 1 EVIDENCE GAP` `R3-AC21`), ownership-preserving restore verified (`100% MATCH`), cleanup verified, and `Main Verify 9/9 PASS` (`14.60s`). Main remediation remains pending `R5` approval.

## R4 — License Compliance & Attribution (`PROPOSED`)
- Publish `THIRD_PARTY_NOTICES.txt` (`caniuse-lite` CC-BY-4.0, PostgreSQL, Apache-2.0, MIT, BSD) and Debian GPL/LGPL source-offer procedures.

## R5 — Production Dependency Isolation (`PROPOSED`)
- Address `SEC-F04`: exclude `prisma`, `@prisma/studio-core`, and `elkjs@0.11.1` from production runtime `node_modules` and verify on built production artifact.

## R6 — Secret Exposure Remediation (`PROPOSED`)
- Retain `.env*` `.gitignore` controls; consider `gitleaks` before initial Git commit.
