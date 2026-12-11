# Release Qualification Register

| ID | Component | Impl Status | Verif Status | Blocker / Next Action |
| --- | --- | --- | --- | --- |
| `REQ-DB-LP` | DB Least-Privilege (`cloud_app`) | IMPLEMENTED | VERIFIED | None locally; verified denied UPDATE/DELETE (`42501`). |
| `REQ-TENANT` | Cross-Workspace Isolation | IMPLEMENTED | VERIFIED | None locally; cross-workspace rejected. |
| `REQ-API-BODY` | Streamed JSON 1 MiB Cap | IMPLEMENTED | VERIFIED | None locally; `main.ts` enforces 413 on overflow. |
| `REQ-AUTH-MFA` | Admin MFA (`TOTP` + Recovery) | IMPLEMENTED | VERIFIED | Enforce `ADMIN_MFA_ENFORCED=true` on Linux staging. |
| `REQ-EMAIL-REC` | AppAuth Email Verif & Reset | IMPLEMENTED | VERIFIED | External SMTP required for production. |
| `REQ-BILLING` | Ledger, Invoices, Webhooks | IMPLEMENTED | VERIFIED | Real gateway & tax registration pending; paid plans remain `DRAFT`. |
| `REQ-BACKUP-DR` | Backup & 15-Stage DR | IMPLEMENTED | PARTIAL | Offsite `restic` + full multi-service restore pending Linux staging. |
| `REQ-SANDBOX` | `gVisor` (`runsc`) Isolation | IMPLEMENTED | NOT EXECUTED | Requires Ubuntu 24.04 LTS Linux host. |
| `REQ-LIC` | Dependency License Inventory | IMPLEMENTED | VERIFIED | `396` resolved packages scanned; 0 SSPL/BUSL/AGPL; Linux image SBOM pending. |
| `REQ-SBOM-VULN` | `syft` SBOM & `trivy` Scan | PARTIAL | NOT EXECUTED | `pnpm audit` run (`3` `cross-spawn` Prisma CLI advisories); `syft`/`trivy` pending Linux. |
| `REQ-WEB-ONB` | Commercial Site & Onboarding | IMPLEMENTED | VERIFIED | Browser screenshots `NOT EXECUTED` locally. |
| `REQ-SH-DIGEST` | StudentHub Automatic Digest | IMPLEMENTED | VERIFIED | Preserved `779` historical `nightly-digest` jobs & `academic.daily_digest`. |
