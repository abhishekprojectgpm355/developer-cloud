# Developer Cloud — Prisma Dependency Security & License Remediation Report

Date: 2026-11-28  
Sprint: `0.2.4.7.C.1`  
PostgreSQL Milestone Progress: `16/21` (`76.2%` — unchanged)

---

## 1. Original Findings & Advisory References

- **CVE-2026-121707 / GHSA-7589-6fvf-x4pw**: High-severity ReDoS in `effect` (`<=3.22.0`) `Schema.TemplateLiteral` regex compilation (`CWE-1333`). Patched in `effect@3.22.1`.
  - References: `https://github.com/Effect-TS/effect/security/advisories/GHSA-7589-6fvf-x4pw`, `https://osv.dev/vulnerability/GHSA-7589-6fvf-x4pw`.
- **Transitive Licenses**: `elkjs@0.11.1` (`EPL-2.0`, `https://spdx.org/licenses/EPL-2.0.html`), `graceful-fs@4.2.12` (`BlueOak-1.0.0`), `postgres@3.4.7` (`Unlicense`).
- **Blocked Lifecycle Scripts**: `@prisma/engines@7.10.1` (`postinstall`), `prisma@7.10.1` (`preinstall`).

---

## 2. Targeted `effect@3.22.1` Override & Compatibility Risk

- **Parent Package & Declared Range**: `@prisma/config@7.10.1` declares `"effect": "3.20.0"` (exact).
- **Affected Paths**: `packages__database>prisma>@prisma/config>effect` and `packages__database>@prisma/client>prisma>@prisma/config>effect` (via `@prisma/client` peer `prisma: "*"`).
- **Applied Override** (`package.json` `pnpm.overrides`, preserving all 3 existing overrides):
  `"@prisma/config@7.10.1>effect": "3.22.1"`
- **Compatibility Risk**: `3.22.1` is outside `@prisma/config@7.10.1`'s declared exact `3.20.0` range. Effect `3.21.0`–`3.22.1` release notes show additive Graph/AI/Schema helpers and the `Schema.TemplateLiteral` ReDoS fix; approved for isolated compatibility testing only (not claimed upstream-supported).
- **Lockfile Diff (`pnpm-lock.yaml.post-install.bak` → `pnpm-lock.yaml`)**: `9` changed lines; `effect@3.20.0` completely removed (`False` in lockfile), replaced by `effect@3.22.1` (`sha512-TNoXushmPOBAjJlthF5d2QwnX2xBPEtcNJr5XKNKbRLbDvBcOYkXlYDfvGfSA0zriwLFuCll5MDtNMAdZL17PQ==`). No unrelated packages upgraded.

---

## 3. Audit & License Verification Results

- `pnpm install`: exit `0`
- `pnpm install --frozen-lockfile`: exit `0`
- `pnpm -r why effect`: all paths resolve to `effect 3.22.1`
- `pnpm audit`: `No known vulnerabilities found` (exit `0`)
- `pnpm audit --prod`: `No known vulnerabilities found` (exit `0`)
- `graceful-fs@4.2.12` `LICENSE.md`: verified `Blue Oak Model License Version 1.0.0` (`https://blueoakcouncil.org/license/1.0.0`).
- `postgres@3.4.7` `package.json`: verified `"license": "Unlicense"`.
- `elkjs@0.11.1` `LICENSE.md`: verified `Eclipse Public License - v 2.0`. Not present in `pnpm --filter @cloud/api list --depth 1 --prod` runtime dependency tree; present in workspace `node_modules` only via `prisma@7.10.1` → `@prisma/studio-core@0.33.0`. Deployment-artifact exclusion (`pnpm deploy --prod` / multi-stage Docker build omitting `prisma` CLI) is **PENDING** until deployment packaging.

---

## 4. Lifecycle Script Source Review (Task E — Not Executed)

