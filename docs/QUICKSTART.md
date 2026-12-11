# Developer Cloud — Developer Quickstart

1. **Start Local Infrastructure & Services**
   ```powershell
   .\scripts\local-start.ps1
   .\scripts\local-status.ps1
   ```
   - Dashboard: `http://127.0.0.1:3000/`
   - Control-Plane API: `http://127.0.0.1:4000/api/v1`

2. **Authenticate CLI & SDK**
   - Create a Developer API key in **Dashboard -> API Keys** (`dcloud_live_...`).
   - Log in with the CLI:
     ```powershell
     node packages/cli/dist/bin.js login
     node packages/cli/dist/bin.js whoami
     ```

3. **Create a Project & Services**
   ```powershell
   node packages/cli/dist/bin.js projects list
   node packages/cli/dist/bin.js databases create --project <projectId> --env <envId> --name app-db
   node packages/cli/dist/bin.js queues list
   ```

4. **Use the TypeScript SDK (`@cloud/sdk`)**
   ```ts
   import { DeveloperCloudClient } from '@cloud/sdk';

   const client = new DeveloperCloudClient({
     baseUrl: 'http://127.0.0.1:4000/api/v1',
     apiKey: process.env.DEVCLOUD_API_KEY!,
     workspaceId: process.env.DEVCLOUD_WORKSPACE_ID!,
   });

   const sites = await client.staticHosting.list();
   const apps = await client.containers.list();
   ```
