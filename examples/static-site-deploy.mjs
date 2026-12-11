import { readFileSync } from 'node:fs';
import { DeveloperCloudClient } from '../packages/sdk/dist/index.js';

const client = new DeveloperCloudClient({
  baseUrl: process.env.DEVCLOUD_API_URL ?? 'http://127.0.0.1:4000',
  apiKey: process.env.DEVCLOUD_API_KEY ?? '',
  workspaceId: process.env.DEVCLOUD_WORKSPACE_ID,
});

async function main() {
  const sites = await client.staticHosting.list();
  console.log(`Found ${sites.length} static site(s).`);
  if (sites.length === 0) {
    console.log('Create a static site first, then re-run with DEVCLOUD_SITE_ZIP_PATH=./site.zip to deploy.');
    return;
  }

  const siteId = String(sites[0].id);
  const zipPath = process.env.DEVCLOUD_SITE_ZIP_PATH;
  if (zipPath) {
    const zipBytes = readFileSync(zipPath);
    const deployment = await client.staticHosting.deployZip(siteId, zipBytes);
    console.log('Uploaded deployment:', JSON.stringify(deployment));
  }

  const deployments = await client.staticHosting.listDeployments(siteId);
  console.log(`Site ${siteId} deployments:`, deployments.length);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
