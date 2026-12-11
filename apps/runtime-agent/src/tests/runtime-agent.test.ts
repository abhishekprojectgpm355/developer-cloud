import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertNoForbiddenFields,
  resolveApprovedImage,
} from '../allowlist.js';
import {
  assertValidManagedContainerName,
  deriveContainerName,
} from '../docker-cli.js';
import { createRuntimeAgentServer } from '../server.js';

test('allowlist rejects :latest and arbitrary images, accepts pinned allowlisted images', () => {
  assert.equal(resolveApprovedImage('nginx:latest'), null);
  assert.equal(resolveApprovedImage('alpine:3.21'), null);
  assert.equal(resolveApprovedImage('evil.registry.io/app:v1'), null);

  const whoami = resolveApprovedImage('whoami-http');
  assert.ok(whoami);
  assert.equal(whoami.license, 'Apache-2.0');
  assert.match(whoami.reference, /@sha256:[a-f0-9]{64}$/);
});

test('assertNoForbiddenFields blocks privileged options, mounts, and network modes', () => {
  for (const field of [
    'binds',
    'mounts',
    'privileged',
    'capAdd',
    'networkMode',
    'entrypoint',
    'dockerSocket',
    'devices',
  ]) {
    assert.throws(
      () => assertNoForbiddenFields({ [field]: true }),
      /Forbidden runtime option rejected/,
    );
  }
});

test('deriveContainerName produces deterministic names and rejects invalid patterns', () => {
  const name = deriveContainerName('res_123', 'dep_456');
  assert.equal(name, 'dc-app-res123-dep456');
  assert.doesNotThrow(() => assertValidManagedContainerName(name));
  assert.throws(() => assertValidManagedContainerName('unrelated-container'));
  assert.throws(() => assertValidManagedContainerName('dc-app-../bad'));
});

test('runtime agent HTTP server enforces Bearer auth and rejects forbidden fields', async () => {
  const token = 'test-runtime-agent-token-0123456789abcdef';
  const server = createRuntimeAgentServer(token);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const health = await fetch(`${baseUrl}/v1/health`);
    assert.equal(health.status, 200);

    const unauth = await fetch(`${baseUrl}/v1/images`);
    assert.equal(unauth.status, 401);

    const imgs = await fetch(`${baseUrl}/v1/images`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(imgs.status, 200);
    const imgsJson = (await imgs.json()) as { images: unknown[] };
    assert.equal(imgsJson.images.length, 2);

    const badCreate = await fetch(`${baseUrl}/v1/containers/create`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        workspaceId: 'ws1',
        resourceId: 'res1',
        applicationId: 'app1',
        deploymentId: 'dep1',
        imageKeyOrRef: 'whoami-http',
        privileged: true,
      }),
    });
    assert.equal(badCreate.status, 400);
    const badJson = (await badCreate.json()) as { error: string };
    assert.match(badJson.error, /Forbidden runtime option rejected: privileged/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
