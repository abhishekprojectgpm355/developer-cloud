# PostgreSQL R5-B1 Linux Packaging Design

**Sprint:** `0.2.4.9` | **Checkpoint:** `R5-B1: Linux Production Packaging Preflight & Design Freeze` | **Date (UTC):** `2026-11-29`  
**Status:** **DESIGN FROZEN FOR REVIEW (NO EXECUTABLE DOCKERFILES OR SCRIPTS CREATED YET)**

---

## 1. Multi-Stage Reproducible Architecture

All stages pin the immutable `linux/amd64` base image digest:
`node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530`

1. **Stage 1 — `dev-deps-fetch` (Networked Acquisition Boundary Only):**
   - Installs `pnpm@10.11.0` via `npm install -g pnpm@10.11.0` (`engine-strict=true`).
   - Copies only `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml` (`A6D392F2...EE42`), `.npmrc`, and workspace `package.json` manifests.
   - Runs `pnpm fetch --frozen-lockfile` to populate an isolated pnpm content-addressable store (`/pnpm/store-dev`).
2. **Stage 2 — `dev-build` (Network-Disabled Linux-Native Generation & Compilation):**
   - Uses `--network=none` (or offline store from Stage 1 with `pnpm install --frozen-lockfile --offline`).
   - Copies source files (`apps/api`, `packages/database`, `packages/database-migrations`, `turbo.json`, `tsconfig*.json`). **Never** copies Windows `node_modules` or `.env*` files (enforced by `.dockerignore`).
   - Runs `pnpm --filter @cloud/database-migrations generate` (Prisma `7.10.1` Linux query compiler + client) and `pnpm turbo build --force` + `typecheck`.
   - Runs `build-runtime-boundary.mjs` (updated for Linux in R5-B2) to generate the independent runtime manifests and stage only allowlisted `apps/api/dist` and `packages/database/dist` files (excluding `dist/tests/`, `*.test.*`, `*.map`).
3. **Stage 3 — `rt-deps-fetch` (Independent Runtime Acquisition Boundary):**
   - Copies ONLY the generated independent runtime manifests (`package.json`, `pnpm-workspace.yaml`, `.npmrc`, `apps/api/package.json`, `packages/database/package.json`) and the frozen independent runtime lockfile (`446A4599...BE6`).
   - Runs `pnpm fetch --frozen-lockfile --prod` into `/pnpm/store-rt` (isolating `@prisma/client@7.10.1`, `@prisma/adapter-pg@7.10.1`, `pg@8.23.1`, `@types/node@26.6.11`, `undici-types@8.9.0`; zero `prisma` CLI, Studio, `elkjs`, or `@cloud/database-migrations`).
4. **Stage 4 — `rt-install` (Network-Disabled Runtime Assembly & Validation):**
   - Runs `pnpm install --frozen-lockfile --prod --offline --store-dir /pnpm/store-rt` inside `/app`.
   - Copies allowlisted `dist/` artifacts from `dev-build`.
   - Runs `validateRuntimeArtifact` + Linux metadata capture + child-process module resolution check (`NODE_PATH` cleared).
5. **Stage 5 — `runtime` (Final Hardened Production Image):**
   - Fresh `FROM node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530`.
   - Does **not** contain `pnpm`, `npm` cache, devDependencies, Prisma CLI, Studio, `elkjs`, migration workspace, source `.ts` files, or `.env*` files.
   - Copies `/app` owned by `root:root` with read-only permissions (`0555`/`0444`), runs as `USER 1000:1000` (`node`), `ENTRYPOINT ["node", "apps/api/dist/main.js"]`.

---

## 2. Reviewable Proposed Dockerfile & Build Commands (Text Only)

