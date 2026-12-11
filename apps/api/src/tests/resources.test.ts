import test from 'node:test';
import assert from 'node:assert/strict';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { DatabaseClient, VerifiedPrismaClient } from '@cloud/database';
import { DatabaseService } from '../database/database.service';
import { QueueProducerService } from '../resources/queue-producer.service';
import { ResourcesService } from '../resources/resources.service';
import { AuditService } from '../workspaces/audit.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';
import { WorkspacesService } from '../workspaces/workspaces.service';

function makeDbSvc(prismaStub: Record<string, unknown>): DatabaseService {
  const client: DatabaseClient = {
    isClosed: false,
    isIdentityVerified: true,
    getPoolMetrics: () => ({ totalCount: 1, idleCount: 1, waitingCount: 0 }),
    verifyRuntimeIdentity: async () => ({
      database: 'developer_cloud',
      sessionUser: 'cloud_app',
      currentUser: 'cloud_app',
      schema: 'cloud',
    }),
    getVerifiedClient: async () => prismaStub as unknown as VerifiedPrismaClient,
    close: async () => {},
  };
  return DatabaseService.createForTesting(client);
}

function makeQueueProducerStub(): QueueProducerService {
  return {
    enqueueOperation: async () => true,
    onModuleDestroy: async () => {},
  } as unknown as QueueProducerService;
}

function makeTxAndPrisma(opts: {
  role: 'OWNER' | 'ADMIN' | 'DEVELOPER' | 'VIEWER';
  projectStatus?: 'ACTIVE' | 'ARCHIVED';
  envStatus?: 'ACTIVE' | 'ARCHIVED';
  activeAllocations?: Array<{
    resourceType: string;
    count: number;
    storageMb: number;
    memoryMb: number;
    cpuMillicores: number;
  }>;
  idempotencyHit?: { requestHash: string; responseBody: Record<string, unknown> } | null;
}) {
  let resourceCreateCount = 0;

  const tx: Record<string, unknown> = {
    $executeRaw: async () => 1,
    idempotencyRecord: {
      findUnique: async () =>
        opts.idempotencyHit
          ? {
              ...opts.idempotencyHit,
              expiresAt: new Date(Date.now() + 60_000),
            }
          : null,
      upsert: async () => ({}),
      create: async () => ({}),
    },
    workspaceEntitlement: {
      upsert: async () => ({
        id: 'ent-1',
        workspaceId: 'ws-1',
        tier: 'FREE',
        simulationOnly: true,
        maxTotalResources: 10,
      }),
    },
    workspaceQuota: {
      upsert: async () => ({}),
      findUniqueOrThrow: async () => ({
        id: 'q-1',
        workspaceId: 'ws-1',
        resourceType: 'OBJECT_STORAGE',
        maxCount: 3,
        maxStorageMb: 1024,
        maxMemoryMb: 0,
        maxCpuMillicores: 0,
      }),
    },
    resourceAllocation: {
      findMany: async () => opts.activeAllocations ?? [],
      create: async () => ({}),
    },
    resource: {
      create: async (args: { data: Record<string, unknown> }) => {
        resourceCreateCount++;
        return { id: `res-${resourceCreateCount}`, ...args.data };
      },
      count: async () => 1,
    },
    resourceOperation: {
      create: async (args: { data: Record<string, unknown> }) => ({
        id: 'op-1',
        ...args.data,
      }),
    },
    usageEvent: { create: async () => ({}) },
    outboxEvent: {
      create: async () => ({ id: 'outbox-1' }),
    },
    auditEvent: { create: async () => ({}) },
  };

  const prisma = {
    workspaceMember: {
      findUnique: async () => ({
        id: 'mem-1',
        workspaceId: 'ws-1',
        userId: 'user-1',
        role: opts.role,
        workspace: { id: 'ws-1', status: 'ACTIVE' },
      }),
    },
    project: {
      findFirst: async () => ({
        id: 'proj-1',
        workspaceId: 'ws-1',
        status: opts.projectStatus ?? 'ACTIVE',
      }),
      findUnique: async () => ({
        id: 'proj-1',
        workspaceId: 'ws-1',
        status: opts.projectStatus ?? 'ACTIVE',
      }),
    },
    environment: {
      findFirst: async () => ({
        id: 'env-1',
        workspaceId: 'ws-1',
        projectId: 'proj-1',
        status: opts.envStatus ?? 'ACTIVE',
      }),
      findUnique: async () => ({
        id: 'env-1',
        workspaceId: 'ws-1',
        projectId: 'proj-1',
        status: opts.envStatus ?? 'ACTIVE',
      }),
    },
    outboxEvent: {
      updateMany: async () => ({ count: 1 }),
    },
    $transaction: async (fn: (t: Record<string, unknown>) => Promise<unknown>) => fn(tx),
  };

  return { prisma, getResourceCreateCount: () => resourceCreateCount };
}

