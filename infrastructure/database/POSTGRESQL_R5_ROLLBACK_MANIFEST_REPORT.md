# PostgreSQL R5 Rollback Manifest Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A1` / `R5-A14` | **Date (UTC):** `2026-11-28` | **Status:** `READY (NOT EXECUTED)`

## 1. Snapshot Location & Integrity

- **Ignored Snapshot Directory:** `infrastructure/security/reports/r5-a-rollback-snapshot/` (ignored by `.gitignore` `/infrastructure/security/reports/`).
- **Manifest SHA-256:** `D67DCE3D24B120B678488C8D6CA20A2E3BA470077301A20A0CED0BE912391A7F` (`16` files).
- **Exclusions:** Zero `.env*`, passwords, database dumps, or unrelated source files included.
- **Preserved Prior Bundles:** [POSTGRESQL_CONTAINER_SECURITY_REVIEW_BUNDLE.txt](file:///d:/developer-cloud/infrastructure/database/POSTGRESQL_CONTAINER_SECURITY_REVIEW_BUNDLE.txt) (`261,271` B, `0530805B...`) & [POSTGRESQL_CONTAINER_SECURITY_REVIEW_BUNDLE_R5_A.txt](file:///d:/developer-cloud/infrastructure/database/POSTGRESQL_CONTAINER_SECURITY_REVIEW_BUNDLE_R5_A.txt) (`146,082` B, `3E770D78...`) verified unchanged.
- **Recovery Checkpoint Snapshot (`R5-A-R1-A`):** `infrastructure/security/reports/r5-a-r1-recovery-snapshot/` (`6` files, `ManifestSHA256=2D93B1524C51DCDE60AEE64BA4A4E85D9B4C9FA25E4451A60C1853E6CEF7928C`).

## 2. Rollback Procedure (If Requested)

1. Remove `packages/database-migrations/`.
2. Restore the `16` snapshot files from `infrastructure/security/reports/r5-a-rollback-snapshot/` to their original paths and verify SHA-256 against `ROLLBACK_MANIFEST.txt`.
3. Run `pnpm install --frozen-lockfile --prefer-offline`.
