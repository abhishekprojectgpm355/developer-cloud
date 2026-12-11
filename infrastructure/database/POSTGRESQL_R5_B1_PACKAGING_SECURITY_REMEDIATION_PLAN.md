# PostgreSQL R5-B1 Packaging Security Remediation Plan

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-B1: Linux Production Packaging Preflight & Design Freeze` | **Date (UTC):** `2026-11-29`  
**Status:** **REMEDIATION DESIGN DEFINED (NO SCRIPTS MODIFIED IN R5-B1)**

---

## 1. Secret Scanning Improvements (§5A)

- **Current Limitation:** `scanArtifactForSecrets` inspects only 8 extensions (`.js`, `.mjs`, `.cjs`, `.json`, `.yaml`, `.yml`, `.txt`, `.npmrc`) and 3 regex rules (`SECRET-KEY-01`, `SECRET-URL-01`, `SECRET-ENV-01`). Zero regex matches do **not** prove absence of all possible secrets.
- **Bounded Remediation for R5-B2:**
  1. Explicitly cover `.npmrc`, extensionless configuration files (e.g., `Procfile`, `Dockerfile`, `.yarnrc`, config files without extensions), and `.d.ts` declaration files.
  2. Add synthetic test coverage for raw + base64/URL-encoded credential canaries, `.env*` variants, and private key headers.
  3. Explicitly fail closed on scanner read errors and unsupported filesystem entry types (`FIFO`, `socket`, `block/char device`).
  4. Handle binary files (e.g., `.wasm`, `.node`, `.so`) deterministically by magic-byte/null-byte detection rather than blind UTF-8 regex scanning, and document exact binary coverage boundaries.

---

## 2. Canonical Staging Containment (§5B)

- **Bounded Remediation for R5-B2:**
  1. Require a fresh, uniquely owned staging root (reject pre-existing staging directories; no overwrite of existing artifacts).
  2. Verify canonical root (`resolveTrustedRoot`) and intermediate parent directories (`assertPathContainment`) before every write.
  3. Reject redirected output roots, intermediate directory links, and unsupported filesystem entry types.
  4. Emit a strict `OWNERSHIP_MANIFEST.txt` covering all staged files.

---

## 3. Final Artifact Allowlist (§5C)

- **Bounded Remediation for R5-B2:**
  - Independently validate the **completed** artifact in `validateRuntimeArtifact` (not only files copied during `stageAllowedDistFiles`):
    - Exact set of approved `apps/api/dist/` files (`ALLOWED_API_DIST_FILES`) and `packages/database/dist/` files (`ALLOWED_DB_DIST_FILES` + `generated/prisma/*.{js,d.ts}`).
    - Absence of forbidden files (`dist/tests/`, `*.test.*`, `*.map`, `prisma` CLI, `studio-core`, `elkjs`, `@cloud/database-migrations`).
    - Presence of required Prisma runtime & WASM query compiler assets.

---

## 4. Linux Filesystem Metadata Capture (§5D)

- **Bounded Remediation for R5-B2:**
  - Extend Linux artifact manifest generation to capture, alongside portable content SHA-256 hashes:
    - POSIX file modes (`mode & 0o7777`), `uid`, `gid`.
    - Symlink targets (`readlinkSync`).
    - Unexpected hard links (`nlink > 1` on regular files).
    - Setuid/setgid bits (`(mode & 0o6000) !== 0` — fail if any found).
    - Writable application paths (`(mode & 0o222) !== 0` — fail if writable in final runtime `/app`).

---

## 5. Linux-Compatible Script Invocation (§5E)

- **Current Limitation:** `build-runtime-boundary.mjs` line 444 uses `if (import.meta.url === \`file:///${process.argv[1].replace(/\\/g, '/')}\`)`, which assumes Windows drive-letter URLs (`file:///d:/...` vs POSIX `file:///app/...`, plus fails if `process.argv[1]` is a symlink or relative path).
- **Bounded Remediation for R5-B2:**
  - Replace with `pathToFileURL(fs.realpathSync(process.argv[1])).href === import.meta.url` (portable across Windows and Linux, handles symlinks).
  - Add real Linux container regression tests (`node --test`) verifying `CI-02` on actual POSIX case-sensitive filesystems.