test('RES-01: VIEWER cannot create, retry, or delete resources', async () => {
  const { prisma } = makeTxAndPrisma({ role: 'VIEWER' });
  const dbSvc = makeDbSvc(prisma);
  const authz = new WorkspaceAuthzService(dbSvc);
  const svc = new ResourcesService(
    dbSvc,
    authz,
    new AuditService(dbSvc, authz),
    makeQueueProducerStub(),
  );

  await assert.rejects(
    () => svc.createResource('user-1', 'ws-1', 'proj-1', 'env-1', { name: 'Bucket', type: 'OBJECT_STORAGE' }),
    ForbiddenException,
  );
  await assert.rejects(() => svc.retryResource('user-1', 'ws-1', 'res-1'), ForbiddenException);
  await assert.rejects(() => svc.deleteResource('user-1', 'ws-1', 'res-1'), ForbiddenException);
});

test('RES-02: DEVELOPER cannot delete resources (OWNER/ADMIN only)', async () => {
  const { prisma } = makeTxAndPrisma({ role: 'DEVELOPER' });
  const dbSvc = makeDbSvc(prisma);
  const authz = new WorkspaceAuthzService(dbSvc);
  const svc = new ResourcesService(
    dbSvc,
    authz,
    new AuditService(dbSvc, authz),
    makeQueueProducerStub(),
  );

  await assert.rejects(() => svc.deleteResource('user-1', 'ws-1', 'res-1'), ForbiddenException);
});

test('RES-03: Cannot create resource in archived project or environment', async () => {
  const { prisma } = makeTxAndPrisma({ role: 'OWNER', envStatus: 'ARCHIVED' });
  const dbSvc = makeDbSvc(prisma);
  const authz = new WorkspaceAuthzService(dbSvc);
  const svc = new ResourcesService(
    dbSvc,
    authz,
    new AuditService(dbSvc, authz),
    makeQueueProducerStub(),
  );

  await assert.rejects(
    () => svc.createResource('user-1', 'ws-1', 'proj-1', 'env-1', { name: 'Bucket', type: 'OBJECT_STORAGE' }),
    ConflictException,
  );
});

test('RES-04: Cannot archive project or environment while unresolved resources exist', async () => {
  const { prisma } = makeTxAndPrisma({ role: 'OWNER' });
  const dbSvc = makeDbSvc(prisma);
  const authz = new WorkspaceAuthzService(dbSvc);
  const wsSvc = new WorkspacesService(dbSvc, authz, new AuditService(dbSvc, authz));

  await assert.rejects(() => wsSvc.archiveProject('user-1', 'ws-1', 'proj-1'), ConflictException);
  await assert.rejects(
    () => wsSvc.archiveEnvironment('user-1', 'ws-1', 'proj-1', 'env-1'),
    ConflictException,
  );
});

