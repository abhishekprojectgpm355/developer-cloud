# PostgreSQL R5-B2A-R8-E2 Preservation Report

**Checkpoint:** Sprint `0.2.4.9 — R5-B2A-R8-E2`  
**Verification Scope:** Pre-execution (`task-2619`) and post-execution preservation of frozen scripts, repository files, runtime-boundary artifacts, Docker inventory, Main PostgreSQL container, and listening ports.

## 1. Frozen Scratch Scripts (11/11 Unchanged)

All 11 frozen PowerShell scripts in `C:\Users\er.dev\.gemini\antigravity\brain\0ba65920-b36a-4ade-b121-9d8ee646c67c\scratch\` matched pre- and post-execution byte sizes and SHA-256 hashes (`POST_FROZEN_11_SCRIPTS_OK`):

| Script | Size (Bytes) | SHA-256 |
| --- | ---: | --- |
| `http-client-init.ps1` | 9,765 | `485CCC4B8F3E69C8DB7535B86AB1BB3DD9072A0D12CDB2C340129FADF25D7CBF` |
| `attestation-validator.ps1` | 3,661 | `113065FD40219DF65EC26B358EF85A43A4D8D830B2E9820CEAF2E9ED66765582` |
| `test-bin-pipeline.ps1` | 10,575 | `C5F8A0A815DA24D45D7C4C378FB42F61165DE0E28FCCDA64997318CC142D2BF8` |
| `test-redirect-security.ps1` | 10,929 | `1B8A42FDC5BE48C5A6B12FABDCF8BA4E41001B211529F175CCD5EF6D9C4A2C94` |
| `test-attestation-extended.ps1` | 9,029 | `9EA081608E506D8C5FD9FF559D9133BE7BB63C531B86B47BD1F59F44577BBDAD` |
| `discover-redirect-hosts.ps1` | 6,889 | `A86F485CC8BD85E194AB9810F0FA5476B9C34B2A20D66FB49A451A7FFA639457` |
| `test-redirect-discovery.ps1` | 6,312 | `18AE75A30221096F3D0CAF438C9E975FD686FD9D5F503685B0830CD3DC92F266` |
| `run-gate2-attestation-r8e1.ps1` | 9,264 | `7CC0A7519481FD446E901FD4D8B30FC1E48ED3F2544B57B012E701C361197072` |
| `test-r8e1-security-closure.ps1` | 20,226 | `747241FEF918BC7DD07EC9CCD4B3F712BA55407FDDAE64985582B6AB0D7121B0` |
| `run-gate2-attestation-r8e1-r1.ps1` | 12,094 | `9B4DA6683343EE9494D394DBFC0F8D30AF8845DC955C6D5812ACE4BA71F0D587` |
| `test-r8e1-security-closure-r1.ps1` | 14,770 | `41248FD52CC2F5E1DF24D33C2A25EC92A3B4C30536575869E1F889EEE1C2C90E` |

## 2. Configuration, Scripts, and Authoritative Bundle

- `d:\developer-cloud\.env`: `853` bytes, `SHA256=0859AF32DEE14929D8056CDC6DD650F78AACF926E840959CEC0131E168ED8881`
- `d:\developer-cloud\infrastructure\database\config\pg_hba.conf`: `909` bytes, `SHA256=98C8B1885C7B43DDE6DB0D1A64653387C578ADB30667BED67D0A8CA1EDA8C486`
- `d:\developer-cloud\infrastructure\database\config\postgresql.conf`: `934` bytes, `SHA256=AD9E1A07B4EA0745741CA3012518323039768FE173CBDA07989A5B039E8CF9DD`
- `d:\developer-cloud\infrastructure\database\scripts\build-runtime-boundary.mjs`: `16,286` bytes, `SHA256=2C06869442EB9D59176148B8FE9FD7A923526FFE81C73D83950B17F25F4FE9E0`
- `d:\developer-cloud\infrastructure\database\scripts\test-runtime-boundary.mjs`: `35,202` bytes, `SHA256=3EBBD6B191D568E339BA1852C8D6083B87029B600D071190768E8669EB251742`
- `d:\developer-cloud\infrastructure\database\POSTGRESQL_CONTAINER_SECURITY_REVIEW_BUNDLE_R5_B2A_R8_E1_R1.txt`: `92,704` bytes, `SHA256=65ED0440409C552969406A6EB1F9ACDE221BA1B10C3451CEDAEB74396B4B09B0`

## 3. Docker, Main PostgreSQL, and Ports

- **Main Container (`developer-cloud-postgres-1`):** `9949ec321b2e5d6d88bea6f46e1ed8a78b68169695d7816b3af22144c0a2ab56`
  - Image: `postgres:17-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7`
  - StartedAt: `2026-11-29T14:54:44.3089875Z`
  - RestartCount: `0`
  - Health: `healthy`
- **Docker Inventory:** `Containers=4 Volumes=4 Networks=4 Images=2`
- **TCP Listeners:** `Port 55432 = 0`, `Port 55433 = 0`, `Port 4409 = 0`
- **Read-Only Main DB Role Check:** `RoleCredFP=ad18b4edde8b82ffb5d2c53bb86b65178646bc74881e4fff758086bb9fa76ef3` (non-system schemas empty).
