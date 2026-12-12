# Developer Cloud — Developer Quickstart

1. **Set up a fresh clone on Windows**

   Install Git, Node.js 24, pnpm 10.11.0, PowerShell, and Docker Desktop with Linux containers. Start Docker Desktop before running this command from the cloned repository.

   ```powershell
   .\scripts\local-setup.ps1
   ```

   Setup generates local credentials in `.env` if needed, installs locked dependencies, starts Docker, applies migrations, builds all apps, and waits for the API and login page. The first run downloads images and packages. Keep the same `.env` when reusing existing Docker volumes.

   - Dashboard: `http://127.0.0.1:3000/`
   - Control-Plane API: `http://127.0.0.1:4000/api/v1`
   - Subsequent starts: `.\scripts\local-start.ps1`
   - Status: `.\scripts\local-status.ps1`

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
