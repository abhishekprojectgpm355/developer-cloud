# PostgreSQL R5 Artifact Link Validator Recovery Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R5-R1` | **Date (UTC):** `2026-11-28` | **Status:** `LINK CONTAINMENT FIXED — HELD AT SECRET SCANNER (config.js TEMPLATE)`

## 1. Exact Diagnosis of Original `R5-A-R5` Failure (`pg` Link)

- **Logical Relative Path:** `packages/database/node_modules/pg`
- **Link Type:** `Junction`
- **Canonical Artifact Root:** `d:\developer-cloud\infrastructure\security\reports\r5-a-r5-runtime-boundary`
- **Resolved Target Path:** `D:\developer-cloud\infrastructure\security\reports\r5-a-r5-runtime-boundary\node_modules\.pnpm\pg@8.23.1\node_modules\pg` (`RelativeTarget=node_modules\.pnpm\pg@8.23.1\node_modules\pg`, `InsideArtifact=true`).

## 2. Canonical Containment Correction ([build-runtime-boundary.mjs](file:///d:/developer-cloud/infrastructure/database/scripts/build-runtime-boundary.mjs))

- Implemented `isPathInside`, `resolveTrustedRoot`, and `assertPathContainment` using `fs.lstatSync` + `fs.realpathSync` + `path.relative`:
  - Rejects unexpected root redirection, intermediate directory escapes, broken links, circular link cycles (`visitedDirs`), sibling prefix escapes, parent traversal, different-drive escapes, and strict `allowInternalLinks: false` on `apps/api/dist` and `packages/database/dist`.
  - Permits internal `pnpm` links inside `node_modules` only when `fs.realpathSync` resolves strictly within `realRoot`.
  - Limitation: does not protect against concurrent TOCTOU filesystem mutation or OS-level kernel tampering.

## 3. Subsequent `validateRuntimeArtifact` Hold (`exit 1`)

- All `assertPathContainment` checks on `r5-a-r5-runtime-boundary` succeeded; `scanArtifactForSecrets` then exited `1` on `packages/database/dist/config.js` because the compiled URL-builder template literal `postgresql://${user}:${password}@` matched the credential-URL regex. Stopped immediately per §14.
- **Smallest Proposed Correction (Awaiting Approval):** Exclude JS template interpolation `${...}` in the secret-scanner URL regex (`(?!\[REDACTED\]|<|offline_placeholder|\$\{)`) while keeping Test D canary rejection intact.
