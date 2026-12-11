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
  resolveApprovedContainerImage,
  validateContainerEnvKey,
  validateContainerEnvValue,
} from '@cloud/provisioning';
import { ContainerHostingService } from '../container-hosting/container-hosting.service';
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

function makeContainerService(opts: {
  role: 'OWNER' | 'ADMIN' | 'DEVELOPER' | 'VIEWER' | null;
  exists?: boolean;
}) {
  const appRecord = {
    id: 'app-1',
    resourceId: 'res-app-1',
    workspaceId: 'ws-1',
    projectId: 'proj-1',
    environmentId: 'env-1',
    subdomainLabel: 'student-api',
    defaultHostname: 'student-api.apps.devcloud.test',
    approvedImageKey: 'whoami-http',
    imageReference:
      'traefik/whoami:v1.10.3@sha256:43a68d10b9dfcfc3ffbfe4dd42100dc9aeaf29b3a5636c856337a5940f1b4f1c',
    imageDigest: 'sha256:43a68d10b9dfcfc3ffbfe4dd42100dc9aeaf29b3a5636c856337a5940f1b4f1c',
    containerPort: 8080,
    healthCheckPath: '/health',
    runtimeState: 'STOPPED',
    healthStatus: 'UNKNOWN',
    activeDeploymentId: null,
    activeContainerId: null,
    activeContainerName: null,
    cpuMillicoresLimit: 250,
    memoryMbLimit: 256,
    pidsLimit: 64,
    tmpfsMbLimit: 32,
    maxRetainedDeployments: 3,
    domains: [],
    deployments: [],
    envVars: [
      {
        id: 'ev-1',
        key: 'API_SECRET',
        isSecret: true,
        valuePlaintext: null,
        updatedAt: new Date(),
      },
    ],
    observations: [],
    resource: {
      id: 'res-app-1',
      workspaceId: 'ws-1',
      projectId: 'proj-1',
      environmentId: 'env-1',
      name: 'Student API',
      slug: 'student-api',
      provider: 'CONTAINER_HOSTING',
      isSimulation: false,
      status: 'READY',
      errorCode: null,
      errorMessage: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      environment: {
        id: 'env-1',
        name: 'Development',
        slug: 'development',
        project: { id: 'proj-1', name: 'Core Platform', slug: 'core-platform' },
      },
      operations: [],
    },
  };

  const exists = opts.exists ?? true;
  const prismaStub = {
    containerApplication: {
      findFirst: async () => (exists ? appRecord : null),
      findUnique: async () => null,
      update: async () => appRecord,
    },
    containerDomain: {
      findUnique: async () => null,
    },
    containerEnvironmentVariable: {
      findMany: async () => appRecord.envVars,
      upsert: async () => ({}),
    },
    resource: {
      findFirst: async () => (exists ? appRecord.resource : null),
      findMany: async () => (exists ? [{ ...appRecord.resource, containerApplication: appRecord }] : []),
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prismaStub),
  };

  const requireMembership = async (_userId: string, _wsId: string, allowed?: string[]) => {
    if (!opts.role) {
      throw new NotFoundException('Workspace not found');
    }
    if (allowed && !allowed.includes(opts.role)) {
      throw new ForbiddenException(`Role ${opts.role} lacks permission`);
    }
    return { role: opts.role };
  };

  const authz = {
    requireMembership,
    requireRole: requireMembership,
  } as unknown as WorkspaceAuthzService;

  const audit = {
    record: async () => {},
  } as unknown as AuditService;

  const resourcesService = {
    createResource: async (userId: string, wsId: string) => {
      await requireMembership(userId, wsId, ['OWNER', 'ADMIN', 'DEVELOPER']);
      return { resource: { id: 'res-new', status: 'PROVISIONING' }, operation: { id: 'op-1' } };
    },
    deleteResource: async (userId: string, wsId: string) => {
      await requireMembership(userId, wsId, ['OWNER', 'ADMIN']);
      return { status: 'DELETING', operationId: 'op-del-1' };
    },
  } as unknown as ResourcesService;

  return new ContainerHostingService(makeDbSvc(prismaStub), authz, audit, resourcesService);
}

