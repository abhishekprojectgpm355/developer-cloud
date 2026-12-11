# PostgreSQL Production Dependency Isolation Proposal (`R5`)

**Sprint:** `0.2.4.9` | **Date (UTC):** `2026-11-28` | **Status:** **DESIGN PROPOSAL — NOT IMPLEMENTED**

---

## 1. Confirmed `elkjs@0.11.1` Dependency Path (`task-1135`)

```text
@cloud/api
└─┬ @cloud/database (workspace:*)
  └─┬ @prisma/client@7.10.1
    └─┬ prisma@7.10.1 (peerDependency resolved by pnpm)
      └─┬ @prisma/studio-core@0.33.0
        └── elkjs@0.11.1 (EPL-2.0)
```

The same `prisma@7.10.1` peer also pulls `@prisma/config@7.10.1` (`effect@3.22.1`), `@prisma/dev@0.24.17` (`graceful-fs@4.2.12`), `postgres@3.4.7` (`Unlicense`), and `@prisma/engines@7.10.1` into `@cloud/database` and `@cloud/api` production `node_modules` closures.

---

## 2. Separation Design (Runtime vs. Migration/Dev)

1. **Runtime-Only Production Closure:** At runtime, `@cloud/api` and `@cloud/database` require only `@prisma/client@7.10.1`, `@prisma/adapter-pg@7.10.1`, `pg@8.23.1`, and the pre-generated `packages/database/dist/generated/prisma` client. Neither `prisma` CLI nor `@prisma/studio-core` / `elkjs` is imported at runtime.
2. **Clean Production Packaging Strategy:**
   - Build & generate Prisma Client in a dedicated **builder stage** (`prisma generate` + `turbo build`).
   - In the **production runtime stage** (to be designed when containerizing `apps/api`), stage production dependencies with `prisma` CLI / `@prisma/studio-core` / `elkjs` omitted or pruned via an explicit, reproducible production packaging script, and verify absence with `pnpm --prod list` + `Syft` SBOM + `ScanCode` on the built image.
   - Keep `prisma@7.10.1` in `packages/database` `devDependencies` for local dev & migrations; do not use unsupported package-manager hacks or alter `prisma` versions/overrides without approval.
3. **Current Status:** Production artifact exclusion of `elkjs@0.11.1` remains **PENDING** until a production API artifact/image is built and verified.
