# PostgreSQL R5 Packaging Strategy Comparison

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-P1-G` | **Date (UTC):** `2026-11-28` | **Status:** `COMPLETE (READ-ONLY)`

## 1. Strategy Comparison

| Dimension | A: Native `pnpm deploy --prod` (As-Is) | B: Explicit Runtime vs. Migration Package Split (**RECOMMENDED**) | C: Standalone Prod `package.json` | D: Runtime Bundler (esbuild/webpack) |
| --- | --- | --- | --- | --- |
| **Source changes** | None | None (move `prisma.config.ts` / `migrations/` ownership to `@cloud/database-migrations` or root tooling) | None | Potential dynamic import / WASM loader adjustments |
| **Manifest / Lockfile changes** | None | Remove `prisma` from `packages/database/package.json` `devDependencies` (place in `@cloud/database-migrations`); refresh `pnpm-lock.yaml` | New external manifest + lockfile | Bundler devDependency |
| **`elkjs` / `prisma` exclusion** | **FAIL** (pulled via optional peer) | **PASS** (optional `prisma` peer unresolved in `@cloud/database`) | **PASS** | Fragile |
| **Prisma WASM assets** | Preserved | Preserved (`@prisma/client/runtime/*`) | Preserved | High risk of missing `.wasm-base64.js` |
| **Linux / Windows compat** | Both | Both | Drift risk | Platform risk |
| **Reproducibility** | High | High (`pnpm-lock.yaml` frozen) | Medium (two lockfiles) | Medium |
| **License / Security** | `SEC-AC31` remains `FAIL` | Closes `SEC-AC31` cleanly | Closes `SEC-AC31` with drift | Unapproved bundler |

## 2. Rejected Approaches

- **Manual `node_modules` deletion** (previously drafted in R5-P) — **REJECTED** (non-reproducible, breaks lockfile integrity).
- **Editing installed package metadata / undocumented Prisma internals / unreviewed overrides / suppressing license findings / unapproved bundlers / disabling runtime validators** — **REJECTED**.

## 3. Recommendation

**Strategy B** (explicit separation of `@cloud/database` runtime from `@cloud/database-migrations` CLI tooling, deployed via `pnpm --filter @cloud/api deploy --prod` in Linux container build) is the smallest maintainable, lockfile-reproducible solution. Not implemented in this planning checkpoint.