test('CNT-01: Approved image allowlist rejects :latest and arbitrary images', () => {
  assert.throws(() => resolveApprovedContainerImage('nginx:latest'), ProvisioningError);
  assert.throws(() => resolveApprovedContainerImage('ubuntu:24.04'), ProvisioningError);
  assert.throws(() => resolveApprovedContainerImage('evil.io/miner:v1'), ProvisioningError);

  const img = resolveApprovedContainerImage('whoami-http');
  assert.equal(img.license, 'Apache-2.0');
  assert.match(img.digest, /^sha256:[a-f0-9]{64}$/);
});

test('CNT-02: Env var validation blocks reserved security overrides and invalid keys/values', () => {
  assert.equal(validateContainerEnvKey('APP_MODE'), 'APP_MODE');
  assert.throws(() => validateContainerEnvKey('LD_PRELOAD'), ProvisioningError);
  assert.throws(() => validateContainerEnvKey('DOCKER_HOST'), ProvisioningError);
  assert.throws(() => validateContainerEnvKey('WHOAMI_PORT_NUMBER'), ProvisioningError);
  assert.throws(() => validateContainerEnvKey('bad-key'), ProvisioningError);
  assert.throws(() => validateContainerEnvValue('bad\nvalue'), ProvisioningError);
});

test('CNT-03: VIEWER cannot mutate, view logs, or delete; secrets remain masked', async () => {
  const viewerSvc = makeContainerService({ role: 'VIEWER' });
  const app = await viewerSvc.getApplication('u1', 'ws-1', 'app-1');
  assert.equal(app.envVars[0]?.value, '••••••••');

  await assert.rejects(
    () =>
      viewerSvc.createApplication('u1', 'ws-1', {
        projectId: 'proj-1',
        environmentId: 'env-1',
        name: 'Viewer App',
      }),
    ForbiddenException,
  );
  await assert.rejects(
    () => viewerSvc.getLogs('u1', 'ws-1', 'app-1', 50),
    ForbiddenException,
  );
  await assert.rejects(
    () => viewerSvc.setEnvironmentVariables('u1', 'ws-1', 'app-1', { variables: [] }),
    ForbiddenException,
  );
  await assert.rejects(
    () => viewerSvc.deleteApplication('u1', 'ws-1', 'app-1', 'Student API'),
    ForbiddenException,
  );
});

test('CNT-04: DEVELOPER cannot write secrets or delete app; OWNER requires confirmName', async () => {
  const devSvc = makeContainerService({ role: 'DEVELOPER' });
  await assert.rejects(
    () =>
      devSvc.setEnvironmentVariables('u1', 'ws-1', 'app-1', {
        variables: [{ key: 'DB_PASS', value: 'secret', isSecret: true }],
      }),
    ForbiddenException,
  );
  await assert.rejects(
    () => devSvc.deleteApplication('u1', 'ws-1', 'app-1', 'Student API'),
    ForbiddenException,
  );

  const ownerSvc = makeContainerService({ role: 'OWNER' });
  await assert.rejects(
    () => ownerSvc.deleteApplication('u1', 'ws-1', 'app-1', 'Wrong Name'),
    BadRequestException,
  );
  const del = await ownerSvc.deleteApplication('u1', 'ws-1', 'app-1', 'Student API');
  assert.ok(del);
});

test('CNT-05: Non-member cross-workspace lookup returns NotFoundException', async () => {
  const outsiderSvc = makeContainerService({ role: null });
  await assert.rejects(
    () => outsiderSvc.getApplication('u-other', 'ws-1', 'app-1'),
    NotFoundException,
  );
});
