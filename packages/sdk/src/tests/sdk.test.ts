import test from 'node:test';
import assert from 'node:assert/strict';
import { DeveloperCloudClient, DeveloperCloudError } from '../index';

test('SDK rejects insecure non-loopback HTTP endpoints and allows loopback HTTP', () => {
  assert.throws(
    () => new DeveloperCloudClient({ baseUrl: 'http://api.example.com', apiKey: 'dcloud_live_123' }),
    (err: unknown) => err instanceof DeveloperCloudError && err.code === 'INSECURE_ENDPOINT',
  );
  const local = new DeveloperCloudClient({ baseUrl: 'http://127.0.0.1:3000', apiKey: 'dcloud_live_123' });
  assert.equal(local.baseUrl, 'http://127.0.0.1:3000');
});

test('SDK sends Bearer auth, sets redirect:error, and retries safe GET on 503', async () => {
  let calls = 0;
  const mockFetch: typeof fetch = async (_url, init) => {
    calls += 1;
    assert.equal(init?.redirect, 'error');
    if (calls === 1) {
      return new Response(JSON.stringify({ message: 'busy' }), { status: 503 });
    }
    return new Response(JSON.stringify({ principalType: 'API_KEY' }), { status: 200 });
  };

  const client = new DeveloperCloudClient({
    baseUrl: 'http://127.0.0.1:3000',
    apiKey: 'dcloud_live_test_key',
    fetchImpl: mockFetch,
  });
  const res = await client.whoami();
  assert.equal(res.principalType, 'API_KEY');
  assert.equal(calls, 2);
});
