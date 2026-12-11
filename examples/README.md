# Developer Cloud Integration Examples

Runnable examples demonstrating `@cloud/sdk` and Developer Cloud services against a local Developer Cloud instance.

## Prerequisites

1. Build the SDK:
   ```bash
   pnpm --filter @cloud/sdk build
   ```
2. Create a scoped Developer API key in the dashboard (`/dashboard/api-keys`).
3. Set environment variables (see `.env.example`):
   - `DEVCLOUD_API_URL` (default `http://127.0.0.1:4000`)
   - `DEVCLOUD_API_KEY`
   - `DEVCLOUD_WORKSPACE_ID`
   - `DEVCLOUD_PROJECT_ID` (for creation examples)
   - `DEVCLOUD_ENVIRONMENT_ID` (for creation examples)

## Scripts

- `node examples/storage-upload-download.mjs` — Create/reuse bucket, upload text object, list objects, download & verify bytes, clean up object.
- `node examples/postgres-query.mjs` — List provisioned PostgreSQL databases, inspect stats, and run `SELECT 1` via control-plane SQL endpoint.
- `node examples/static-site-deploy.mjs` — Create/reuse a static site, list deployments, or upload a ZIP deployment and activate it.
- `node examples/container-lifecycle.mjs` — List approved images and container apps, inspect logs, and demonstrate safe restart/status inspection.
- `examples/oidc-pkce-snippet.html` — Browser OIDC Authorization Code + PKCE flow snippet for Keycloak Application Auth instances.
