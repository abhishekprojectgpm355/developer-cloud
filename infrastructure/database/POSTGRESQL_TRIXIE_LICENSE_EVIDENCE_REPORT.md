# PostgreSQL Trixie Candidate License Evidence Report (`R2-C12`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **COLLECTED (READ-ONLY; ScanCode Not Installed)**

- **Debian 13 (`trixie`) Package Copyrights (`steps/1580`):** `TrixieDpkgCount=145`, `CopyrightPresent=145`, `Missing=[]` (down from `155` in Bookworm).
- **Gosu Provenance:** `/usr/local/bin/gosu` `1.20 (go1.24.6 on linux/amd64; gc)`, `license: Apache-2.0` (`tianon/gosu`).
- **Key Library Shifts vs. Bookworm:** `libicu72` -> `libicu76`, `libssl3` -> `libssl3t64` (`Apache-2.0`), `libc6` `2.36` -> `2.41` (`LGPL-2.1+`), `postgresql-17` (`PostgreSQL` License).
- **Obligations:** Internal hosted execution triggers no GPL/LGPL source redistribution; image redistribution requires Debian copyright/notice & source-offer compliance (`R4`). Copyright file presence alone does not constitute full ScanCode license clearance.
