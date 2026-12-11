import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { DatabaseClient, VerifiedPrismaClient } from '@cloud/database';
import {
  ProvisioningError,
  decryptCustomerPassword,
  derivePostgresIdentifiers,
  encryptCustomerPassword,
  quoteIdent,
} from '@cloud/provisioning';
import { DatabaseService } from '../database/database.service';
import { DatabasesService } from '../databases/databases.service';
import { ResourcesService } from '../resources/resources.service';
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

function makeDatabasesService(opts: {
  role?: 'OWNER' | 'ADMIN' | 'DEVELOPER' | 'VIEWER' | null;
  exists?: boolean;
}) {
  const dbRow = {
    id: 'db-1',
    resourceId: 'res-1',
    workspaceId: 'ws-1',
    physicalDatabase: 'dc_db_res1',
    ownerRole: 'dc_own_res1',
    loginRole: 'dc_usr_res1',
    host: '127.0.0.1',
    port: 5433,
    allocatedBytes: 268435456n,
    observedSizeBytes: 8388608n,
    lastMeasuredAt: null,
    connectionLimit: 5,
    activeConnections: 0,
    sslMode: 'disable',
    credentialVersion: 1,
    lastRotatedAt: null,
    resource: {
      id: 'res-1',
      workspaceId: 'ws-1',
      projectId: 'proj-1',
      environmentId: 'env-1',
      name: 'Orders DB',
      slug: 'orders-db',
      provider: 'POSTGRESQL',
      isSimulation: false,
      status: 'READY',
      errorCode: null,
      errorMessage: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      operations: [],
    },
  };

  const prisma: Record<string, unknown> = {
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
    databaseInstance: {
      findFirst: async () => (opts.exists === false ? null : dbRow),
    },
    resource: {
      findFirst: async () => null,
    },
  };

  const dbSvc = makeDbSvc(prisma);
  const authz = new WorkspaceAuthzService(dbSvc);
  const audit = new AuditService(dbSvc, authz);
  const resourcesStub = {
    deleteResource: async () => ({ resource: { id: 'res-1', status: 'DELETING' } }),
  } as unknown as ResourcesService;

  return new DatabasesService(dbSvc, authz, audit, resourcesStub);
}

test('DB-01: VIEWER cannot retrieve credentials or perform mutations', async () => {
  const svc = makeDatabasesService({ role: 'VIEWER' });
  await assert.rejects(() => svc.retrieveCredentials('user-1', 'ws-1', 'db-1'), ForbiddenException);
  await assert.rejects(() => svc.rotatePassword('user-1', 'ws-1', 'db-1'), ForbiddenException);
  await assert.rejects(() => svc.createBackup('user-1', 'ws-1', 'db-1'), ForbiddenException);
  await assert.rejects(
    () => svc.restoreBackup('user-1', 'ws-1', 'bkp-1', { name: 'Restored' }),
    ForbiddenException,
  );
  await assert.rejects(
    () => svc.deleteDatabase('user-1', 'ws-1', 'db-1', 'Orders DB'),
    ForbiddenException,
  );
});

test('DB-02: DEVELOPER cannot rotate password, create/restore backup, or delete database', async () => {
  const svc = makeDatabasesService({ role: 'DEVELOPER' });
  await assert.rejects(() => svc.rotatePassword('user-1', 'ws-1', 'db-1'), ForbiddenException);
  await assert.rejects(() => svc.createBackup('user-1', 'ws-1', 'db-1'), ForbiddenException);
  await assert.rejects(
    () => svc.deleteDatabase('user-1', 'ws-1', 'db-1', 'Orders DB'),
    ForbiddenException,
  );
});

test('DB-03: Non-member or cross-workspace lookup returns NotFoundException', async () => {
  const nonMember = makeDatabasesService({ role: null });
  await assert.rejects(() => nonMember.getDatabase('user-2', 'ws-1', 'db-1'), NotFoundException);

  const wrongWs = makeDatabasesService({ role: 'OWNER', exists: false });
  await assert.rejects(() => wrongWs.getDatabase('user-1', 'ws-1', 'db-other'), NotFoundException);
});

test('DB-04: Credential encryption round-trip hides plaintext', () => {
  const prev = process.env.CUSTOMER_CREDENTIAL_ENCRYPTION_KEY;
  process.env.CUSTOMER_CREDENTIAL_ENCRYPTION_KEY = '0123456789abcdef'.repeat(4);
  try {
    const secret = 'SuperSecretCustomerPass!2026';
    const cipher = encryptCustomerPassword(secret);
    assert.ok(!cipher.includes(secret));
    assert.ok(cipher.startsWith('v1:'));
    assert.equal(decryptCustomerPassword(cipher), secret);
  } finally {
    if (prev === undefined) delete process.env.CUSTOMER_CREDENTIAL_ENCRYPTION_KEY;
    else process.env.CUSTOMER_CREDENTIAL_ENCRYPTION_KEY = prev;
  }
});

test('DB-05: SQL identifier derivation and quoting rejects injection', () => {
  const ids = derivePostgresIdentifiers('cmx3law1t0000dkv1vgh64z7l');
  assert.equal(ids.physicalDatabase, 'dc_db_cmx3law1t0000dkv1vgh64z7l');
  assert.equal(ids.ownerRole, 'dc_own_cmx3law1t0000dkv1vgh64z7l');
  assert.equal(ids.loginRole, 'dc_usr_cmx3law1t0000dkv1vgh64z7l');
  assert.equal(quoteIdent(ids.physicalDatabase), `"${ids.physicalDatabase}"`);
  assert.throws(() => quoteIdent('bad; DROP TABLE x;--'), ProvisioningError);
  assert.throws(() => quoteIdent('UppercaseBad'), ProvisioningError);
});

test('DB-06: Delete database requires matching confirmName', async () => {
  const svc = makeDatabasesService({ role: 'OWNER' });
  await assert.rejects(
    () => svc.deleteDatabase('user-1', 'ws-1', 'db-1', 'wrong-name'),
    BadRequestException,
  );
});
