import assert from 'node:assert/strict';
import test from 'node:test';
import { createBuildAgentServer } from '../main';

test('BLD-AGENT-01: Build agent rejects unauthorized requests and unapproved fixtures', async () => {
  const server = createBuildAgentServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const unauth = await fetch(`${baseUrl}/builds/execute`, { method: 'POST' });
    assert.equal(unauth.status, 401);

    const badFixture = await fetch(
      `${baseUrl}/builds/execute?buildId=b1&repositoryPath=ws-abc/app&fixtureKey=untrusted-dockerfile`,
      {
        method: 'POST',
        headers: { Authorization: 'Bearer devcloud-build-agent-local-token' },
      },
    );
    assert.equal(badFixture.status, 400);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
