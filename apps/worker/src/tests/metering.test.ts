import assert from 'node:assert/strict';
import test from 'node:test';
import { computeLineAmountMinor, getMetricDefinition } from '@cloud/provisioning';
import { MeteringCollector } from '../metering-collector';

test('MTR-01: Idempotent ingestion ignores duplicate dedupKey and does not double-aggregate', async () => {
  const seenDedupKeys = new Set<string>();
  const aggregates = new Map<string, { observedTotal: bigint; sampleCount: number; missingCount: number; quality: string }>();

  const fakeDb = {
    usageEvent: {
      create: async ({ data }: { data: { dedupKey: string } }) => {
        if (seenDedupKeys.has(data.dedupKey)) {
          const err = new Error('Duplicate dedupKey') as Error & { code?: string };
          err.code = 'P2002';
          throw err;
        }
        seenDedupKeys.add(data.dedupKey);
        return data;
      },
    },
    usageAggregate: {
      findFirst: async ({ where }: { where: { metricId: string; periodType: string } }) => {
        return aggregates.get(`${where.metricId}:${where.periodType}`)
          ? { id: `${where.metricId}:${where.periodType}`, ...aggregates.get(`${where.metricId}:${where.periodType}`)! }
          : null;
      },
      create: async ({ data }: { data: { metricId: string; periodType: string; observedTotal: bigint; sampleCount: number; missingCount: number; quality: string } }) => {
        aggregates.set(`${data.metricId}:${data.periodType}`, {
          observedTotal: data.observedTotal,
          sampleCount: data.sampleCount,
          missingCount: data.missingCount,
          quality: data.quality,
        });
        return data;
      },
      update: async ({ where, data }: { where: { id: string }; data: { observedTotal: bigint; sampleCount: number; quality: string } }) => {
        const cur = aggregates.get(where.id)!;
        aggregates.set(where.id, { ...cur, ...data });
        return aggregates.get(where.id);
      },
    },
  };

  const collector = new MeteringCollector(fakeDb as never, undefined, 300);
  const wStart = new Date('2026-12-01T00:00:00.000Z');
  const wEnd = new Date('2026-12-01T00:05:00.000Z');
  const wKey = wStart.toISOString();

  const first = await collector.ingestObservation(
    {
      workspaceId: 'ws_1',
      resourceId: 'res_1',
      resourceType: 'OBJECT_STORAGE',
      metricId: 'storage.stored_bytes',
      quantity: 1024n,
      quality: 'OBSERVED',
    },
    wStart,
    wEnd,
    wKey,
  );
  const duplicate = await collector.ingestObservation(
    {
      workspaceId: 'ws_1',
      resourceId: 'res_1',
      resourceType: 'OBJECT_STORAGE',
      metricId: 'storage.stored_bytes',
      quantity: 1024n,
      quality: 'OBSERVED',
    },
    wStart,
    wEnd,
    wKey,
  );

  assert.equal(first, true);
  assert.equal(duplicate, false);
  assert.equal(aggregates.get('storage.stored_bytes:MONTHLY')?.observedTotal, 1024n);
  assert.equal(aggregates.get('storage.stored_bytes:MONTHLY')?.sampleCount, 1);

  // Second distinct window uses TIME_WEIGHTED_AVG rather than blindly summing gauge bytes
  const wStart2 = new Date('2026-12-01T00:05:00.000Z');
  const wEnd2 = new Date('2026-12-01T00:10:00.000Z');
  await collector.ingestObservation(
    {
      workspaceId: 'ws_1',
      resourceId: 'res_1',
      resourceType: 'OBJECT_STORAGE',
      metricId: 'storage.stored_bytes',
      quantity: 2048n,
      quality: 'OBSERVED',
    },
    wStart2,
    wEnd2,
    wStart2.toISOString(),
  );
  assert.equal(aggregates.get('storage.stored_bytes:MONTHLY')?.observedTotal, 1536n);
  assert.equal(aggregates.get('storage.stored_bytes:MONTHLY')?.sampleCount, 2);
});

test('MTR-02: Missing observations are marked UNAVAILABLE and never fabricated as zero', async () => {
  const def = getMetricDefinition('static.traffic_bytes');
  assert.ok(def);
  assert.equal(def.billableEligible, false);
  assert.equal(def.missingDataBehavior, 'MARK_UNAVAILABLE_NOT_ZERO');

  const createdAggs: Array<{ quality: string; missingCount: number; sampleCount: number }> = [];
  const fakeDb = {
    usageEvent: { create: async ({ data }: { data: unknown }) => data },
    usageAggregate: {
      findFirst: async () => null,
      create: async ({ data }: { data: { quality: string; missingCount: number; sampleCount: number } }) => {
        createdAggs.push(data);
        return data;
      },
    },
  };
  const collector = new MeteringCollector(fakeDb as never, undefined, 300);
  await collector.ingestObservation(
    {
      workspaceId: 'ws_1',
      resourceId: 'res_site',
      resourceType: 'STATIC_SITE',
      metricId: 'static.traffic_bytes',
      quantity: 0n,
      quality: 'UNAVAILABLE',
    },
    new Date('2026-12-01T00:00:00.000Z'),
    new Date('2026-12-01T00:05:00.000Z'),
    '2026-12-01T00:00:00.000Z',
  );
  assert.equal(createdAggs[0]?.quality, 'UNAVAILABLE');
  assert.equal(createdAggs[0]?.missingCount, 1);
  assert.equal(createdAggs[0]?.sampleCount, 0);
});

test('MTR-03: Exact BigInt billing calculation avoids floating point errors', () => {
  // 150 MiB overage @ INR 2.50 per MiB -> 250 paise per 1 MiB = 37500 paise (INR 375.00)
  const amount = computeLineAmountMinor(150n, 250n, 1n, 1n);
  assert.equal(amount, 37500);
  // Fractional rate: 1,073,741,824 bytes (1 GiB) @ INR 10.00 (1000 paise) per 1 GiB
  const gibAmount = computeLineAmountMinor(1073741824n, 1000n, 1n, 1073741824n);
  assert.equal(gibAmount, 1000);
});
