import test from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  BUILT_IN_APP_TEMPLATES,
  buildSafeZipArchive,
  generateTemplateStarterFiles,
  validateZipEntryPath,
} from '@cloud/provisioning';
import { ApplicationsService } from '../applications/applications.service';

test('TPL-17-01: Built-in template catalog exposes 6 versioned templates with pinned dependencies', () => {
  assert.equal(BUILT_IN_APP_TEMPLATES.length, 6);
  const slugs = BUILT_IN_APP_TEMPLATES.map((t) => t.slug);
  assert.deepEqual(slugs, [
    'portfolio-website',
    'react-application',
    'student-project',
    'full-stack-application',
    'rest-api',
    'ecommerce-starter',
  ]);
  for (const tpl of BUILT_IN_APP_TEMPLATES) {
    assert.ok(tpl.version);
    assert.ok(tpl.resourceSlots.length >= 1);
    assert.ok(Object.keys(tpl.pinnedDependencies).length >= 1);
  }
});

test('TPL-17-02: Safe ZIP builder blocks path traversal and starter files embed no secrets', () => {
  assert.throws(() => validateZipEntryPath('../etc/passwd'), /traversal/i);
  assert.throws(() => validateZipEntryPath('/abs/path.txt'), /Forbidden characters|relative/i);
  assert.throws(() => validateZipEntryPath('bad\\path.txt'), /Forbidden characters/i);

  const files = generateTemplateStarterFiles('full-stack-application', {
    appName: 'Demo App',
    appSlug: 'demo-app',
    workspaceId: 'ws_1',
    apiBaseUrl: 'http://127.0.0.1:4000',
    database: { host: '127.0.0.1', port: 5432, physicalDatabase: 'app_db', username: 'app_user' },
    storage: { bucketId: 'bkt_1', bucketName: 'assets' },
    auth: { issuerUrl: 'http://127.0.0.1:8080/realms/demo', clientId: 'demo-web' },
    staticSite: { url: 'http://demo-app.localhost:8088', subdomain: 'demo-app.localhost' },
  });

  const envFile = files.find((f) => f.path === '.env.example');
  assert.ok(envFile);
  const envText = String(envFile.content);
  assert.match(envText, /<YOUR_DB_PASSWORD>/);
  assert.doesNotMatch(envText, /StudentHubDevPass|POSTGRES_PASSWORD=/i);

  const zip = buildSafeZipArchive(files);
  // PK\x03\x04 local file header signature
  assert.equal(zip.subarray(0, 4).toString('binary'), 'PK\x03\x04');
  // Duplicate entry path rejected
  assert.throws(
    () =>
      buildSafeZipArchive([
        { path: 'index.html', content: 'a' },
        { path: 'index.html', content: 'b' },
      ]),
    /Duplicate/i,
  );
});

