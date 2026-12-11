# PostgreSQL R5 Content Integrity Baseline Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A Final Baseline Closure` | **Date (UTC):** `2026-11-29`  
**Target Artifact:** `d:\developer-cloud\infrastructure\security\reports\r5-a-r5-runtime-boundary\`  
**Manifest Format Version:** `1.0.0`

---

## 1. Historical Integrity Limitation (Preserved)

- **Historical Metadata Fingerprint:** `EF99EE13DF75E254AC75850DB191FA2361E95215C47395385D0C6F3BBB06C8DD`
- **Limitation:** This historical fingerprint hashed `relativePath|byteLength` only, NOT file contents. The R5-A-R5-R3 mismatch (`34CB93DA...`) resulted from two extra spaces before `|` and an omitted trailing newline.
- **Retained Historical Gaps:** Historical file-content integrity and historical dependency-link integrity are **not** retroactively claimed.

---

## 2. Fresh Content-Based Artifact Baseline

### Stored Manifest Files (Outside Artifact, Ignored Evidence Directory)
- **Before Validation:** `infrastructure/security/reports/r5-a-final-baseline-content-manifest-before.json`
- **After Validation:** `infrastructure/security/reports/r5-a-final-baseline-content-manifest-after.json`

### Manifest Generation Command
```powershell
node C:\Users\er.dev\.gemini\antigravity\brain\0ba65920-b36a-4ade-b121-9d8ee646c67c\scratch\generate-content-manifest.mjs d:\developer-cloud\infrastructure\security\reports\r5-a-final-baseline-content-manifest-before.json
```

### Serialization & Metadata Rules
- **File records:** `{ relativePath, byteLength, sha256 }` (actual file content SHA-256, uppercase hex), sorted deterministically by `relativePath`.
- **Link records:** `{ logicalRelativePath, linkType, canonicalRelativeTarget, containment, broken }`, sorted deterministically by `logicalRelativePath`.
- **Encoding:** Explicit UTF-8 JSON (2-space indent, `\n` LF line endings, trailing `\n`).
- **Excluded metadata:** `timestamps`, `absolutePaths`, `fileModes`, `hardLinkIds`, `uid`, `gid` (portable digest contains zero machine-specific paths or timestamps).
- **Fail-closed:** Fails on unreadable files, broken links, unsupported entry types, or boundary escapes.

---

## 3. Before / After Validation Verification

| Metric | Before Validation | After Validation | Match |
| --- | --- | --- | --- |
| **Physical Regular Files** | `4,463` | `4,463` | ✅ |
| **Total Bytes** | `87,803,821` | `87,803,821` | ✅ |
| **Physical Dependency Links** | `319` | `319` | ✅ |
| **External Links** | `0` | `0` | ✅ |
| **Broken Links** | `0` | `0` | ✅ |
| **Added / Removed / Modified Entries** | — | `0 / 0 / 0` | ✅ |
| **Content Manifest SHA-256** | `F5A73E3F437CF2A4D94613EEA7590FFC9DBA8CCDBAD5BCAE0F9400E0DA35F479` | `F5A73E3F437CF2A4D94613EEA7590FFC9DBA8CCDBAD5BCAE0F9400E0DA35F479` | ✅ **EXACT MATCH** |
