# PostgreSQL R4 Commercial License Closure Plan (`R4-P`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **PROPOSED — AWAITING APPROVAL**

1. **Close `SEC-AC23` (Container OS Licenses):** Export `/usr/share/doc/*/copyright` summary from an approved isolated container (without ScanCode) or run approved ScanCode Toolkit in an isolated environment; document GPL-3.0 (`bash`, `gosu`? No, `gosu` is `Apache-2.0`), LGPL-2.1+ (`libc6`), PostgreSQL, and Apache-2.0 (`libssl3t64`) redistribution vs. hosted-service obligations.
2. **Close `SEC-AC24` (Native Linux Binaries):** Defer final `@img/sharp-linux-x64` / `libvips` (`LGPL-3.0-or-later`) verification to the production Linux build stage; publish `THIRD_PARTY_NOTICES.txt` with `caniuse-lite` (`CC-BY-4.0`) and `postgres@3.4.7` (`Unlicense`, upstream GitHub `UNLICENSE` reference).
3. **No Automatic Exceptions:** GPL/LGPL/EPL exceptions require explicit legal/owner sign-off.
