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
  decryptScopedSecret,
  deriveKeycloakRealmName,
  encryptScopedSecret,
  validateRedirectUris,
  validateWebOrigins,
} from '@cloud/provisioning';
import { AppAuthService } from '../app-auth/app-auth.service';
import { DatabaseService } from '../database/database.service';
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

function makeAppAuthService(opts: {
  role?: 'OWNER' | 'ADMIN' | 'DEVELOPER' | 'VIEWER' | null;
  exists?: boolean;
}) {
  const instanceRow = {
    id: 'auth-1',
    resourceId: 'res-1',
    workspaceId: 'ws-1',
    realmName: 'dc-realm-res1',
    displayName: 'Storefront Auth',
    issuerUrl: 'http://127.0.0.1:8080/realms/dc-realm-res1',
    discoveryUrl: 'http://127.0.0.1:8080/realms/dc-realm-res1/.well-known/openid-configuration',
    jwksUrl: 'http://127.0.0.1:8080/realms/dc-realm-res1/protocol/openid-connect/certs',
    registrationAllowed: false,
    passwordMinLength: 12,
    accessTokenLifespanSec: 300,
    ssoSessionIdleSec: 1800,
    ssoSessionMaxSec: 36000,
    maxUsers: 100,
    maxClients: 3,
    observedUserCount: 0,
    observedEnabledUsers: 0,
    observedDisabledUsers: 0,
    lastObservedAt: null,
    clients: [],
    resource: {
      id: 'res-1',
      workspaceId: 'ws-1',
      projectId: 'proj-1',
      environmentId: 'env-1',
      name: 'Storefront Auth',
      slug: 'storefront-auth',
      provider: 'KEYCLOAK',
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
    authInstance: {
      findFirst: async () => (opts.exists === false ? null : instanceRow),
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

  return new AppAuthService(dbSvc, authz, audit, resourcesStub);
}

test('AUTH-01: VIEWER cannot list/mutate users, retrieve secrets, or mutate settings/clients', async () => {
  const svc = makeAppAuthService({ role: 'VIEWER' });
  await assert.rejects(() => svc.listUsers('user-1', 'ws-1', 'auth-1'), ForbiddenException);
  await assert.rejects(
    () => svc.retrieveClientSecret('user-1', 'ws-1', 'auth-1', 'backend-api'),
    ForbiddenException,
  );
  await assert.rejects(
    () => svc.updateInstanceSettings('user-1', 'ws-1', 'auth-1', { registrationAllowed: true }),
    ForbiddenException,
  );
  await assert.rejects(
    () => svc.deleteInstance('user-1', 'ws-1', 'auth-1', 'Storefront Auth'),
    ForbiddenException,
  );
});

test('AUTH-02: DEVELOPER cannot delete instances or retrieve/rotate confidential client secrets', async () => {
  const svc = makeAppAuthService({ role: 'DEVELOPER' });
  await assert.rejects(
    () => svc.retrieveClientSecret('user-1', 'ws-1', 'auth-1', 'backend-api'),
    ForbiddenException,
  );
  await assert.rejects(
    () => svc.rotateClientSecret('user-1', 'ws-1', 'auth-1', 'backend-api'),
    ForbiddenException,
  );
  await assert.rejects(
    () => svc.deleteInstance('user-1', 'ws-1', 'auth-1', 'Storefront Auth'),
    ForbiddenException,
  );
});

test('AUTH-03: Non-member or cross-workspace lookup returns NotFoundException', async () => {
  const nonMember = makeAppAuthService({ role: null });
  await assert.rejects(() => nonMember.getInstance('user-2', 'ws-1', 'auth-1'), NotFoundException);

  const wrongWs = makeAppAuthService({ role: 'OWNER', exists: false });
  await assert.rejects(() => wrongWs.getInstance('user-1', 'ws-1', 'auth-other'), NotFoundException);
});

test('AUTH-04: Redirect URI & Web Origin validation blocks wildcards and enforces scheme', () => {
  assert.throws(() => validateRedirectUris(['http://localhost:3000/*']), ProvisioningError);
  assert.throws(() => validateRedirectUris(['http://localhost:3000/cb#frag']), ProvisioningError);
  assert.throws(() => validateWebOrigins(['*']), ProvisioningError);
  assert.deepEqual(validateRedirectUris(['http://127.0.0.1:3000/oidc-demo/callback']), [
    'http://127.0.0.1:3000/oidc-demo/callback',
  ]);
  assert.equal(deriveKeycloakRealmName('Res123'), 'dc-realm-res123');
});

test('AUTH-05: Scoped client secret encryption binds AAD context', () => {
  const prev = process.env.AUTH_CLIENT_SECRET_ENCRYPTION_KEY;
  process.env.AUTH_CLIENT_SECRET_ENCRYPTION_KEY = 'fedcba9876543210'.repeat(4);
  try {
    const cipher = encryptScopedSecret(
      'client-secret-xyz',
      'AUTH_CLIENT_SECRET_ENCRYPTION_KEY',
      'ws-1:backend-api:1',
    );
    assert.ok(!cipher.includes('client-secret-xyz'));
    assert.equal(
      decryptScopedSecret(cipher, 'AUTH_CLIENT_SECRET_ENCRYPTION_KEY', 'ws-1:backend-api:1'),
      'client-secret-xyz',
    );
    assert.throws(() =>
      decryptScopedSecret(cipher, 'AUTH_CLIENT_SECRET_ENCRYPTION_KEY', 'ws-2:backend-api:1'),
    );
  } finally {
    if (prev === undefined) delete process.env.AUTH_CLIENT_SECRET_ENCRYPTION_KEY;
    else process.env.AUTH_CLIENT_SECRET_ENCRYPTION_KEY = prev;
  }
});

test('AUTH-06: Delete instance requires matching confirmName', async () => {
  const svc = makeAppAuthService({ role: 'OWNER' });
  await assert.rejects(
    () => svc.deleteInstance('user-1', 'ws-1', 'auth-1', 'wrong-name'),
    BadRequestException,
  );
});
