import test from 'node:test';
import assert from 'node:assert/strict';
import type { VerifiedPrismaClient } from '@cloud/database';
import { ProviderRegistry } from '@cloud/provisioning';
import {
  ResourceOperationProcessor,
  UnrecoverableOperationError,
} from '../processor';

interface InMemoryStore {
  resources: Map<string, Record<string, unknown>>;
  operations: Map<string, Record<string, unknown>>;
  allocations: Map<string, Record<string, unknown>>;
  usageEvents: Array<Record<string, unknown>>;
  outboxEvents: Array<Record<string, unknown>>;
}

function makePrismaStub(store: InMemoryStore): VerifiedPrismaClient {
  const api: Record<string, unknown> = {
    resource: {
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = store.resources.get(where.id)!;
        const next = { ...cur, ...data };
        store.resources.set(where.id, next);
        return next;
      },
    },
    resourceOperation: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const op = store.operations.get(where.id);
        if (!op) return null;
        return { ...op, resource: store.resources.get(op.resourceId as string) ?? null };
      },
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => {
        const op = store.operations.get(where.id)!;
        return { ...op, resource: store.resources.get(op.resourceId as string)! };
      },
      findMany: async ({ where }: { where: { status: string } }) => {
        return Array.from(store.operations.values())
          .filter((op) => op.status === where.status)
          .map((op) => ({ ...op, resource: store.resources.get(op.resourceId as string) }));
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = store.operations.get(where.id)!;
        const next = { ...cur, ...data };
        store.operations.set(where.id, next);
        return next;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; status: string | { in: string[] }; attemptCount?: number };
        data: Record<string, unknown>;
      }) => {
        const cur = store.operations.get(where.id);
        if (!cur) return { count: 0 };
        const allowed =
          typeof where.status === 'string'
            ? cur.status === where.status
            : where.status.in.includes(cur.status as string);
        if (!allowed) return { count: 0 };
        if (where.attemptCount !== undefined && cur.attemptCount !== where.attemptCount) return { count: 0 };
        const next = { ...cur };
        for (const [k, v] of Object.entries(data)) {
          if (v && typeof v === 'object' && 'increment' in (v as Record<string, unknown>)) {
            next[k] = ((cur[k] as number) ?? 0) + ((v as { increment: number }).increment);
          } else {
            next[k] = v;
          }
        }
        store.operations.set(where.id, next);
        return { count: 1 };
      },
    },
    resourceAllocation: {
      findUnique: async ({ where }: { where: { resourceId: string } }) =>
        store.allocations.get(where.resourceId) ?? null,
      updateMany: async ({
        where,
        data,
      }: {
        where: { resourceId: string; active: boolean };
        data: Record<string, unknown>;
      }) => {
        const alloc = store.allocations.get(where.resourceId);
        if (!alloc || alloc.active !== where.active) return { count: 0 };
        store.allocations.set(where.resourceId, { ...alloc, ...data });
        return { count: 1 };
      },
    },
    usageEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        store.usageEvents.push(data);
        return data;
      },
    },
    outboxEvent: {
      findMany: async () => store.outboxEvents.filter((e) => e.status === 'PENDING'),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const ev = { id: `outbox-${store.outboxEvents.length + 1}`, status: 'PENDING', attempts: 0, ...data };
        store.outboxEvents.push(ev);
        return ev;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const idx = store.outboxEvents.findIndex((e) => e.id === where.id);
        if (idx >= 0) {
          store.outboxEvents[idx] = { ...store.outboxEvents[idx], ...data };
        }
        return store.outboxEvents[idx];
      },
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(api),
  };

  return api as unknown as VerifiedPrismaClient;
}

function seedStore(overrides?: { spec?: Record<string, unknown>; opType?: string; opStatus?: string; resStatus?: string }): InMemoryStore {
  return {
    resources: new Map([
      [
        'res-1',
        {
          id: 'res-1',
          workspaceId: 'ws-1',
          projectId: 'proj-1',
          environmentId: 'env-1',
          name: 'Media Bucket',
          slug: 'media-bucket',
          type: 'OBJECT_STORAGE',
          provider: 'MOCK',
          isSimulation: true,
          status: overrides?.resStatus ?? 'PROVISIONING',
          spec: overrides?.spec ?? { storageMb: 256 },
          providerRef: 'mock_object_storage_res-1',
        },
      ],
    ]),
    operations: new Map([
      [
        'op-1',
        {
          id: 'op-1',
          workspaceId: 'ws-1',
          resourceId: 'res-1',
          type: overrides?.opType ?? 'PROVISION',
          status: overrides?.opStatus ?? 'PENDING',
          attemptCount: 0,
          maxAttempts: 3,
          updatedAt: new Date(Date.now() - 300_000),
        },
      ],
    ]),
    allocations: new Map([
      [
        'res-1',
        {
          id: 'alloc-1',
          workspaceId: 'ws-1',
          resourceId: 'res-1',
          resourceType: 'OBJECT_STORAGE',
          count: 1,
          storageMb: 256,
          memoryMb: 0,
          cpuMillicores: 0,
          active: true,
        },
      ],
    ]),
    usageEvents: [],
    outboxEvents: [],
  };
}

