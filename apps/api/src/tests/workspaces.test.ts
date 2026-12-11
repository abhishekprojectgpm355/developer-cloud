import test from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException, GoneException, NotFoundException } from '@nestjs/common';
import type { DatabaseClient, VerifiedPrismaClient } from '@cloud/database';
import { DatabaseService } from '../database/database.service';
import { AuditService } from '../workspaces/audit.service';
import { TeamService } from '../workspaces/team.service';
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

test('AUTHZ-01: Non-member gets NotFoundException (no cross-tenant leakage)', async () => {
  const dbSvc = makeDbSvc({
    workspaceMember: { findUnique: async () => null },
  });
  const authz = new WorkspaceAuthzService(dbSvc);
  await assert.rejects(() => authz.requireMembership('user-2', 'ws-1'), NotFoundException);
});

test('AUTHZ-02: VIEWER is rejected with ForbiddenException on write operations', async () => {
  const dbSvc = makeDbSvc({
    workspaceMember: {
      findUnique: async () => ({
        id: 'mem-1',
        workspaceId: 'ws-1',
        userId: 'user-viewer',
        role: 'VIEWER',
        workspace: { id: 'ws-1', status: 'ACTIVE' },
      }),
    },
  });
  const authz = new WorkspaceAuthzService(dbSvc);
  const audit = new AuditService(dbSvc, authz);
  const svc = new WorkspacesService(dbSvc, authz, audit);

  await assert.rejects(() => svc.createProject('user-viewer', 'ws-1', { name: 'App' }), ForbiddenException);
  await assert.rejects(() => svc.createEnvironment('user-viewer', 'ws-1', 'proj-1', { name: 'Staging' }), ForbiddenException);
  await assert.rejects(() => svc.updateWorkspace('user-viewer', 'ws-1', { name: 'Renamed' }), ForbiddenException);
});

test('AUTHZ-03: DEVELOPER cannot create/archive projects, but can create environments with audit event', async () => {
  const auditRecords: unknown[] = [];
  const txStub = {
    environment: {
      create: async (args: { data: Record<string, unknown> }) => ({ id: 'env-2', ...args.data }),
    },
    auditEvent: {
      create: async (args: { data: unknown }) => {
        auditRecords.push(args.data);
        return args.data;
      },
    },
  };
  const dbSvc = makeDbSvc({
    workspaceMember: {
      findUnique: async () => ({
        id: 'mem-dev',
        workspaceId: 'ws-1',
        userId: 'user-dev',
        role: 'DEVELOPER',
        workspace: { id: 'ws-1', status: 'ACTIVE' },
      }),
    },
    project: {
      findFirst: async () => ({ id: 'proj-1', workspaceId: 'ws-1', status: 'ACTIVE' }),
    },
    $transaction: async (fn: (tx: typeof txStub) => Promise<unknown>) => fn(txStub),
  });
  const authz = new WorkspaceAuthzService(dbSvc);
  const audit = new AuditService(dbSvc, authz);
  const svc = new WorkspacesService(dbSvc, authz, audit);

  await assert.rejects(() => svc.createProject('user-dev', 'ws-1', { name: 'NewProj' }), ForbiddenException);
  await assert.rejects(() => svc.archiveProject('user-dev', 'ws-1', 'proj-1'), ForbiddenException);
  const env = await svc.createEnvironment('user-dev', 'ws-1', 'proj-1', { name: 'Staging' });
  assert.equal(env.slug, 'staging');
  assert.equal(auditRecords.length, 1);
});

test('AUTHZ-04: Cross-workspace project lookup returns NotFoundException', async () => {
  const dbSvc = makeDbSvc({
    project: {
      findFirst: async (args: { where: { id: string; workspaceId: string } }) => {
        assert.equal(args.where.workspaceId, 'ws-1');
        return null;
      },
    },
  });
  const authz = new WorkspaceAuthzService(dbSvc);
  await assert.rejects(() => authz.requireProject('ws-1', 'proj-in-ws-2'), NotFoundException);
});

test('TEAM-01: ADMIN cannot promote to ADMIN/OWNER or remove OWNER', async () => {
  const txStub = {
    workspaceMember: {
      findFirst: async () => ({ id: 'mem-owner', workspaceId: 'ws-1', userId: 'u-owner', role: 'OWNER' }),
    },
  };
  const dbSvc = makeDbSvc({
    workspaceMember: {
      findUnique: async () => ({
        id: 'mem-admin',
        workspaceId: 'ws-1',
        userId: 'u-admin',
        role: 'ADMIN',
        workspace: { id: 'ws-1', status: 'ACTIVE' },
      }),
    },
    $transaction: async (fn: (tx: typeof txStub) => Promise<unknown>) => fn(txStub),
  });
  const authz = new WorkspaceAuthzService(dbSvc);
  const audit = new AuditService(dbSvc, authz);
  const team = new TeamService(dbSvc, authz, audit);

  await assert.rejects(() => team.updateMemberRole('u-admin', 'ws-1', 'mem-dev', 'ADMIN'), ForbiddenException);
  await assert.rejects(() => team.removeMember('u-admin', 'ws-1', 'mem-owner'), ForbiddenException);
});

test('TEAM-02: Unverified user, wrong recipient, and revoked/expired invitations are rejected', async () => {
  const dbSvc = makeDbSvc({
    $transaction: async (fn: (tx: Record<string, unknown>) => Promise<unknown>) =>
      fn({
        workspaceInvitation: {
          findUnique: async () => ({
            id: 'inv-1',
            workspaceId: 'ws-1',
            recipientEmail: 'bob@example.com',
            role: 'DEVELOPER',
            inviterUserId: 'u-owner',
            status: 'REVOKED',
            expiresAt: new Date(Date.now() + 60000),
            workspace: { id: 'ws-1', status: 'ACTIVE' },
          }),
        },
      }),
  });
  const authz = new WorkspaceAuthzService(dbSvc);
  const audit = new AuditService(dbSvc, authz);
  const team = new TeamService(dbSvc, authz, audit);

  await assert.rejects(
    () => team.acceptInvitation({ id: 'u2', email: 'bob@example.com', emailVerified: false }, 'a'.repeat(32)),
    ForbiddenException,
  );
  await assert.rejects(
    () => team.acceptInvitation({ id: 'u3', email: 'mallory@example.com', emailVerified: true }, 'a'.repeat(32)),
    ForbiddenException,
  );
  await assert.rejects(
    () => team.acceptInvitation({ id: 'u2', email: 'bob@example.com', emailVerified: true }, 'a'.repeat(32)),
    GoneException,
  );
});
