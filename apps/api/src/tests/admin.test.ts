import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { DatabaseClient, VerifiedPrismaClient } from '@cloud/database';
import { AdminService } from '../admin/admin.service';
import {
  PlatformAdminGuard,
  PLATFORM_ROLES_KEY,
  type PlatformAdminRoleType,
} from '../admin/platform-admin.guard';
import { DatabaseService } from '../database/database.service';
import { QueueProducerService } from '../resources/queue-producer.service';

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

test('ADM-01: PlatformAdminGuard blocks ordinary users and enforces role matrix', async () => {
  let memberRow: { id: string; userId: string; role: PlatformAdminRoleType; isActive: boolean } | null = null;
  const dbSvc = makeDbSvc({
    platformAdminMember: {
      findUnique: async () => memberRow,
    },
  });

  const reflector = {
    getAllAndOverride: (key: string) =>
      key === PLATFORM_ROLES_KEY ? ['PLATFORM_OWNER'] : undefined,
  } as unknown as Reflector;

  const guard = new PlatformAdminGuard(reflector, dbSvc);
  const req = { authSession: { user: { id: 'u1' } } } as Record<string, unknown>;
  const ctx = {
    switchToHttp: () => ({ getRequest: () => req }),
    getHandler: () => () => {},
    getClass: () => class {},
  } as never;

  // Ordinary user / workspace OWNER without PlatformAdminMember row -> Forbidden
  await assert.rejects(() => guard.canActivate(ctx), ForbiddenException);

  // PLATFORM_AUDITOR cannot access PLATFORM_OWNER-only endpoint
  memberRow = { id: 'pam-1', userId: 'u1', role: 'PLATFORM_AUDITOR', isActive: true };
  await assert.rejects(() => guard.canActivate(ctx), ForbiddenException);

  // PLATFORM_OWNER passes
  memberRow = { id: 'pam-1', userId: 'u1', role: 'PLATFORM_OWNER', isActive: true };
  assert.equal(await guard.canActivate(ctx), true);
});

test('ADM-02: suspendUser requires reason, revokes sessions, and blocks self-suspension', async () => {
  let sessionsDeleted = false;
  const prismaStub = {
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => ({
        id: where.id,
        name: 'Target User',
        email: 'target@example.com',
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        accountControl: null,
        platformAdminMember: null,
        memberships: [],
        _count: { sessions: 0 },
      }),
    },
    userAccountControl: {
      upsert: async () => ({}),
    },
    session: {
      deleteMany: async () => {
        sessionsDeleted = true;
        return { count: 2 };
      },
    },
    platformAdminAuditEvent: {
      create: async () => ({}),
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prismaStub),
  };

  const svc = new AdminService(
    makeDbSvc(prismaStub),
    { enqueueOperation: async () => {} } as unknown as QueueProducerService,
  );

  await assert.rejects(
    () => svc.suspendUser('admin-1', 'PLATFORM_ADMIN', 'admin-1', 'Self suspend'),
    BadRequestException,
  );
  await assert.rejects(
    () => svc.suspendUser('admin-1', 'PLATFORM_ADMIN', 'u-2', 'no'),
    BadRequestException,
  );

  await svc.suspendUser('admin-1', 'PLATFORM_ADMIN', 'u-2', 'Policy violation test');
  assert.equal(sessionsDeleted, true);
});

test('ADM-03: revokeAdminRole protects last active PLATFORM_OWNER and requires PLATFORM_OWNER', async () => {
  const prismaStub = {
    platformAdminMember: {
      findUnique: async () => ({
        id: 'pam-1',
        userId: 'u-1',
        role: 'PLATFORM_OWNER',
        isActive: true,
      }),
      count: async () => 1,
    },
  };
  const svc = new AdminService(
    makeDbSvc(prismaStub),
    { enqueueOperation: async () => {} } as unknown as QueueProducerService,
  );

  await assert.rejects(
    () => svc.revokeAdminRole('admin-2', 'PLATFORM_ADMIN', 'pam-1', 'Attempt'),
    ForbiddenException,
  );
  await assert.rejects(
    () => svc.revokeAdminRole('u-1', 'PLATFORM_OWNER', 'pam-1', 'Remove last owner'),
    ConflictException,
  );
});

test('ADM-04: retryOperation rejects non-FAILED operations and duplicate concurrent retries', async () => {
  let opStatus = 'SUCCEEDED';
  const prismaStub = {
    resourceOperation: {
      findUnique: async () => ({
        id: 'op-1',
        workspaceId: 'ws-1',
        resourceId: 'res-1',
        type: 'PROVISION',
        status: opStatus,
        resource: { id: 'res-1', status: 'FAILED' },
      }),
      findFirst: async () => ({ id: 'op-active' }),
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prismaStub),
  };

  const svc = new AdminService(
    makeDbSvc(prismaStub),
    { enqueueOperation: async () => {} } as unknown as QueueProducerService,
  );

  await assert.rejects(
    () => svc.retryOperation('op-admin', 'PLATFORM_OPERATOR', 'op-1', 'Retry'),
    ConflictException,
  );

  opStatus = 'FAILED';
  await assert.rejects(
    () => svc.retryOperation('op-admin', 'PLATFORM_OPERATOR', 'op-1', 'Retry duplicate'),
    ConflictException,
  );
});