test('TPL-17-03: Preflight flags over-capacity Postgres CREATE_NEW while allowing ATTACH_EXISTING', async () => {
  const fakePrisma = {
    workspaceEntitlement: { findUnique: async () => null },
    workspaceQuota: { findMany: async () => [] },
    resourceAllocation: { findMany: async () => [{ resourceType: 'POSTGRESQL', memoryMb: 256 }] },
    resource: {
      count: async () => 2,
      findMany: async () => [
        {
          id: 'res_pg_1',
          name: 'existing-pg',
          slug: 'existing-pg',
          type: 'POSTGRESQL',
          provider: 'POSTGRESQL',
          status: 'READY',
          spec: { ramMb: 256, cpuMillicores: 250, storageGb: 1 },
        },
      ],
    },
  };

  const svc = new ApplicationsService(
    { getVerifiedClient: async () => fakePrisma } as never,
    {
      requireMembership: async () => ({ role: 'OWNER' }),
      requireProject: async () => ({ id: 'proj_1', status: 'ACTIVE' }),
      requireEnvironment: async () => ({ id: 'env_1', status: 'ACTIVE' }),
    } as never,
    { record: async () => {} } as never,
    {} as never,
    {} as never,
  );

  // Local cap in DefaultCapacityAdmissionEvaluator is 256MB postgres by default unless overridden,
  // and workspace already uses 256MB -> new CREATE_NEW POSTGRESQL should fail preflight.
  const denied = await svc.preflight('user_1', 'ws_1', {
    templateSlug: 'rest-api',
    projectId: 'proj_1',
    environmentId: 'env_1',
    slots: [{ slotKey: 'database', bindingMode: 'CREATE_NEW' }],
  });
  const dbSlot = denied.slotChecks.find((s) => s.resourceType === 'POSTGRESQL');
  assert.ok(dbSlot);
  assert.equal(dbSlot.eligible, false);
  assert.equal(denied.canProceed, false);

  const attached = await svc.preflight('user_1', 'ws_1', {
    templateSlug: 'rest-api',
    projectId: 'proj_1',
    environmentId: 'env_1',
    slots: [
      { slotKey: 'database', bindingMode: 'ATTACH_EXISTING', existingResourceId: 'res_pg_1' },
    ],
  });
  const attachedDbSlot = attached.slotChecks.find((s) => s.resourceType === 'POSTGRESQL');
  assert.ok(attachedDbSlot);
  assert.equal(attachedDbSlot.eligible, true);
});

test('TPL-17-04: Cross-workspace application access returns 404 NotFound', async () => {
  const fakePrisma = {
    application: {
      findFirst: async () => null,
    },
  };
  const svc = new ApplicationsService(
    { getVerifiedClient: async () => fakePrisma } as never,
    {
      requireMembership: async () => ({ role: 'OWNER' }),
      requireProject: async () => ({ id: 'proj_1', status: 'ACTIVE' }),
      requireEnvironment: async () => ({ id: 'env_1', status: 'ACTIVE' }),
    } as never,
    { record: async () => {} } as never,
    {} as never,
    {} as never,
  );

  await assert.rejects(
    () => svc.getApplicationDetail('user_1', 'ws_other', 'app_from_ws_1'),
    NotFoundException,
  );
});

test('TPL-17-05: Cleanup deletes only createdByApp resources and preserves ATTACH_EXISTING resources', async () => {
  const deletedIds: string[] = [];
  let appArchived = false;

  const fakePrisma = {
    application: {
      findFirst: async () => ({
        id: 'app_1',
        workspaceId: 'ws_1',
        name: 'My App',
        slug: 'my-app',
        bindings: [
          { id: 'b_1', resourceId: 'res_created', createdByApp: true, bindingMode: 'CREATE_NEW' },
          { id: 'b_2', resourceId: 'res_existing', createdByApp: false, bindingMode: 'ATTACH_EXISTING' },
        ],
      }),
      update: async () => {
        appArchived = true;
      },
    },
  };

  const svc = new ApplicationsService(
    { getVerifiedClient: async () => fakePrisma } as never,
    { requireMembership: async () => ({ role: 'OWNER' }) } as never,
    { record: async () => {} } as never,
    {
      deleteResource: async (_userId: string, _wsId: string, resourceId: string) => {
        deletedIds.push(resourceId);
      },
    } as never,
    {} as never,
  );

  await assert.rejects(
    () =>
      svc.cleanupCreatedResources('user_1', 'ws_1', 'app_1', {
        confirmCleanup: true,
        confirmName: 'Wrong Name',
      }),
    BadRequestException,
  );

  const result = await svc.cleanupCreatedResources('user_1', 'ws_1', 'app_1', {
    confirmCleanup: true,
    confirmName: 'My App',
  });
  assert.deepEqual(result.deletedResourceIds, ['res_created']);
  assert.deepEqual(result.preservedExistingIds, ['res_existing']);
  assert.deepEqual(deletedIds, ['res_created']);
  assert.equal(appArchived, true);
});