```dockerfile
# syntax=docker/dockerfile:1.7
ARG NODE_IMAGE=node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530

FROM --platform=linux/amd64 ${NODE_IMAGE} AS pnpm-base
RUN npm install -g pnpm@10.11.0 --ignore-scripts && npm cache clean --force

FROM pnpm-base AS dev-deps-fetch
WORKDIR /src
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml .npmrc ./
COPY apps/api/package.json apps/api/package.json
COPY packages/database/package.json packages/database/package.json
COPY packages/database-migrations/package.json packages/database-migrations/package.json
RUN pnpm config set store-dir /pnpm/store-dev \
 && pnpm fetch --frozen-lockfile

FROM pnpm-base AS dev-build
WORKDIR /src
COPY --from=dev-deps-fetch /pnpm/store-dev /pnpm/store-dev
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml .npmrc turbo.json ./
COPY tsconfig*.json ./
COPY apps/api apps/api
COPY packages/database packages/database
COPY packages/database-migrations packages/database-migrations
RUN pnpm install --frozen-lockfile --offline --store-dir /pnpm/store-dev \
 && pnpm --filter @cloud/database-migrations generate \
 && pnpm exec turbo build --force \
 && node infrastructure/database/scripts/build-runtime-boundary.mjs /src /staging/runtime --stage-dist

FROM pnpm-base AS rt-deps-fetch
WORKDIR /rt
COPY --from=dev-build /staging/runtime/package.json /staging/runtime/pnpm-workspace.yaml /staging/runtime/.npmrc ./
COPY --from=dev-build /staging/runtime/apps/api/package.json ./apps/api/package.json
COPY --from=dev-build /staging/runtime/packages/database/package.json ./packages/database/package.json
COPY infrastructure/security/reports/r5-a-r5-runtime-boundary/pnpm-lock.yaml ./pnpm-lock.yaml
RUN pnpm config set store-dir /pnpm/store-rt \
 && pnpm fetch --frozen-lockfile --prod

FROM pnpm-base AS rt-install
WORKDIR /app
COPY --from=rt-deps-fetch /pnpm/store-rt /pnpm/store-rt
COPY --from=rt-deps-fetch /rt/ ./
RUN pnpm install --frozen-lockfile --prod --offline --store-dir /pnpm/store-rt \
 && rm -rf /pnpm/store-rt
COPY --from=dev-build /staging/runtime/apps/api/dist ./apps/api/dist
COPY --from=dev-build /staging/runtime/packages/database/dist ./packages/database/dist

FROM --platform=linux/amd64 ${NODE_IMAGE} AS runtime
WORKDIR /app
COPY --from=rt-install --chown=0:0 /app /app
RUN chmod -R a-w /app
USER 1000:1000
ENV NODE_ENV=production
ENTRYPOINT ["node", "apps/api/dist/main.js"]
```

### Proposed Build & Verification Commands (Not Executed in R5-B1)
```powershell
docker buildx build --platform linux/amd64 --no-cache --progress=plain -f <review-dockerfile> -t developer-cloud-api:r5-b-candidate .
```

---

## 3. Container Hardening Design

| Control | Design Specification & Justification |
| --- | --- |
| **Non-root UID/GID** | `USER 1000:1000` (`node` user from base image); `/app` owned by `0:0` (`a-w`), preventing runtime tampering with application code. |
| **Read-only rootfs** | `--read-only` root filesystem; zero writable application paths. |
| **Minimal tmpfs** | `--tmpfs /tmp:rw,noexec,nosuid,nodev,size=64m` only if Node/OS temp files are needed; no `/app` writes. |
| **Capabilities & Privs** | `--cap-drop=ALL`, `--security-opt=no-new-privileges:true`, `--privileged=false`, no Docker socket mount. |
| **Resource Limits** | `--pids-limit=128`, `--memory=512m`, `--cpus=1.0` (bounded for API runtime). |
| **Entrypoint & Signals** | Exec-form `ENTRYPOINT ["node", "apps/api/dist/main.js"]` so `node` is PID 1 and receives `SIGTERM` directly for graceful shutdown. |
| **Migrations & Secrets** | Zero automatic migrations at container start; `DATABASE_URL` / TLS credentials injected via runtime-only environment/secret mount (never in layers, `ARG`, or `ENV`). |
