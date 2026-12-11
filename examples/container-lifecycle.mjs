import { DeveloperCloudClient } from '../packages/sdk/dist/index.js';

const client = new DeveloperCloudClient({
  baseUrl: process.env.DEVCLOUD_API_URL ?? 'http://127.0.0.1:4000',
  apiKey: process.env.DEVCLOUD_API_KEY ?? '',
  workspaceId: process.env.DEVCLOUD_WORKSPACE_ID,
});

async function main() {
  const images = await client.containers.listImages();
  console.log('Approved container images:', images.map((i) => i.key ?? i.name));

  const apps = await client.containers.list();
  console.log(`Found ${apps.length} container app(s).`);
  if (apps.length === 0) return;

  const appId = String(apps[0].id);
  const logs = await client.request('GET', `/workspaces/${client.workspaceId}/container-apps/${appId}/logs?tail=25`);
  console.log('Recent logs:', JSON.stringify(logs));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
