# PostgreSQL R5 Runtime Manifest Generation Report

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-A-R3-D` | **Date (UTC):** `2026-11-28` | **Status:** `PASS`

## 1. Deterministic Generator

- **Script:** [build-runtime-boundary.mjs](file:///d:/developer-cloud/infrastructure/database/scripts/build-runtime-boundary.mjs) (Node.js built-ins only; zero external dependencies)
- **Unit Tests:** [test-runtime-boundary.mjs](file:///d:/developer-cloud/infrastructure/database/scripts/test-runtime-boundary.mjs) (`3/3 PASS`: deterministic hashes, production dependency sync + dev/migration exclusion, path containment)

## 2. Generated Manifests & Overrides

| File | Size | SHA-256 | Included / Excluded |
| --- | --- | --- | --- |
| `package.json` | `352` | `86EE230E253CEEF75064988CCF42B35F825E09BDBAEE2881E7F9536C20EEC473` | Included `packageManager`, `engines`, `pnpm.overrides` (`@nestjs/platform-express@11.1.18>multer: 2.5.0`); `next@...` & `@prisma/config@...` N/A (absent from runtime graph); excluded `devDependencies`, `onlyBuiltDependencies` |
| `pnpm-workspace.yaml` | `36` | `253208FA7C1B64372C219B9E19CEF15ED70CA93B66A4D5C4C4D2297A5AFF8880` | `apps/*`, `packages/*` |
| `.npmrc` | `35` | `3B88D1057ADD6F92EC23DC22DD017E312DED13A042DEB0BA6F08BAD85D936456` | `engine-strict=true`, `save-exact=true` |
| `apps/api/package.json` | `322` | `CBB3CB63E46E255797B0AE6F80F60C906F9D2ACDC053D14FDA09C2B9494CFBCC` | Preserved `name`, `private`, `dependencies`; excluded `devDependencies`, `dev`/`build`/`typecheck`/`test` scripts |
| `packages/database/package.json` | `350` | `FADBDA2CF4CA1BF408E53331DB0F197E5460B1CFEEDFF1BD23D558094B98E321` | Preserved `name`, `version`, `private`, `main`, `types`, `exports`, `dependencies`; excluded `devDependencies`, `generate`/`validate`/`build`/`typecheck`/`test` scripts |
