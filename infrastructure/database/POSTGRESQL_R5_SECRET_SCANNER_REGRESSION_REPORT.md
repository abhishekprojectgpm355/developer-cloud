# PostgreSQL R5 Secret Scanner Regression Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R5-R3` | **Date (UTC):** `2026-11-28` | **Status:** `10/10 PASS (SS-01..SS-16 PASS, GT-01..GT-12 PASS)`

- **Test Suite ([test-runtime-boundary.mjs](file:///d:/developer-cloud/infrastructure/database/scripts/test-runtime-boundary.mjs)):** **`10/10 PASS`** (~1,523ms):
  - Original `8/8` tests (`8` packaging controls + `14` containment assertions): **`PASS`**.
  - `SS-01` through `SS-16` (`~306ms`): **`16/16 PASS`** (`SS-01` reviewed variable template classified, `SS-02` hardcoded URL rejected, `SS-03` var user + literal pw rejected, `SS-04` literal user + var pw rejected, `SS-05` literal inside interpolation rejected, `SS-06` extra URL in same file rejected, `SS-07` extra URL on same line rejected, `SS-08` unapproved file rejected, `SS-09` changed SHA-256 invalidates exception, `SS-10` modified template rejected, `SS-11` raw `PGPASSWORD` rejected, `SS-12` private key header rejected, `SS-13` `.env.local` rejected, `SS-14` missing dir fails closed, `SS-15` linked dependency target scanned & rejected, `SS-16` separate rule `SECRET-KEY-01` in reviewed file rejected).
  - `GT-01` through `GT-12` (~806ms): **`12/12 PASS`** (DAG diamond accepted, shared dir secrets detected, ancestor cycle rejected, external link rejected post-internal-visit, broken junction fail-closed, mid-scan failure non-marking, fresh state between calls, relPath alias cannot inherit exception, .env in repeated-ref dir rejected).
  - **Build script SHA:** `D672DA2017A183144D568966CA0D7EF301E57D27FA020F62EA98ECF05EC20A54` (15,969 B).
  - **Test script SHA:** `A04AECE904F81F89FBCECD644C9C22977DBC46450FF8063EC24ACAAD48990781` (28,604 B).