1. **`@prisma/engines@7.10.1` `scripts/postinstall.js` → `dist/scripts/postinstall.js`**:
   - **Purpose**: Downloads Prisma Schema Engine binary for the host platform (`@prisma/fetch-engine` `download()`, `enginesVersion` from `@prisma/engines-version`) into `@prisma/engines` base directory (`download-lock` file created/cleaned around download).
   - **Network / Child Processes**: Makes HTTPS download requests to Prisma's CDN (`binaries.prisma.sh` via `@prisma/fetch-engine`); only runs `pnpm tsx` / `node` if `package.json` `version === '0.0.0'` (monorepo dev mode, skipped for published `7.10.1`).
   - **Integrity & Risks**: `@prisma/fetch-engine` verifies SHA-256 checksums of downloaded archives; `failSilent: true` logs errors only when `DEBUG=prisma:download`. Necessary for `prisma validate`, `prisma generate`, and `prisma migrate deploy` (Schema Engine binary).
2. **`prisma@7.10.1` `scripts/preinstall-entry.js` → `preinstall/index.js`**:
   - **Purpose**: Checks `process.versions.node` against supported ranges (`20.19+`, `22.12+`, `24.0+`) and prints a formatted error/exit(1) if unsupported. No network requests, no child processes, no file writes.
3. **Minimum Required Build-Script Proposal**:
   - In `pnpm` 10.11.0, `pnpm.onlyBuiltDependencies` in root `package.json` authorizes by **package name** (not exact version):
     `"onlyBuiltDependencies": ["@prisma/engines", "prisma"]` (or `@prisma/engines` alone if `prisma` preinstall is not required). Do **not** enable `dangerouslyAllowAllBuilds`.

---

## 5. Compatibility Smoke Tests (Task F — Without Blocked Scripts or Live DB)

- **Node 24 CJS Smoke Test**: `PASS` — verified `packages/database/package.json` exact versions (`7.10.1`, `8.23.1`), `pg.Pool` + `new PrismaPg(pool)` instantiation, `pool.end()`, `require('prisma/config').defineConfig`, and `effect@3.22.1` resolution.
- **`@cloud/api` `typecheck`**: `PASS` (`tsc --noEmit`, exit `0`).
- **`@cloud/web` `typecheck`**: `PASS` (`tsc --noEmit`, exit `0`).
- **Prisma CLI / `prisma generate` / `prisma validate`**: **BLOCKED** pending lifecycle-script approval for `@prisma/engines`.

---

## 6. Main Preservation, Backups & Acceptance Gates

- **Main PostgreSQL**: ID `9949ec321b2e5d6d88bea6f46e1ed8a78b68169695d7816b3af22144c0a2ab56`, `StartedAt` `2026-11-27T17:13:17.3426441Z`, `RestartCount=0`, `Health=running|healthy`, `.env` SHA256 `0859AF32DEE14929D8056CDC6DD650F78AACF926E840959CEC0131E168ED8881`, `Main Schema/ACL SHA256` `6e857983788c9ac47b7ea6264b0304165b9c4c11394dfb6a006643f482a437ac` (all unchanged).
- **Backups (all gitignored)**: Pre-install `pnpm-lock.yaml.bak`, `apps/api/package.json.bak`; post-install `package.json.post-install.bak`, `pnpm-lock.yaml.post-install.bak`, `apps/api/package.json.post-install.bak`, `packages/database/package.json.post-install.bak`.

| Gate | Status | Notes |
| --- | --- | --- |
| `SEC-01`..`SEC-07` | **PASS** | Targeted `@prisma/config@7.10.1>effect: 3.22.1`, `0` CVEs in full & `--prod` audit, `--frozen-lockfile` pass, existing overrides preserved, no unrelated upgrades. |
| `LIC-01`..`LIC-03`, `LIC-05` | **PASS** | `BlueOak-1.0.0`, `Unlicense`, and `EPL-2.0` (`elkjs`) license files verified & obligations documented. |
| `LIC-04` | **PENDING** | `elkjs` absent from `@cloud/api` prod dependency tree; runtime container exclusion to be verified in deployment packaging. |
| `BUILD-01`, `BUILD-02` | **PASS** | Both blocked scripts inspected; minimum `onlyBuiltDependencies` proposal ready. |
| `COMPAT-01` | **PASS** | All feasible CJS / `PrismaPg` / `effect@3.22.1` / `typecheck` tests pass (`prisma generate`/`validate` **BLOCKED** pending build-script approval). |
| `SAFE-01`..`SAFE-03` | **PASS** | Main DB, 4 containers/volumes, and all pre/post-install backups preserved. |
