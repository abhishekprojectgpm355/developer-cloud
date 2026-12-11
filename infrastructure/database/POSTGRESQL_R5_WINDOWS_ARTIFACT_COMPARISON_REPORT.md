# PostgreSQL R5 Windows Artifact Comparison Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R5` | **Date (UTC):** `2026-11-28` | **Status:** `HOLD AT VALIDATE_ARTIFACT`

| Metric | `R5-A-R3` Artifact (`r5-a-r3-runtime-boundary`) | `R5-A-R5` Artifact (`r5-a-r5-runtime-boundary`) |
| --- | --- | --- |
| **Install Command** | `pnpm install --frozen-lockfile --prod --prefer-offline` | `pnpm install --frozen-lockfile --prod --offline` (**strict offline**) |
| **Install Result** | `exit 0` (`reused 119, downloaded 2`) | `exit 0` (`3.2s`, `reused 121, downloaded 0`) |
| **Runtime Lockfile SHA-256** | `446A4599ACA7167172EAF1B1A407EEC35AF07C229F886878375F19E648CACBE6` | `446A4599ACA7167172EAF1B1A407EEC35AF07C229F886878375F19E648CACBE6` |
| **Total Files** | `4,466` | `4,463` (`-3` `dist/tests/` files) |
| **Total Bytes** | `87,827,247` | `87,803,821` (`-23,426` bytes) |
| **`dist/tests/` Files** | `3` | `0` |
| **Store Packages / Licenses** | `121` (`101 MIT, 2 MIT-text, 7 Apache-2.0, 7 ISC, 2 BSD-3-Clause, 2 0BSD`) | `121` (identical lockfile & store packages) |
| **`validateRuntimeArtifact`** | Not run | **`exit 1`** on internal pnpm symlink `packages/database/node_modules/pg` |
