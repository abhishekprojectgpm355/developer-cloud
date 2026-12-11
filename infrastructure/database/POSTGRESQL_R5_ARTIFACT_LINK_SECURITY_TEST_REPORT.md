# PostgreSQL R5 Artifact Link Security Test Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R5-R1` | **Date (UTC):** `2026-11-28` | **Status:** `8/8 PASS (497.22ms)`

## 1. Regression Suite Summary ([test-runtime-boundary.mjs](file:///d:/developer-cloud/infrastructure/database/scripts/test-runtime-boundary.mjs))

- Existing `7/7` tests (`8/8` packaging security controls): **`PASS`** (`Test B` updated to assert `escapes runtime boundary` on external junction).
- New `R5-A-R5-R1 containment regression suite (14 assertions)`: **`PASS`** (`72.88ms`):
  1. Normal internal file accepted (`apps/api/dist/main.js`)
  2. Legitimate internal dependency link accepted (`pg-internal` -> `.pnpm/pg`)
  3. Legitimate internal directory junction accepted (real Windows junction)
  4. External symlink/junction rejected
  5. External junction rejected (`pg-ext`)
  6. Broken link rejected (`pg-broken`)
  7. Sibling directory with matching root-name prefix rejected (`../art-sibling/evil.js`)
  8. Parent traversal outside root rejected (`../../outside.js`)
  9. Different-drive escape rejected (`D:\artifact` vs `E:\other\file.js`)
  10. Circular link safely rejected (`Circular link detected`)
  11. Intermediate-directory link escape rejected (`inter-escape/ext.js`)
  12. Unexpected root redirection rejected (`Unexpected root redirection`)
  13. Filesystem resolution error fails closed (`does/not/exist.js`)
  14. Application-owned `dist` link rejected (`allowInternalLinks: false`)
