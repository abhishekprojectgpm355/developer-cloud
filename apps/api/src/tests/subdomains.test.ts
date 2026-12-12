import assert from 'node:assert/strict';
import test from 'node:test';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { SubdomainsService } from '../subdomains/subdomains.service';

test('DNS changes require workspace ownership and never overwrite an unmanaged record', async (t) => {
  const settings = {
    SUBDOMAIN_DNS_SUFFIX: 'tenant.example.com',
    SUBDOMAIN_CLOUDFLARE_ZONE_ID: 'a'.repeat(32),
    SUBDOMAIN_CLOUDFLARE_TOKEN: 'test-only',
  };
  const before = Object.fromEntries(Object.keys(settings).map((key) => [key, process.env[key]]));
  Object.assign(process.env, settings);
  t.after(() => {
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const subdomain = { id: 'host', workspaceId: 'owner', hostname: 'app.tenant.example.com', target: null };
  let records: object[] = [];
  const calls = t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) =>
    Response.json({ success: true, result: options.method === 'GET' ? records : {} }));
  const tx = {
    $queryRaw: async () => [],
    managedSubdomain: {
      findFirst: async ({ where }: { where: { id: string; workspaceId: string } }) =>
        where.id === subdomain.id && where.workspaceId === subdomain.workspaceId ? subdomain : null,
      update: async ({ data }: { data: { target: string } }) => ({ ...subdomain, ...data }),
    },
  };
  const service = new SubdomainsService({
    getVerifiedClient: async () => ({ $transaction: async (work: (client: typeof tx) => unknown) => work(tx) }),
  } as never, { requireMembership: async () => ({ workspace: { status: 'ACTIVE' } }) } as never);

  await assert.rejects(service.configure('user', 'other', 'host', 'service.example.net'), NotFoundException);
  assert.equal(calls.mock.callCount(), 0);
  records = [{ id: 'unmanaged', type: 'CNAME', name: subdomain.hostname }];
  await assert.rejects(service.configure('user', 'owner', 'host', 'service.example.net'), ConflictException);
  assert.equal(calls.mock.callCount(), 1);
  records = [];
  const result = await service.configure('user', 'owner', 'host', 'service.example.net');
  assert.equal(result.target, 'service.example.net');
  const request = calls.mock.calls.at(-1)?.arguments[1] as RequestInit;
  assert.equal(request.method, 'POST');
  assert.deepEqual(JSON.parse(request.body as string), {
    type: 'CNAME', name: subdomain.hostname, content: 'service.example.net',
    comment: 'developer-cloud-subdomain:host', proxied: false, ttl: 300,
  });
});