test('RES-05: Idempotency-Key replays stored response and rejects payload mismatch', async () => {
  const { prisma, getResourceCreateCount } = makeTxAndPrisma({
    role: 'OWNER',
    idempotencyHit: {
      requestHash: 'wrong-hash',
      responseBody: { resource: { id: 'res-existing' } },
    },
  });
  const dbSvc = makeDbSvc(prisma);
  const authz = new WorkspaceAuthzService(dbSvc);
  const svc = new ResourcesService(
    dbSvc,
    authz,
    new AuditService(dbSvc, authz),
    makeQueueProducerStub(),
  );

  await assert.rejects(
    () =>
      svc.createResource(
        'user-1',
        'ws-1',
        'proj-1',
        'env-1',
        { name: 'Bucket', type: 'OBJECT_STORAGE' },
        'idem-1',
      ),
    ConflictException,
  );
  assert.equal(getResourceCreateCount(), 0);
});

test('RES-06: Quota enforcement blocks exceeding free-tier storage or count limits', async () => {
  const { prisma, getResourceCreateCount } = makeTxAndPrisma({
    role: 'OWNER',
    activeAllocations: [
      { resourceType: 'OBJECT_STORAGE', count: 1, storageMb: 512, memoryMb: 0, cpuMillicores: 0 },
      { resourceType: 'OBJECT_STORAGE', count: 1, storageMb: 512, memoryMb: 0, cpuMillicores: 0 },
    ],
  });
  const dbSvc = makeDbSvc(prisma);
  const authz = new WorkspaceAuthzService(dbSvc);
  const svc = new ResourcesService(
    dbSvc,
    authz,
    new AuditService(dbSvc, authz),
    makeQueueProducerStub(),
  );

  await assert.rejects(
    () =>
      svc.createResource('user-1', 'ws-1', 'proj-1', 'env-1', {
        name: 'Overflow Bucket',
        type: 'OBJECT_STORAGE',
        spec: { storageMb: 256 },
      }),
    ConflictException,
  );
  assert.equal(getResourceCreateCount(), 0);
});


test('Retry rejects a superseded failed operation and reuses an expired key for the latest failure', async () => {
  const { prisma } = makeTxAndPrisma({ role: 'OWNER' });
  let stored: { expiresAt: Date; requestHash: string; responseBody: unknown } = {
    expiresAt: new Date(0),
    requestHash: 'expired',
    responseBody: {},
  };
  let queued = 0;
  const resource = { id: 'res-1', status: 'FAILED', workspaceId: 'ws-1', projectId: 'proj-1', environmentId: 'env-1' };
  const database = makeDbSvc({
    ...prisma,
    resourceOperation: {
      findUnique: async ({ where }: { where: { workspaceId_id: { id: string } } }) => ({
        id: where.workspaceId_id.id,
        status: 'FAILED',
        resourceId: resource.id,
        resource,
      }),
    },
    $transaction: async (run: (tx: unknown) => Promise<unknown>) => run({
      $executeRaw: async () => 1,
      idempotencyRecord: {
        findUnique: async () => stored,
        upsert: async ({ update }: { update: typeof stored }) => { stored = update; },
      },
      resource: {
        findUnique: async () => resource,
        update: async () => ({ ...resource, status: 'PROVISIONING' }),
      },
      resourceOperation: {
        findFirst: async () => ({ id: 'latest', status: 'FAILED' }),
        create: async () => { queued++; return { id: 'retry' }; },
      },
      outboxEvent: { create: async () => ({ id: 'outbox-1' }) },
      auditEvent: { create: async () => ({}) },
    }),
  });
  const authz = new WorkspaceAuthzService(database);
  const svc = new ResourcesService(database, authz, new AuditService(database, authz), makeQueueProducerStub());

  await assert.rejects(() => svc.retryOperation('user-1', 'ws-1', 'older', 'key'), /latest failed operation/);
  const accepted = await svc.retryOperation('user-1', 'ws-1', 'latest', 'key');
  assert.deepEqual(await svc.retryOperation('user-1', 'ws-1', 'latest', 'key'), accepted);
  await assert.rejects(() => svc.retryOperation('user-1', 'ws-1', 'older', 'key'), /different request/);
  assert.equal(queued, 1);
});
