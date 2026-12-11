import { DeveloperCloudClient } from '../packages/sdk/dist/index.js';

const client = new DeveloperCloudClient({
  baseUrl: process.env.DEVCLOUD_API_URL ?? 'http://127.0.0.1:4000',
  apiKey: process.env.DEVCLOUD_API_KEY ?? '',
  workspaceId: process.env.DEVCLOUD_WORKSPACE_ID,
  defaultProjectId: process.env.DEVCLOUD_PROJECT_ID,
  defaultEnvironmentId: process.env.DEVCLOUD_ENVIRONMENT_ID,
});

async function main() {
  const whoami = await client.whoami();
  console.log('Authenticated as:', whoami.principalType, whoami.user.email);

  let buckets = await client.storage.listBuckets();
  let bucketId = buckets[0]?.id;

  if (!bucketId) {
    if (!process.env.DEVCLOUD_PROJECT_ID || !process.env.DEVCLOUD_ENVIRONMENT_ID) {
      throw new Error('No existing bucket found; set DEVCLOUD_PROJECT_ID and DEVCLOUD_ENVIRONMENT_ID to create one.');
    }
    const created = await client.storage.createBucket({
      name: `sdk-demo-${Date.now().toString(36)}`,
    });
    console.log('Provisioning bucket operation:', created.operation.id);
    await client.resources.waitForOperation(created.operation.id);
    bucketId = created.resource.id;
  }

  const key = `sdk-example-${Date.now()}.txt`;
  const payload = Buffer.from(`Hello from @cloud/sdk at ${new Date().toISOString()}\n`, 'utf8');

  await client.storage.uploadObject(String(bucketId), key, payload, 'text/plain');
  console.log('Uploaded object:', key);

  const listing = await client.storage.listObjects(String(bucketId), 'sdk-example-');
  console.log('Listed objects:', JSON.stringify(listing));

  const downloaded = await client.storage.downloadObject(String(bucketId), key);
  const text = Buffer.from(downloaded).toString('utf8');
  if (text !== payload.toString('utf8')) {
    throw new Error('Downloaded content mismatch!');
  }
  console.log('Verified downloaded bytes:', text.trim());

  await client.storage.deleteObject(String(bucketId), key);
  console.log('Cleaned up object:', key);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
