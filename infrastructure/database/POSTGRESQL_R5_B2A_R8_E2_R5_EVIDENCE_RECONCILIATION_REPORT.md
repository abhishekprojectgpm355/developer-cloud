# PostgreSQL R5-B2A-R8-E2-R5 Evidence Reconciliation Report

**Checkpoint:** Sprint `0.2.4.9 — R5-B2A-R8-E2-R5`

## 1. Reconciliation of the Four Failed R8-E2-R4 Bundle-Generation Attempts

All 4 failed `run_command` attempts during R8-E2-R4 bundle creation occurred locally with zero network or filesystem side effects:

| Timestamp (UTC) | Call | Exit Code | Failure Reason | Subsequent Action | Affected Files |
| --- | --- | ---: | --- | --- | --- |
| `2026-11-30T01:08:18Z` | sync `run_command` | `1` | Filename typo (`...quarined.json` instead of `...quarantined.json`) in `Get-Item -LiteralPath` | Re-ran with `Join-Path` (still had `quarined` typo) | None |
| `2026-11-30T01:08:35Z` | sync `run_command` | `1` | Filename typo (`...quarined.json` instead of `...quarantined.json`) in `Join-Path` | Listed `$qDir` (`01:08:46Z` exit `0`) confirming `...quarantined.json` | None |
| `2026-11-30T01:09:00Z` | sync `run_command` | `1` | Filter typo (`*.quarined.json`) returned `$null` | Re-ran with `Where-Object { $_.Name -like '*.quarined.json' }` | None |
| `2026-11-30T01:09:14Z` | sync `run_command` | `1` | `Where-Object` typo (`*.quarined.json`) returned `$null` | Used `$_.Name -ne 'r5-b2a-node-slsa-diagnostic.json'` (`01:09:27Z` exit `0`), creating `10,331` B bundle | `POSTGRESQL_CONTAINER_SECURITY_REVIEW_BUNDLE_R5_B2A_R8_E2_R4.txt` |

## 2. Network Request Accounting & `imagetools` Distinction

- **Observed Facts (R8-E2-R4 `task-2823`):** Single invocation (`2026-11-30T01:06:46.2853535Z`–`01:07:00Z`), exit `1`, quarantined SLSA (`26,356` B) + diagnostic JSON (`1,956` B), accepted dir empty (`ItemCount=0`).
- **Source-Derived Request Limits (`Invoke-LiveDiagnosticSlsaR8E3`):**
  - `docker buildx imagetools inspect` (2 CLI calls: index + attestation manifest; registry manifest/index inspection, separate from blob HTTP client).
  - Up to 1 registry token request (`Get-RegistryPullTokenBounded`).
  - Up to 1 registry SLSA blob request (`Invoke-RegistryBlobGetBytes`).
  - Up to 1 approved CDN redirect (`production.cloudfront.docker.com`).
  - `0` SPDX requests.

## 3. Markdown Embedding Encoding Transformation

When embedding Markdown or JSON files into `.txt` review bundles via `[System.IO.File]::WriteAllText($bundlePath, $sb.ToString(), (New-Object System.Text.UTF8Encoding($false)))`, `Get-Content -Raw` reads UTF-8 text into .NET UTF-16 strings and `StringBuilder.AppendLine` appends `\r\n` (Windows CRLF) between wrapper headers while writing the bundle as UTF-8 without BOM. Original `.md` and `.json` files on disk are not modified.

## 4. Preservation Summary

- All frozen scripts, lockfiles, runtime-boundary scripts, protected configs (`.env`, `pg_hba.conf`, `postgresql.conf`), Main container (`9949ec321b2e5d6d88bea6f46e1ed8a78b68169695d7816b3af22144c0a2ab56`, `healthy`), Docker inventory (`4/4/4/2`), and empty accepted dir (`ItemCount=0`) remain unchanged.
