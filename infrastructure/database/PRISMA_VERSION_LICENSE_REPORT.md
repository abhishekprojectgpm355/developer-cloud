# Developer Cloud — Prisma Version & License Report

Date: 2026-11-28  
Sprint: `0.2.4.7.C.1`  
Scope: `@cloud/database` (`packages/database`) & `@cloud/api` (`apps/api`)

---

## 1. Selected Exact Package Versions & npm Registry Evidence

Retrieved on `2026-11-28` via `pnpm view <pkg> --json`:

| Package | Scope | Exact Version | License | Node.js Engines | Integrity (`sha512`) | Repository |
| --- | --- | --- | --- | --- | --- | --- |
| `prisma` | `packages/database` `devDependencies` | `7.10.1` | `Apache-2.0` | `^20.19 \|\| ^22.12 \|\| >=24.0` | `sha512-GoVeErHGGtsSjsflQ1r2BA3RKTXtxNraQJz8OLkLhoLr7OgCscdx4qw4WMM4HnERYc+a1cq2VnMNbep+vOjNcQ==` | `https://github.com/prisma/orm.git` (`packages/cli`) |
| `@prisma/client` | `packages/database` `dependencies` | `7.10.1` | `Apache-2.0` | `^20.19 \|\| ^22.12 \|\| >=24.0` | `sha512-5tgAbFGh//zVOC6WPNVgziOErJHYkUE+wmqCwbIyq6IrTXUYtv9y2iBFGh/Owo99Mx0+cr0j1FOrxkYBMuyhaQ==` | `https://github.com/prisma/orm.git` (`packages/client`) |
| `@prisma/adapter-pg` | `packages/database` `dependencies` | `7.10.1` | `Apache-2.0` | N/A | `sha512-EP9ruPYHjKP80WZlb5qVaEXKgZjJieBFjAxcBtQnDAHD6+16UN4keVmBh6L/RUpuDQT2FQRbvKNgq5d4Ix+IkQ==` | `https://github.com/prisma/orm.git` (`packages/adapter-pg`) |
| `pg` | `packages/database` `dependencies` | `8.23.1` | `MIT` | `>= 16.0.0` | `sha512-aL96AHANtWjPLDOLqnhx+ngp9+UK7ETEU8VJrDCGvsSSi/mGLcWYsS6Herg7lmaBJe4uwrfqsa7gTEFaSizDoQ==` | `git://github.com/brianc/node-postgres.git` (`packages/pg`) |
| `@types/pg` | `packages/database` `devDependencies` | `8.23.1` | `MIT` | N/A | `sha512-fKVHpikPdg4GKks3JuLEhvwSyvwzF23hnabPy6DD8ljVbC7+6J5dQzdv4arV6jqq57djnMgs1HKBxX4P8aBI3A==` | `https://github.com/DefinitelyTyped/DefinitelyTyped.git` (`types/pg`) |
| `effect` (override) | `pnpm.overrides` (`@prisma/config@7.10.1>effect`) | `3.22.1` | `MIT` | N/A | `sha512-TNoXushmPOBAjJlthF5d2QwnX2xBPEtcNJr5XKNKbRLbDvBcOYkXlYDfvGfSA0zriwLFuCll5MDtNMAdZL17PQ==` | `https://github.com/Effect-TS/effect.git` (`packages/effect`) |

- `prisma@8.0.0-rc.36` rejected (pre-release RC).
- `prisma@6.19.3` not selected (Prisma 6 general feature EOL).
- `apps/web/package.json` untouched (no database packages).

---

## 2. Direct & Transitive License Summary (`pnpm licenses list --json`)

- **Permissive (`MIT`, `Apache-2.0`, `ISC`, `BSD-3-Clause`, `BSD-2-Clause`, `0BSD`)**: Covers 257 packages in the workspace tree.
- **`graceful-fs@4.2.12` (`BlueOak-1.0.0`)**: Verified `LICENSE.md` (`Blue Oak Model License Version 1.0.0`). Permissive; requires retaining the license text or link (`https://blueoakcouncil.org/license/1.0.0`) when redistributing. Pulled by `prisma@7.10.1` → `@prisma/dev@0.24.17` → `proper-lockfile@4.1.2`.
- **`postgres@3.4.7` (`Unlicense`)**: Verified `package.json` (`"license": "Unlicense"`). Public domain; pulled by `prisma@7.10.1`.
- **`elkjs@0.11.1` (`EPL-2.0`)**: Verified `LICENSE.md` (`Eclipse Public License - v 2.0`, `https://spdx.org/licenses/EPL-2.0.html`). Weak copyleft; conditionally approved **only** for unmodified development/migration CLI tooling (`prisma@7.10.1` → `@prisma/studio-core@0.33.0` → `elkjs@0.11.1`).
  - **Runtime Isolation**: `pnpm --filter @cloud/api list --depth 1 --prod` shows `@cloud/api` runtime depends only on `@cloud/database` → `@prisma/client`, `@prisma/adapter-pg`, `pg` (no `elkjs`). Note that `pnpm audit --prod` traverses `@prisma/client`'s optional/peer `prisma` link, whereas `elkjs` is not imported by `@cloud/database` or `@cloud/api` runtime code. Production container/deployment packaging must use `pnpm deploy --prod` or omit dev-only `prisma` CLI from the runtime image (marked **PENDING** until deployment packaging sprint).
- **Baseline Tracked Obligations**: `caniuse-lite@1.0.30001828` (`CC-BY-4.0`) and `@img/sharp-win32-x64@0.35.5` (`Apache-2.0 AND LGPL-3.0-or-later`) from `@cloud/web` baseline.

---

## 3. Audit & Reproducibility Results

- `pnpm install` (after `@prisma/config@7.10.1>effect: 3.22.1` override): exit `0`
- `pnpm install --frozen-lockfile`: exit `0`
- `pnpm audit`: `No known vulnerabilities found`, exit `0`
- `pnpm audit --prod`: `No known vulnerabilities found`, exit `0`
- Blocked lifecycle scripts (not yet executed): `@prisma/engines@7.10.1` (`postinstall`), `prisma@7.10.1` (`preinstall`).
