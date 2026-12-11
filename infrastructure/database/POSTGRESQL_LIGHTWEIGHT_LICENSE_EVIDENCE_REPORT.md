# PostgreSQL Lightweight License Evidence Report (`R1-C3`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **COLLECTED (READ-ONLY; ScanCode/Python Not Installed)**

---

## 1. PostgreSQL Container Image License Evidence (`developer-cloud-postgres-1`)

- **`dpkg-query` + `/usr/share/doc/*/copyright` Mapping (`task-1340`):**
  - `DpkgCount=155`, `CopyrightPresent=155`, `Missing=[]` — 100% of installed Debian packages have `/usr/share/doc/<pkg>/copyright` present inside the container.
  - Representative licenses: `postgresql-17` (`PostgreSQL` License), `openssl` / `libssl3` (`Apache-2.0`), `libc6` (`LGPL-2.1+`), `bash` (`GPL-3.0+`), `zlib1g` (`Zlib`).
- **Gosu Binary Provenance:** `/usr/local/bin/gosu --version` -> `1.20 (go1.24.6 on linux/amd64; gc)` (`tianon/gosu`, `Apache-2.0`; source/copyright not in `dpkg` because it is a standalone Go binary).
- **Obligations:** Internal hosted operation does not trigger GPL/LGPL source redistribution; image redistribution requires Debian copyright/notice & source-offer compliance (`R4`). Entire image is **not** a single license.

## 2. Application Dependency License Evidence (`node_modules`, `task-1335`)

| Package | Declared `package.json` `license` | Actual License File Found | Discrepancy / Obligation Notes |
| :--- | :--- | :--- | :--- |
| `elkjs@0.11.1` | `EPL-2.0` | `LICENSE.md` (`14,480` B) | **Unresolved Prod Closure (`SEC-F04`):** Enters `@cloud/api` prod closure via `prisma@7.10.1` peer. Exclude in `R5`. |
| `@img/sharp-win32-x64@0.34.5` / `0.35.5` | `Apache-2.0 AND LGPL-3.0-or-later` | `LICENSE` (`10,464` B) | Windows dev binary only; Linux prod `@img/sharp-linux-x64` / `libvips` notices pending prod build. |
| `caniuse-lite@1.0.30001828` | `CC-BY-4.0` | `LICENSE` (`18,651` B) | Attribution notice required in `THIRD_PARTY_NOTICES.txt` (`R4`). |
| `graceful-fs@4.2.12` | `BlueOak-1.0.0` | `LICENSE.md` (`1,552` B) | Permissive; dev/migration tooling only. |
| `postgres@3.4.7` | `Unlicense` | **`[]` (missing `LICENSE` file)** | Missing standalone `LICENSE` file in `node_modules` directory; `package.json` declares `Unlicense`. |
| `@prisma/engines@7.10.1`, `@prisma/client`, `@prisma/adapter-pg`, `prisma` | `Apache-2.0` | `LICENSE` (`11,357` B) | Apache-2.0 verified. |
