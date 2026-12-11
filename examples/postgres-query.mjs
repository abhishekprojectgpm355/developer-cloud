import { DeveloperCloudClient } from '../packages/sdk/dist/index.js';

const client = new DeveloperCloudClient({
  baseUrl: process.env.DEVCLOUD_API_URL ?? 'http://127.0.0.1:4000',
  apiKey: process.env.DEVCLOUD_API_KEY ?? '',
  workspaceId: process.env.DEVCLOUD_WORKSPACE_ID,
});

async function main() {
  const databases = await client.databases.list();
  console.log(`Found ${databases.length} database(s).`);
  if (databases.length === 0) {
    console.log('Create a PostgreSQL database in the dashboard or via client.databases.create(...) first.');
    return;
  }

  const db = databases[0];
  const dbId = String(db.id);
  const stats = await client.databases.getStats(dbId);
  console.log('Database stats:', JSON.stringify(stats));

  const queryRes = await client.request('POST', `/workspaces/${client.workspaceId}/databases/${dbId}/query`, {
    body: { sql: 'SELECT current_database() AS db, NOW() AS server_time;' },
  });
  console.log('Query result:', JSON.stringify(queryRes));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
