# PostgreSQL R5 Offline Regression Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A10` / `R5-A-R3-I` | **Date (UTC):** `2026-11-28` | **Status:** `PASS (OFFLINE)`

## 1. Executed Offline Checks (`task-1941`)

- **Database Unit Tests:** `10/10 PASS`
- **API Unit Tests:** `8/8 PASS`
- **HTTP Helper Tests (`test-http-health-helper.mjs`):** `1/1 PASS`
- **Runtime Boundary Packaging Tests (`test-runtime-boundary.mjs`):** `3/3 PASS`
- **Source-Only Reproducibility (`test-source-only-reproducibility.ps1`):** `PASS` (`PR-05 clean source-only workspace reproducibility proof succeeded`)
- **PowerShell AST & Migration Selector Dry-Run (`R5-A6`):** `PASS` (`Fixture` & `FixtureFail`)
- **Live Transaction / Pool / Health Tests:** Remain `PENDING LIVE VERIFICATION` (`R5-C`).
