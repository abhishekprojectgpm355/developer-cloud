# PostgreSQL R5-B2A-R8-C Attestation Compatibility Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-B2A-R8-C` / `R5-B2A-R8-C-R1` | **Date (UTC):** `2026-11-29`

---

## 1. Large JSON Compatibility (`> 2,097,152` Chars)

- Tested existing `ConvertFrom-Json` against a `2,200,255`-character (`2,200,255` B) synthetic valid SPDX-shaped statement:
  - Result: **`EXISTING_PARSER_LARGE_RESULT=SUCCEEDED`** (`EXT-01` also `PASS`).
- Per §9, `ConvertFrom-Json` is retained (no `JavaScriptSerializer` replacement needed). Previously suspected 2 MB `MaxJsonLength` failure was not reproduced in this Windows PowerShell `5.1.19041.6456` environment. Live SPDX attestation remains unvalidated until approved Gate 2.
- **Duplicate-key note:** `ConvertFrom-Json` uses last-wins key overwriting and does not reject duplicate JSON keys.

## 2. Strengthened Statement-Envelope Validation (`attestation-validator.ps1`)

- Validates statement envelope (`_type === 'https://in-toto.io/Statement/v0.1'`, `predicateType`, non-empty `subject` array of objects with non-empty string `name` + `digest.sha256` 64-hex, `predicate` as `PSCustomObject` allowing `{}`).
- **Limitation:** This validates the in-toto statement envelope and subject binding, NOT full SLSA v0.2 or SPDX-2.3 predicate schemas.