test('WRK-01 & WRK-02: Provisioning succeeds and duplicate delivery is idempotent', async () => {
  const store = seedStore();
  const processor = new ResourceOperationProcessor(makePrismaStub(store), new ProviderRegistry());

  const first = await processor.processOperation({
    workspaceId: 'ws-1',
    resourceId: 'res-1',
    operationId: 'op-1',
    operationType: 'PROVISION',
  });
  assert.equal(first.outcome, 'PROVISIONED');
  assert.equal(store.resources.get('res-1')?.status, 'READY');
  assert.equal(store.operations.get('op-1')?.status, 'SUCCEEDED');
  assert.equal(store.usageEvents.length, 1);

  const duplicate = await processor.processOperation({
    workspaceId: 'ws-1',
    resourceId: 'res-1',
    operationId: 'op-1',
    operationType: 'PROVISION',
  });
  assert.equal(duplicate.outcome, 'SKIPPED_ALREADY_TERMINAL');
});

test('A stale worker attempt cannot finalize a resource owned by a newer attempt', async () => {
  const store = seedStore();
  const registry = {
    resolveForType: () => ({
      provision: async () => {
        const running = store.operations.get('op-1')!;
        store.operations.set('op-1', { ...running, attemptCount: 2 });
        return { providerRef: 'old-attempt', metadata: {}, provider: 'MOCK', isSimulation: true };
      },
    }),
  } as unknown as ProviderRegistry;
  const processor = new ResourceOperationProcessor(makePrismaStub(store), registry);
  const result = await processor.processOperation({
    workspaceId: 'ws-1', resourceId: 'res-1', operationId: 'op-1', operationType: 'PROVISION',
  });
  assert.equal(result.outcome, 'SKIPPED_LEASE_LOST');
  assert.equal(store.resources.get('res-1')?.status, 'PROVISIONING');
  assert.equal(store.operations.get('op-1')?.attemptCount, 2);
});

test('WRK-03: Transient failure retries and succeeds; permanent failure is Unrecoverable', async () => {
  const transientStore = seedStore({ spec: { simulateTransientFailures: 1 } });
  const processor1 = new ResourceOperationProcessor(
    makePrismaStub(transientStore),
    new ProviderRegistry(),
  );

  await assert.rejects(() =>
    processor1.processOperation({
      workspaceId: 'ws-1',
      resourceId: 'res-1',
      operationId: 'op-1',
      operationType: 'PROVISION',
    }),
  );
  assert.equal(transientStore.operations.get('op-1')?.status, 'FAILED');
  assert.equal(transientStore.resources.get('res-1')?.status, 'PROVISIONING');

  const retrySuccess = await processor1.processOperation({
    workspaceId: 'ws-1',
    resourceId: 'res-1',
    operationId: 'op-1',
    operationType: 'PROVISION',
  });
  assert.equal(retrySuccess.outcome, 'PROVISIONED');
  assert.equal(transientStore.resources.get('res-1')?.status, 'READY');

  const permStore = seedStore({ spec: { simulateFailure: true } });
  const processor2 = new ResourceOperationProcessor(
    makePrismaStub(permStore),
    new ProviderRegistry(),
  );
  await assert.rejects(
    () =>
      processor2.processOperation({
        workspaceId: 'ws-1',
        resourceId: 'res-1',
        operationId: 'op-1',
        operationType: 'PROVISION',
      }),
    UnrecoverableOperationError,
  );
  assert.equal(permStore.resources.get('res-1')?.status, 'FAILED');
});

test('WRK-04: Outbox dispatch and stale-operation recovery', async () => {
  const store = seedStore({ opStatus: 'RUNNING' });
  const enqueuedIds: string[] = [];
  const processor = new ResourceOperationProcessor(makePrismaStub(store), new ProviderRegistry(), {
    enqueueOperation: async (p) => {
      enqueuedIds.push(p.operationId);
    },
  });

  const recovered = await processor.recoverStaleOperations(60_000);
  assert.equal(recovered, 1);
  assert.equal(store.operations.get('op-1')?.status, 'PENDING');
  assert.equal(store.resources.get('res-1')?.status, 'PROVISIONING');

  const dispatched = await processor.dispatchPendingOutboxEvents();
  assert.equal(dispatched, 1);
  assert.deepEqual(enqueuedIds, ['op-1']);
});

test('WRK-05: Deprovision releases allocation on confirmation and preserves it on failure', async () => {
  const failStore = seedStore({
    opType: 'DEPROVISION',
    resStatus: 'DELETING',
    spec: { simulateDeleteFailure: true },
  });
  failStore.operations.set('op-1', {
    ...failStore.operations.get('op-1')!,
    attemptCount: 2,
    maxAttempts: 3,
  });
  const failProc = new ResourceOperationProcessor(makePrismaStub(failStore), new ProviderRegistry());
  await assert.rejects(() =>
    failProc.processOperation({
      workspaceId: 'ws-1',
      resourceId: 'res-1',
      operationId: 'op-1',
      operationType: 'DEPROVISION',
    }),
  );
  assert.equal(failStore.resources.get('res-1')?.status, 'DELETION_FAILED');
  assert.equal(failStore.allocations.get('res-1')?.active, true);

  const okStore = seedStore({ opType: 'DEPROVISION', resStatus: 'DELETING' });
  const okProc = new ResourceOperationProcessor(makePrismaStub(okStore), new ProviderRegistry());
  const res = await okProc.processOperation({
    workspaceId: 'ws-1',
    resourceId: 'res-1',
    operationId: 'op-1',
    operationType: 'DEPROVISION',
  });
  assert.equal(res.outcome, 'DEPROVISIONED');
  assert.equal(okStore.resources.get('res-1')?.status, 'DELETED');
  assert.equal(okStore.allocations.get('res-1')?.active, false);
  assert.equal(okStore.usageEvents[0]?.eventType, 'ALLOCATION_RELEASED');
});
