import test from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { DatabaseClient, VerifiedPrismaClient } from '@cloud/database';
import { ApiKeysService } from '../api-keys/api-keys.service';
import { resolveApiKeyRoutePolicy } from '../api-keys/api-key-scopes';
import { AuthGuard, hashApiKeySecret } from '../auth/auth.guard';
import { AuthService } from '../auth/auth.service';
import { DatabaseService } from '../database/database.service';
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

test('KEY-01: resolveApiKeyRoutePolicy enforces session-only endpoints and scopes', () => {
  assert.equal(resolveApiKeyRoutePolicy('GET', '/api/v1/admin/overview').sessionOnly, true);
  assert.equal(
    resolveApiKeyRoutePolicy('POST', '/api/v1/workspaces/ws1/api-keys').sessionOnly,
    true,
  );
  assert.equal(
    resolveApiKeyRoutePolicy('GET', '/api/v1/workspaces/ws1/databases/db1/credentials').sessionOnly,
    true,
  );
  assert.equal(
    resolveApiKeyRoutePolicy('DELETE', '/api/v1/workspaces/ws1/container-apps/app1').sessionOnly,
    true,
  );
  assert.equal(
    resolveApiKeyRoutePolicy('GET', '/api/v1/workspaces/ws1/storage/buckets').requiredScope,
    'storage:read',
  );
  assert.equal(
    resolveApiKeyRoutePolicy('POST', '/api/v1/workspaces/ws1/static-sites/s1/deployments/upload')
      .requiredScope,
    'static-hosting:deploy',
  );
  assert.equal(
    resolveApiKeyRoutePolicy('GET', '/api/v1/workspaces/ws1/container-apps/a1/logs').requiredScope,
    'containers:logs',
  );
});

test('KEY-02: createKey generates 256-bit secret, stores only hash, and masks list output', async () => {
  let storedRecord: Record<string, unknown> | null = null;
  const prismaStub = {
    developerApiKey: {
      count: async () => 0,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        storedRecord = { id: 'key-db-1', ...data, createdAt: new Date() };
        return storedRecord;
      },
      findMany: async () => [
        {
          id: 'key-db-1',
          workspaceId: 'ws-1',
          creatorUserId: 'u-1',
          projectId: null,
          environmentId: null,
          name: 'CI Key',
          description: null,
          keyPrefix: storedRecord!.keyPrefix,
          keyId: storedRecord!.keyId,
          scopes: storedRecord!.scopes,
          expiresAt: storedRecord!.expiresAt,
          lastUsedAt: null,
          revokedAt: null,
          createdAt: new Date(),
          creator: { id: 'u-1', name: 'Dev', email: 'dev@example.com' },
          project: null,
          environment: null,
        },
      ],
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prismaStub),
  };

  const svc = new ApiKeysService(
    makeDbSvc(prismaStub),
    { requireMembership: async () => ({ role: 'OWNER' }) } as unknown as WorkspaceAuthzService,
    { record: async () => {} } as unknown as AuditService,
  );

  const res = await svc.createKey('u-1', 'ws-1', {
    name: 'CI Key',
    scopes: ['storage:read', 'containers:read'],
    expiresInDays: 30,
  });

  assert.match(res.rawKey, /^dcloud_live_[a-f0-9]{12}_[A-Za-z0-9_-]{32,}$/);
  assert.ok(storedRecord);
  const rawSecret = res.rawKey.split('_').slice(3).join('_');
  assert.notEqual((storedRecord as Record<string, unknown>).secretHash, rawSecret);
  assert.equal(
    (storedRecord as Record<string, unknown>).secretHash,
    hashApiKeySecret(rawSecret),
  );

  const list = await svc.listKeys('u-1', 'ws-1');
  assert.equal(list.length, 1);
  assert.equal((list[0] as Record<string, unknown>).secretHash, undefined);
  assert.ok(list[0]!.maskedKey.includes('••••••••'));
});

test('KEY-03: AuthGuard validates Bearer key, scopes, workspace, project, revocation, and suspension', async () => {
  const validSecret = 'A'.repeat(43);
  const keyId = 'abcdef123456';
  const rawKey = `dcloud_live_${keyId}_${validSecret}`;

  let keyRecord = {
    id: 'k1',
    keyId,
    name: 'Deploy Key',
    workspaceId: 'ws-1',
    projectId: 'proj-1',
    environmentId: null as string | null,
    creatorUserId: 'u-1',
    secretHash: hashApiKeySecret(validSecret),
    scopes: ['storage:read'],
    expiresAt: new Date(Date.now() + 60_000),
    revokedAt: null as Date | null,
    lastUsedAt: new Date(),
    creator: {
      id: 'u-1',
      name: 'Dev',
      email: 'dev@example.com',
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  };
  let suspended = false;

  const prismaStub = {
    developerApiKey: {
      findUnique: async ({ where }: { where: { keyId: string } }) =>
        where.keyId === keyId ? keyRecord : null,
      update: async () => ({}),
    },
    userAccountControl: {
      findUnique: async () => (suspended ? { status: 'SUSPENDED', suspensionReason: 'Test' } : null),
    },
  };

  const guard = new AuthGuard(
    {} as AuthService,
    makeDbSvc(prismaStub),
  );

  const callGuard = (method: string, url: string, token = rawKey) => {
    const req = {
      method,
      url,
      headers: { authorization: `Bearer ${token}` },
    };
    return guard.canActivate({
      switchToHttp: () => ({ getRequest: () => req }),
    } as never);
  };

  // A scoped key is limited to routes that enforce its project.
  assert.equal(await callGuard('GET', '/api/v1/workspaces/ws-1/projects/proj-1/environments/env-1/storage'), true);
  await assert.rejects(() => callGuard('GET', '/api/v1/workspaces/ws-1/storage/buckets'), ForbiddenException);

  // Insufficient scope
  await assert.rejects(
    () => callGuard('POST', '/api/v1/workspaces/ws-1/storage/buckets'),
    ForbiddenException,
  );

  // Cross-workspace rejected
  await assert.rejects(
    () => callGuard('GET', '/api/v1/workspaces/ws-other/storage/buckets'),
    ForbiddenException,
  );

  // Project restriction enforced
  await assert.rejects(
    () => callGuard('GET', '/api/v1/workspaces/ws-1/projects/proj-other/environments'),
    ForbiddenException,
  );

  // Admin endpoint rejected
  await assert.rejects(() => callGuard('GET', '/api/v1/admin/overview'), ForbiddenException);

  // Suspended user rejected
  suspended = true;
  await assert.rejects(
    () => callGuard('GET', '/api/v1/workspaces/ws-1/projects/proj-1/environments/env-1/storage'),
    ForbiddenException,
  );
  suspended = false;

  // Revoked key rejected
  keyRecord = { ...keyRecord, revokedAt: new Date() };
  await assert.rejects(
    () => callGuard('GET', '/api/v1/workspaces/ws-1/storage/buckets'),
    UnauthorizedException,
  );
});
