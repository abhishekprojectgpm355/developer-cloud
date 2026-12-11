# PostgreSQL R5-B2A-R8-E2-R3 ATT Equivalence Report (F07)

**Checkpoint:** Sprint `0.2.4.9 — R5-B2A-R8-E2-R3`  
**Result:** `EQUIVALENCE VERIFIED — NO BEHAVIORAL WEAKENING`

## 1. File Metadata

| File | Size (Bytes) | SHA-256 |
| --- | ---: | --- |
| `test-attestation-validator.ps1` (legacy pre-R8-C) | 5,912 | `D04A87778DC44281E6F8F9C81A67712A9FB2898B0E7B3DF8972BDCAF3C60A733` |
| `test-att-revalidated.ps1` (active R8-C+) | 5,259 | `67085ECF9F381254D1D696E12C0D09E70B2C844CEEEBC2D23C0B00D414075957` |

## 2. Exact Behavioral Diff Analysis

1. **Dot-source path:** Replaced hardcoded absolute scratch path with `Join-Path $scratch 'attestation-validator.ps1'`.
2. **`ATT-01`..`ATT-06`, `ATT-08`..`ATT-12`:** Identical test inputs and security assertions (only inline variable consolidation and comment removal).
3. **`ATT-07`:**
   - Legacy: `_type = "x"` expecting `'Missing required statement fields'`.
   - Revalidated: `_type = "https://in-toto.io/Statement/v0.1"` (without `subject`) expecting `'Statement subject|Unsupported'`.
   - **Reason:** R8-C tightened `attestation-validator.ps1` to validate `_type` against `'https://in-toto.io/Statement/v0.1'` before checking `subject` (`EXT-07` separately tests invalid `_type`). Thus `ATT-07` continues to test missing required statement fields (`subject`) without weakening any assertion.

*(Full Base64 snapshots and raw diff are included in `POSTGRESQL_CONTAINER_SECURITY_REVIEW_BUNDLE_R5_B2A_R8_E2_R3.txt`.)*
