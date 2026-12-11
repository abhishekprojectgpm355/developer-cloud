# PostgreSQL Commercial License Audit Report

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28`

---

## 1. Application Dependency License Summary (`pnpm licenses list --json` & Syft `v1.57.2` SBOM)

- **Syft Workspace Lockfile SBOM (`syft-workspace-lockfile.spdx.json`, `task-1277`):** `342` SPDX packages (`671,556` bytes).
- **Syft Database Package SBOM (`syft-database-pkg.spdx.json`, `task-1277`):** `1` package (`packages/database`; no production Docker artifact built yet).

| SPDX Expression | Count | Representative Packages | Commercial Hosted Eligibility |
| :--- | ---: | :--- | :--- |
| `MIT` | 199 | `@nestjs/*`, `next`, `pg`, `effect@3.22.1`, `@prisma/client` | **Approved** |
| `ISC` | 27 | `@prisma/dev`, `d3-*`, `lucide-react` | **Approved** |
| `Apache-2.0` | 24 | `@prisma/adapter-pg`, `@electric-sql/pglite`, `typescript` | **Approved** (preserve NOTICEs if distributed) |
| `BSD-3-Clause` | 5 | `deepmerge-ts`, `fast-uri`, `ieee754`, `qs` | **Approved** |
| `BSD-2-Clause` | 1 | `dotenv@17.4.2` | **Approved** |
| `0BSD` | 1 | `tslib@2.8.1,2.9.1` | **Approved** |
| `MIT and ISC` | 1 | `@visx/vendor@4.0.0-alpha.0` | **Approved** |
| `Unlicense` | 2 | `postgres@3.4.7` (via `prisma` peer), `robust-predicates@3.0.3` | **Conditional Review** |
| `BlueOak-1.0.0` | 1 | `graceful-fs@4.2.12` (via `prisma` -> `@prisma/dev` -> `proper-lockfile`) | **Conditional Review** (dev/migration tooling only) |
| `CC-BY-4.0` | 1 | `caniuse-lite@1.0.30001828` (via `next`) | **Conditional Review** (requires attribution notice) |
| `Apache-2.0 AND LGPL-3.0-or-later` | 1 | `@img/sharp-win32-x64@0.35.5` (via `next` -> `sharp`) | **Conditional Review** (Windows dev binary; prod Linux binary pending prod build) |
| `EPL-2.0` | 1 | `elkjs@0.11.1` (via `prisma` peer -> `@prisma/studio-core`) | **Conditional / Unresolved** (remains in `@cloud/api` prod peer closure until `R5` production packaging excludes it) |

---

## 2. PostgreSQL Container Image Licensing (`postgres:17-bookworm`)

- **Syft Image SBOM (`syft-postgres-image.spdx.json`, `task-1277`):** `169` SPDX packages (`156` `pkg:deb/*`, `4` `pkg:golang/*`), reconciling cleanly with `155` `dpkg-query` packages (`task-1126`) + `gosu` Go binary.
- **Representative Licenses:** `postgresql-17` (`PostgreSQL`), `openssl`/`libssl3` (`Apache-2.0`), `libc6` (`LGPL-2.1+`), `bash`/`gosu` (`GPL-3.0+`), `zlib1g` (`Zlib`).
- **Remaining License Evidence Gaps & Lightweight Follow-Up Proposal (ScanCode & Python remain unauthorized):**
  1. Debian `/usr/share/doc/*/copyright` files (read-only `docker exec` export of `/usr/share/doc/*/copyright` summary from `postgres:17-bookworm` upon approval).
  2. Installed `node_modules` `LICENSE*` / `NOTICE*` text collection (lightweight PowerShell script over `pnpm-lock.yaml` / `node_modules` upon approval).
  3. Native Linux `@img/sharp-linux-x64` / `libvips` notices (deferred until Linux production image build).
  4. Conditional license obligations (`caniuse-lite`, `elkjs`, `sharp`, `postgres`).
