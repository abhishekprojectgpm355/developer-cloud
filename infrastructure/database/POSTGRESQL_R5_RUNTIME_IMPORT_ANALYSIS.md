# PostgreSQL R5 Runtime Import Analysis

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-P1-E` | **Date (UTC):** `2026-11-28` | **Status:** `COMPLETE (READ-ONLY)`

## 1. Compiled API & Database Imports

- **API (`apps/api/dist/database/database.service.js`):** Imports `@nestjs/common` and `@cloud/database` ([database.service.js](file:///d:/developer-cloud/apps/api/dist/database/database.service.js#L14-L15)).
- **Database (`packages/database/dist/client.js`):** Imports `pg` (`Pool`), `@prisma/adapter-pg` (`PrismaPg`), `./generated/prisma/client` (`PrismaClient`), and `./config` ([client.js](file:///d:/developer-cloud/packages/database/dist/client.js#L4-L7)).

## 2. Generated Prisma Client Runtime Assets (`Prisma 7.10.1`)

Inspected [packages/database/dist/generated/prisma/client.js](file:///d:/developer-cloud/packages/database/dist/generated/prisma/client.js) and [internal/class.js](file:///d:/developer-cloud/packages/database/dist/generated/prisma/internal/class.js):

- **Required runtime modules:**
  - `@prisma/client/runtime/client` (`208,443` bytes)
  - `@prisma/client/runtime/query_compiler_fast_bg.postgresql.js` (`8,153` bytes)
  - `@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.js` (`4,583,047` bytes)
  - `node:buffer` (Node.js built-in)
- **Required driver/adapter packages:** `@prisma/adapter-pg@7.10.1` (`@prisma/driver-adapter-utils`, `postgres-array`), `pg@8.23.1`.
- **Native query-engine binary:** Not required at runtime because `PrismaClient` uses `PrismaPg` driver adapter + WASM query compiler (`wasm-base64.js`).

## 3. CLI-Only Imports (Not Required at Runtime)

- `prisma@7.10.1` CLI, `@prisma/config@7.10.1`, `@prisma/dev@0.24.17`, `@prisma/engines@7.10.1`, `@prisma/studio-core@0.33.0`, `elkjs@0.11.1`, `mysql2@3.24.4`, `postgres@3.4.7`.
- Removing `prisma` CLI from the production API runtime closure does **not** remove `@prisma/client/runtime/*` or `packages/database/dist/generated/prisma/*`.
