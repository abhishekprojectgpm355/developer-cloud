import test from 'node:test';
import assert from 'node:assert/strict';
import { validateWebOrigins } from '@cloud/provisioning';
import { ValkeyService } from '../valkey/valkey.service';
import { ResourcesService } from '../resources/resources.service';

test('S12B-01: ValkeyService.increment uses atomic Lua script and repairs missing TTL', async () => {
  const store = new Map<string, { val: number; ttl: number }>();
  store.set('stuck:key', { val: 5, ttl: -1 });
  store.set('valid:key', { val: 2, ttl: 45 });

  const fakeRedis = {
    status: 'ready',
    async eval(_lua: string, _numKeys: number, key: string, ttlArg: string) {
      const ttl = Number(ttlArg);
      const entry = store.get(key) ?? { val: 0, ttl: -1 };
      entry.val += 1;
      if (ttl > 0 && (entry.val === 1 || entry.ttl === -1)) {
        entry.ttl = ttl;
      }
      store.set(key, entry);
      return entry.val;
    },
  };

  const svc = new ValkeyService();
  (svc as unknown as { client: unknown }).client = fakeRedis;

  const newVal = await svc.increment('fresh:key', 60);
  assert.equal(newVal, 1);
  assert.equal(store.get('fresh:key')?.ttl, 60);

  const repairedVal = await svc.increment('stuck:key', 60);
  assert.equal(repairedVal, 6);
  assert.equal(store.get('stuck:key')?.ttl, 60);

  const preservedVal = await svc.increment('valid:key', 60);
  assert.equal(preservedVal, 3);
  assert.equal(store.get('valid:key')?.ttl, 45);
});

test('S12B-02: ResourcesService.getUsage serializes BigInt UsageEvent.quantity to decimal string', async () => {
  const svc = new ResourcesService(
    {
      getVerifiedClient: async () => ({
        $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
          fn({
            workspaceEntitlement: {
              upsert: async () => ({
                workspaceId: 'ws1',
                tier: 'FREE',
                simulationOnly: true,
                maxTotalResources: 10,
              }),
            },
            workspaceQuota: {
              upsert: async () => ({}),
              findMany: async () => [],
            },
            resourceAllocation: {
              findMany: async () => [],
            },
          }),
        usageEvent: {
          findMany: async () => [
            {
              id: 'ue_1',
              workspaceId: 'ws1',
              resourceId: 'res_1',
              resourceType: 'OBJECT_STORAGE',
              eventType: 'METERING_OBSERVATION',
              metricId: 'storage.bytes',
              quantity: 9007199254740993n,
              unit: 'bytes',
              countDelta: 0,
              storageMbDelta: 0,
              memoryMbDelta: 0,
              cpuMillicoresDelta: 0,
              metadata: null,
              createdAt: new Date('2026-12-02T00:00:00Z'),
            },
          ],
        },
      }),
    } as never,
    { requireMembership: async () => ({ role: 'OWNER' }) } as never,
    {} as never,
    {} as never,
  );

  const res = await svc.getUsage('u1', 'ws1');
  const serialized = JSON.stringify(res);
  const parsed = JSON.parse(serialized);
  assert.equal(parsed.events[0].quantity, '9007199254740993');
});

test('S12B-03: validateWebOrigins allows only explicitly authorized dev site origins and rejects arbitrary domains', () => {
  const allowed = new Set(['http://studenthub.devcloud.test:8088']);
  const ok = validateWebOrigins(['http://studenthub.devcloud.test:8088'], { allowedDevOrigins: allowed });
  assert.deepEqual(ok, ['http://studenthub.devcloud.test:8088']);

  assert.throws(
    () => validateWebOrigins(['http://other-site.devcloud.test:8088'], { allowedDevOrigins: allowed }),
    /Disallowed web origin/,
  );
  assert.throws(
    () => validateWebOrigins(['http://*.devcloud.test:8088'], { allowedDevOrigins: allowed }),
    /Wildcard/,
  );
});
