# PostgreSQL R5 Type Peer Dependency Review Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R5` | **Date (UTC):** `2026-11-28` | **Status:** `DECISION PENDING`

## 1. Exact Dependency Paths (`r5-a-r3-runtime-boundary/pnpm-lock.yaml` L625–L633)

- `@prisma/adapter-pg@7.10.1` → **direct `dependencies`**: `@types/pg@8.23.1`
- `@types/pg@8.23.1` (`package.json`) → **direct `dependencies`** (mandatory, not peer): `"@types/node": "*"`, `"pg-protocol": "*"`, `"pg-types": "^2.2.0"`
- `@types/node@26.6.11` (`license: MIT`, `.d.ts` only, zero executable code) → **direct `dependencies`**: `"undici-types": "~8.9.0"` (`undici-types@8.9.0`)

## 2. Comparison vs. Development Lockfile & `task-1946` Registry Access

- In the dev workspace, `devDependencies` pinned `@types/node: 24.19.4`, which satisfied `@types/pg`'s `@types/node: "*"` range. Excluding `devDependencies` in the independent runtime boundary caused `pnpm` to resolve `@types/node: "*"` to `26.6.11` + `undici-types@8.9.0` (the `2` packages downloaded in `task-1946`: `reused 119, downloaded 2`).
- **Proposed Resolution (Awaiting Approval):** Either pin `"@types/pg@8.23.1>@types/node": "24.19.4"` in runtime `pnpm.overrides` (matching dev `24.19.4`), or approve `@types/node@26.6.11` + `undici-types@8.9.0` (`MIT`, type-only) as a narrowly scoped runtime version exception.
