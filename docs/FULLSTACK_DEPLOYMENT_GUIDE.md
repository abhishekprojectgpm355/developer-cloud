# Full-Stack Application Deployment Guide

This guide covers deploying a static frontend, a managed web service backend, and a private background worker using supported Developer Cloud workflows (Dashboard, SDK, or CLI).

## 1. Create Project, Environment, and Backing Services
1. Create a **Project** and **Environment** in the Dashboard (`/dashboard/projects`).
2. Provision required backing services (PostgreSQL, Object Storage, App Auth, Cache, Message Queue, Secrets) in the same workspace.

## 2. Deploy the Managed Web Service (`WEB_SERVICE`)
1. Create a `WEB_SERVICE` container application:
   ```powershell
   node packages/cli/dist/bin.js containers create --project <projectId> --env <envId> --name my-api --image <approvedImageKey> --workload-type WEB_SERVICE
   ```
2. Bind backing services and environment variables / secrets:
   ```powershell
   node packages/cli/dist/bin.js containers bind-service <appId> <dbResourceId> --prefix APP_DB
   node packages/cli/dist/bin.js containers env-set <appId> NODE_ENV=production
   ```
3. Build or deploy an immutable digest-pinned image (`containers deploy <appId> --build <buildId>`).

## 3. Deploy the Managed Background Worker (`BACKGROUND_WORKER`)
1. Create a `BACKGROUND_WORKER` container application (no public ingress route is created):
   ```powershell
   node packages/cli/dist/bin.js containers create --project <projectId> --env <envId> --name my-worker --image <approvedImageKey> --workload-type BACKGROUND_WORKER --heartbeat-path /tmp/worker-status.json --heartbeat-max-age 120
   ```
2. Bind the same PostgreSQL, Queue, Storage, and Secret resources and deploy the immutable worker image.
3. The platform reconciler tracks `STARTING`, `HEALTHY`, `DEGRADED`, `STALLED`, `STOPPED`, `FAILED`, and `RECOVERING` states automatically and recovers crashed or stalled workers within bounded retry limits.

## 4. Deploy the Static Frontend & Configure Same-Origin Routing
1. Create a static site and upload the frontend ZIP bundle:
   ```powershell
   node packages/cli/dist/bin.js sites create --project <projectId> --env <envId> --name my-web --subdomain my-app
   node packages/cli/dist/bin.js sites deploy <siteId> ./dist.zip
   ```
2. Attach same-origin backend routes (`/api/*`, `/auth/*`) to the `WEB_SERVICE` in the same project and environment:
   ```powershell
   node packages/cli/dist/bin.js sites backend-routes set <siteId> --target <backendAppId> --prefixes /api/*,/auth/*
   ```
3. Routes are persisted in `StaticSite.configJson` and automatically regenerated on control-plane startup.
