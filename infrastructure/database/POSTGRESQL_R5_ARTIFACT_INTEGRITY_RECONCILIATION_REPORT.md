# PostgreSQL R5 Artifact Integrity Reconciliation Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A Final Evidence Reconciliation` | **Date (UTC):** `2026-11-29`  
**Target Artifact:** `d:\developer-cloud\infrastructure\security\reports\r5-a-r5-runtime-boundary\`  
**Result:** **HISTORICAL MANIFEST SHA-256 REPRODUCED (`EF99EE13...`) — FILE-CONTENT HASH INTEGRITY GAP RETAINED**

---

## 1. Exact Original Manifest-Generation Command (Recovered from R5-A-R5-R2 History)

Recovered verbatim from conversation transcript (`step_index: 2068`, `2026-11-28T12:47:53Z`, output at `step_index: 2070`, `2026-11-28T12:48:17Z`):

```powershell
$ErrorActionPreference = 'Stop'
$root = 'd:\developer-cloud'
$r5Dir = Join-Path $root 'infrastructure\security\reports\r5-a-r5-runtime-boundary'
$r5Files = Get-ChildItem -Path $r5Dir -Recurse -File | Sort-Object FullName
$r5Bytes = ($r5Files | Measure-Object -Property Length -Sum).Sum
$manifestLines = $r5Files | ForEach-Object {
    $rel = $_.FullName.Substring($r5Dir.Length + 1).Replace('\','/')
    "$rel|$($_.Length)"
}
$manifestBytes = [System.Text.Encoding]::UTF8.GetBytes(($manifestLines -join "`n") + "`n")
$sha = [System.Security.Cryptography.SHA256]::Create()
$manifestHash = ([System.BitConverter]::ToString($sha.ComputeHash($manifestBytes))).Replace('-','')
Write-Output ("R5Artifact: Files=$($r5Files.Count) | Bytes=$r5Bytes | DeterministicManifestSHA256=$manifestHash")
```

### Verification Run (2026-11-29T14:59:30Z)

Running the exact original R5-A-R5-R2 command against `r5-a-r5-runtime-boundary/` produced:

```
EXACT_R5_A_R5_R2_REPRO: Files=4463 | Bytes=87803821 | DeterministicManifestSHA256=EF99EE13DF75E254AC75850DB191FA2361E95215C47395385D0C6F3BBB06C8DD
```

- **Expected Historical SHA-256:** `EF99EE13DF75E254AC75850DB191FA2361E95215C47395385D0C6F3BBB06C8DD`
- **Reproduced SHA-256:** `EF99EE13DF75E254AC75850DB191FA2361E95215C47395385D0C6F3BBB06C8DD`
- **Match:** **EXACT BIT-FOR-BIT MATCH**

---

## 2. Methodology Comparison (R5-A-R5-R2 vs R5-A-R5-R3)

Why R5-A-R5-R3 reported `34CB93DAE72AE195B11BFBF22F64E35F0FF58BAA275A8EF3CB75362A71161F44` instead of `EF99EE13...`:

| Dimension | R5-A-R5-R2 Original Methodology | R5-A-R5-R3 Divergent Methodology |
| --- | --- | --- |
| **Relative path normalization** | `$_.FullName.Substring($r5Dir.Length + 1).Replace('\','/')` | `$_.FullName.Substring($r5Dir.Length + 1).Replace('\','/')` |
| **File ordering** | `Sort-Object FullName` | `Sort-Object FullName` |
| **Per-file content hashes** | **None** (`relativePath\|byteLength` only) | **None** (`relativePath  \|byteLength` only) |
| **Text encoding** | UTF-8 (`[System.Text.Encoding]::UTF8.GetBytes`) | UTF-8 (`[System.Text.Encoding]::UTF8.GetBytes`) |
| **Line endings** | LF (`"`n"`) **with trailing `"`n"`** | LF (`"`n"`) **without trailing `"`n"`** |
| **Separators** | Single pipe `\|` (`"$rel|$($_.Length)"`) | Two spaces + pipe `  \|` (`"$rel  |$($_.Length)"`) |
| **Symbolic link handling** | `Get-ChildItem -Recurse -File` (without `-FollowSymlink`) skips symlinks | Same |
| **Junction handling** | `Get-ChildItem -Recurse -File` skips NTFS junctions (4,463 physical files) | Same |
| **Duplicate canonical file handling** | Not applicable (junctions skipped; physical files enumerated once) | Same |
| **Resulting SHA-256** | `EF99EE13DF75E254AC75850DB191FA2361E95215C47395385D0C6F3BBB06C8DD` | `34CB93DAE72AE195B11BFBF22F64E35F0FF58BAA275A8EF3CB75362A71161F44` |

---

## 3. Integrity Assessment & Retained Evidence Gap

1. **Path-and-size manifest integrity:** **REPRODUCED.** Every one of the `4,463` physical file paths and byte lengths (`87,803,821` bytes total) matches the R5-A-R5-R2 baseline exactly.
2. **Per-file content hash gap:** Neither R5-A-R5-R2 nor R5-A-R5-R3 recorded per-file SHA-256 content hashes in an artifact manifest file. While the path-and-size manifest (`EF99EE13...`) is reproduced and `OWNERSHIP_MANIFEST.txt` + `pnpm-lock.yaml` (`446A4599...`) + `config.js` (`9F37EF99...`) hashes are verified, **matching file paths, counts, and byte lengths alone do not cryptographically prove unchanged file contents for all 4,463 files** if a same-length in-place mutation had occurred.
3. **Link-level historical gap:** No historical link manifest existed prior to R5-A-R5-R3; current read-only link inventory (`319` physical links, `0` external, `0` broken) is recorded in [POSTGRESQL_R5_DEPENDENCY_LINK_MANIFEST.md](file:///d:/developer-cloud/infrastructure/database/POSTGRESQL_R5_DEPENDENCY_LINK_MANIFEST.md).
4. **Conclusion:** Retain `EF99EE13DF75E254AC75850DB191FA2361E95215C47395385D0C6F3BBB06C8DD` as the canonical path-and-size baseline; retain a **per-file content-hash & historical link-manifest evidence gap** for artifact integrity acceptance.
