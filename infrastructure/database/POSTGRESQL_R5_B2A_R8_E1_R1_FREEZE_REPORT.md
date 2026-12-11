# PostgreSQL R5-B2A-R8-E1-R1 Freeze & Preservation Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-B2A-R8-E1-R1` | **Date (UTC):** `2026-11-29`  
**Final Status:** **`R5-B2A-R8-E1-R1 TARGETED SECURITY CORRECTIONS VALIDATED — LIVE EXECUTION APPROVAL PENDING`**

---

## 1. Frozen Script Hashes (Verified Before & After Execution)

| Script | Size (B) | SHA-256 | Status |
| --- | --- | --- | --- |
| `run-gate2-attestation-r8e1-r1.ps1` | `12,094` | `9B4DA6683343EE9494D394DBFC0F8D30AF8845DC955C6D5812ACE4BA71F0D587` | Frozen (new) |
| `test-r8e1-security-closure-r1.ps1` | `14,770` | `41248FD52CC2F5E1DF24D33C2A25EC92A3B4C30536575869E1F889EEE1C2C90E` | Frozen (new) |
| `run-gate2-attestation-r8e1.ps1` | `9,264` | `7CC0A7519481FD446E901FD4D8B30FC1E48ED3F2544B57B012E701C361197072` | Unchanged |
| `mock-http-handler-r8e1.ps1` | `2,984` | `757E08CB5B0272C974870511ECED912D4E52079BE2051EB657EAE35F94109D97` | Unchanged |
| `test-r8e1-security-closure.ps1` | `20,226` | `747241FEF918BC7DD07EC9CCD4B3F712BA55407FDDAE64985582B6AB0D7121B0` | Unchanged |
| `http-client-init.ps1` | `9,765` | `485CCC4B8F3E69C8DB7535B86AB1BB3DD9072A0D12CDB2C340129FADF25D7CBF` | Unchanged |
| `attestation-validator.ps1` | `3,661` | `113065FD40219DF65EC26B358EF85A43A4D8D830B2E9820CEAF2E9ED66765582` | Unchanged |
| `run-gate2-attestation.ps1` | `4,021` | `8B833063C1CC0ED21507AA1220FC586CF727C2238B7284F89758A8390AA7F389` | Unchanged |
| `discover-redirect-hosts.ps1` | `6,889` | `A86F485CC8BD85E194AB9810F0FA5476B9C34B2A20D66FB49A451A7FFA639457` | Unchanged |
| `test-redirect-discovery.ps1` | `6,312` | `18AE75A30221096F3D0CAF438C9E975FD686FD9D5F503685B0830CD3DC92F266` | Unchanged |
| `mock-http-handler.ps1` | `3,216` | `87DF45F18FC178ED00299644E15185EFE31C35F46A0A7FCF87DE1B34CAF1B57A` | Unchanged |

## 2. Main, Baselines & Retained Limitations

- **Main (`9949ec32...`):** `healthy`, `RestartCount=0`, `StartedAt=2026-11-29T14:54:44.3089875Z`, Docker inventory `4/4/4/2`, ports `55432`/`55433`/`4409` all `0` listeners.
- **Baselines:** DevLock (`A6D392F2...`), RtLock (`446A4599...`), ContentManifest (`F5A73E3F...`) unchanged.
- **Retained:** PostgreSQL progress `18/21 (85.7%)`; Security matrix `45 PASS / 4 EVIDENCE GAP / 1 FAIL`; `EXCEPTION ACCEPTED — PUBLISHER SIGNATURE UNVERIFIED`; Production deployment: `NO-GO`; live SLSA schema field names (`configSource.entryPoint` format) remain to be verified against the actual SLSA blob in R8-E2.
