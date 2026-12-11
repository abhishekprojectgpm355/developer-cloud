import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import type { S3Client } from '@aws-sdk/client-s3';
import type { DatabaseClient, VerifiedPrismaClient } from '@cloud/database';
import { Readable } from 'stream';
import { DatabaseService } from '../database/database.service';
import { ResourcesService } from '../resources/resources.service';
import { StorageService } from '../storage/storage.service';
import { validateObjectKey } from '../storage/storage-validation';
import { AuditService } from '../workspaces/audit.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';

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

function makeStorageService(opts: {
  role?: 'OWNER' | 'ADMIN' | 'DEVELOPER' | 'VIEWER' | null;
  bucketExists?: boolean;
  allocatedBytes?: bigint;
  usedBytes?: bigint;
  reservedBytes?: bigint;
  objectCount?: number;
  s3Send?: (cmd: unknown) => Promise<unknown>;
}) {
  let currentUsed = opts.usedBytes ?? 0n;
  let currentReserved = opts.reservedBytes ?? 0n;
  const currentCount = opts.objectCount ?? 0;

  const bucketRow = {
    id: 'bkt-1',
    resourceId: 'res-1',
    workspaceId: 'ws-1',
    physicalBucket: 'dc-res1',
    provider: 'SEAWEEDFS',
    allocatedBytes: opts.allocatedBytes ?? 1024n,
    usedBytes: currentUsed,
    reservedBytes: currentReserved,
    objectCount: currentCount,
    accessMode: 'PRIVATE',
    lastReconciledAt: null,
    resource: {
      id: 'res-1',
      workspaceId: 'ws-1',
      projectId: 'proj-1',
      environmentId: 'env-1',
      name: 'Bucket',
      slug: 'bucket',
      provider: 'SEAWEEDFS',
      isSimulation: false,
      status: 'READY',
      errorCode: null,
      errorMessage: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  };

  const prisma: Record<string, unknown> = {
    $executeRaw: async () => 1,
    workspaceMember: {
      findUnique: async () =>
        opts.role === null
          ? null
          : {
              id: 'mem-1',
              workspaceId: 'ws-1',
              userId: 'user-1',
              role: opts.role ?? 'OWNER',
              workspace: { id: 'ws-1', status: 'ACTIVE' },
            },
    },
    storageBucket: {
      findFirst: async () => (opts.bucketExists === false ? null : bucketRow),
      findUniqueOrThrow: async () => ({
        ...bucketRow,
        usedBytes: currentUsed,
        reservedBytes: currentReserved,
        objectCount: currentCount,
      }),
      update: async ({ data }: { data: Record<string, unknown> }) => {
        if (data.reservedBytes && typeof data.reservedBytes === 'object' && 'increment' in (data.reservedBytes as Record<string, unknown>)) {
          currentReserved += (data.reservedBytes as { increment: bigint }).increment;
        } else if (typeof data.reservedBytes === 'bigint') {
          currentReserved = data.reservedBytes;
        }
        if (typeof data.usedBytes === 'bigint') {
          currentUsed = data.usedBytes;
        }
        return { ...bucketRow, usedBytes: currentUsed, reservedBytes: currentReserved };
      },
    },
    resource: {
      findFirst: async () => null,
    },
    storageObject: {
      findUnique: async () => null,
      count: async () => currentCount,
      upsert: async ({ create }: { create: Record<string, unknown> }) => ({
        id: 'obj-1',
        ...create,
      }),
    },
    storageUploadReservation: {
      findMany: async () => [],
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'rsv-1',
        ...data,
      }),
      update: async () => ({}),
    },
    usageEvent: { create: async () => ({}) },
    auditEvent: { create: async () => ({}) },
    $transaction: async (fn: (tx: Record<string, unknown>) => Promise<unknown>) => fn(prisma),
  };

  const dbSvc = makeDbSvc(prisma);
  const authz = new WorkspaceAuthzService(dbSvc);
  const audit = new AuditService(dbSvc, authz);
  const resourcesStub = {
    deleteResource: async () => ({ resource: { id: 'res-1', status: 'DELETING' } }),
  } as unknown as ResourcesService;

  const s3Stub = {
    send: opts.s3Send ?? (async () => ({ ETag: '"abc123"' })),
  } as unknown as S3Client;

  const svc = new StorageService(dbSvc, authz, audit, resourcesStub);
  svc.setS3ClientFactoryForTesting(() => s3Stub);
  return svc;
}

