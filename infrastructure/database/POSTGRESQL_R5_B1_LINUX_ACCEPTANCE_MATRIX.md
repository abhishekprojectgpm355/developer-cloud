# PostgreSQL R5-B1 Linux Acceptance Matrix

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-B1: Linux Production Packaging Preflight & Design Freeze` | **Date (UTC):** `2026-11-29`  
**Approved Scanners:** Trivy `v0.76.2` (`trivy-db:2`, `Apache-2.0`), Syft `v1.57.2` (`Apache-2.0`)

---

## Phase A — Offline Linux Packaging & Security Controls (R5-B2 / R5-B3)

| Control ID | Domain | Verification Method & Pass Criteria | Current Status |
| --- | --- | --- | --- |
| `LNX-01` | Base image provenance | `node:24.22.3-bookworm-slim` pinned by immutable digest `sha256:873f586f...` (`linux/amd64` `sha256:e0e989b9...`) | **READY FOR R5-B2** |
| `LNX-02` | Dependency integrity | `pnpm fetch --frozen-lockfile` (dev `A6D392F2...`) & `--prod` (rt `446A4599...`) exit `0`; `0` lockfile drift | **READY FOR R5-B2** |
| `LNX-03` | Reproducible build | Deterministic staging + content manifest SHA-256 match across repeated builds | **READY FOR R5-B2** |
| `LNX-04` | Linux-native compilation | `prisma generate` + `turbo build` executed inside `linux/amd64` container; zero Windows `node_modules` | **READY FOR R5-B2** |
| `LNX-05` | Runtime dependency isolation | `SEC-AC31`: `prisma`, `studio-core`, `elkjs`, `@cloud/database-migrations` absent in final image | **FAIL (pending Linux artifact)** |
| `LNX-06` | Application allowlist | Independent post-build allowlist check passes; zero `dist/tests/`, `*.test.*`, `*.map` | **READY FOR R5-B2** |
| `LNX-07` | Filesystem containment | `validateRuntimeArtifact` passes on Linux (`0` external links, `0` broken links, `0` cycles) | **READY FOR R5-B2** |
| `LNX-08` | Required Prisma runtime assets | `client.js`, `query_compiler_fast_bg.postgresql.js`, `.wasm-base64.js`, `@prisma/adapter-pg`, `pg` present & resolvable | **READY FOR R5-B2** |
| `LNX-09` | Secret scanning | Enhanced scanner (`0` findings, `0` errors, `.npmrc`/extensionless/`.d.ts`/binary handling) | **READY FOR R5-B2** |
| `LNX-10` | Non-root & hardening | `USER 1000:1000`, `a-w /app`, `--read-only`, `--cap-drop=ALL`, `no-new-privileges`, `SIGTERM` verified | **EVIDENCE GAP (`SEC-AC32`)** |
| `LNX-11` | Linux package & binary licenses | Syft `v1.57.2` SPDX SBOM of final image; zero unapproved commercial/copyleft violations (`SEC-AC43`) | **EVIDENCE GAP (`SEC-AC43`)** |
| `LNX-12` | SBOM completeness | `syft` SPDX-2.3 captures all Debian + npm packages in final runtime image | **READY FOR R5-B2** |
| `LNX-13` | Vulnerability scanning | `trivy image` (`v0.76.2`, `trivy-db:2`) scan of final image + findings disposition | **EVIDENCE GAP (`SEC-AC23/24`)** |
| `LNX-14` | Image config & history | `docker inspect` & `docker history --no-trunc`: zero secrets/credentials/build-arg leaks | **READY FOR R5-B2** |
| `LNX-15` | Artifact content & metadata integrity | Linux content SHA-256 + POSIX `mode`/`uid`/`gid`/symlink/`nlink`/setuid inventory captured | **READY FOR R5-B2** |
| `LNX-16` | Main preservation | `developer-cloud-postgres-1` (`9949ec32...`) unchanged, healthy, `RoleCredFP`/`SchemaFP`/`AclFP` match | **PASS (preserved)** |

## Phase B — Live PostgreSQL Integration Controls (Separate Later Gate)

| Control ID | Domain | Verification Method | Current Status |
| --- | --- | --- | --- |
| `INT-01` | API-to-PostgreSQL live connectivity | Start hardened API container against disposable/approved DB; `/health` `200` (`R3-AC21` / `TRIXIE-RT17`) | **EVIDENCE GAP (unauthorized in R5-B)** |
| `INT-02` | Least-privilege runtime role | Runtime uses `cloud_app` only; zero DDL/migration execution in API container | **EVIDENCE GAP (unauthorized in R5-B)** |