test('STG-01: Object key validation blocks path traversal and allows safe keys', () => {
  assert.throws(() => validateObjectKey('../secret.txt'), BadRequestException);
  assert.throws(() => validateObjectKey('a/../b.txt'), BadRequestException);
  assert.throws(() => validateObjectKey('/leading.txt'), BadRequestException);
  assert.throws(() => validateObjectKey('bad\\path.txt'), BadRequestException);
  assert.equal(validateObjectKey('docs/2026/hello world (v1).txt'), 'docs/2026/hello world (v1).txt');
  assert.equal(validateObjectKey('folder/', true), 'folder/');
});

test('STG-02: VIEWER cannot upload/delete objects; DEVELOPER cannot delete bucket', async () => {
  const viewerSvc = makeStorageService({ role: 'VIEWER' });
  await assert.rejects(
    () =>
      viewerSvc.uploadObjectStream('user-1', 'ws-1', 'bkt-1', 'a.txt', Readable.from(['hi']), {
        contentLengthHeader: '2',
      }),
    ForbiddenException,
  );
  await assert.rejects(
    () => viewerSvc.deleteObject('user-1', 'ws-1', 'bkt-1', 'a.txt'),
    ForbiddenException,
  );

  const devSvc = makeStorageService({ role: 'DEVELOPER' });
  await assert.rejects(() => devSvc.deleteBucket('user-1', 'ws-1', 'bkt-1'), ForbiddenException);
});

test('STG-03: Non-member or cross-workspace lookup returns NotFoundException', async () => {
  const nonMemberSvc = makeStorageService({ role: null });
  await assert.rejects(() => nonMemberSvc.getBucket('user-2', 'ws-1', 'bkt-1'), NotFoundException);

  const wrongWsSvc = makeStorageService({ role: 'OWNER', bucketExists: false });
  await assert.rejects(() => wrongWsSvc.getBucket('user-1', 'ws-1', 'bkt-other'), NotFoundException);
});

test('STG-04: Upload exceeding bucket quota is rejected', async () => {
  const svc = makeStorageService({
    role: 'OWNER',
    allocatedBytes: 100n,
    usedBytes: 80n,
    reservedBytes: 10n,
  });

  await assert.rejects(
    () =>
      svc.uploadObjectStream('user-1', 'ws-1', 'bkt-1', 'big.bin', Readable.from(['0123456789abcdef']), {
        contentLengthHeader: '16',
      }),
    ConflictException,
  );
});

test('STG-05: Streamed byte limit rejects spoofed Content-Length', async () => {
  const svc = makeStorageService({
    role: 'OWNER',
    allocatedBytes: 1024n,
    s3Send: async (cmd: unknown) => {
      const c = cmd as { input?: { Body?: Readable } };
      if (c.input?.Body) {
        for await (const _chunk of c.input.Body) {
          // consume stream to trigger Transform check
        }
      }
      return { ETag: '"etag"' };
    },
  });

  await assert.rejects(
    () =>
      svc.uploadObjectStream(
        'user-1',
        'ws-1',
        'bkt-1',
        'spoof.bin',
        Readable.from([Buffer.alloc(20)]),
        { contentLengthHeader: '5' },
      ),
    PayloadTooLargeException,
  );
});

test('STG-06: Non-empty bucket deletion is rejected', async () => {
  const svc = makeStorageService({ role: 'OWNER', objectCount: 2 });
  await assert.rejects(() => svc.deleteBucket('user-1', 'ws-1', 'bkt-1'), ConflictException);
});
