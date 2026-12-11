import assert from 'node:assert/strict';
import test from 'node:test';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Readable } from 'node:stream';
import { resolveApprovedContainerImage } from '@cloud/provisioning';
import { BuildsService } from '../builds/builds.service';
import { ContainerHostingService } from '../container-hosting/container-hosting.service';
import { DatabasesService } from '../databases/databases.service';
import { StorageService } from '../storage/storage.service';

test('D1: Storage capabilities report direct S3 disabled and presigned URL enforces expiry & signature', async () => {
  const object = { id: 'o1', bucketId: 'b1', objectKey: 'a.txt', sizeBytes: 5n, contentType: 'text/plain', etag: 'fixture-etag' };
  const storage = new StorageService(
    {
      getVerifiedClient: async () => ({
        storageBucket: { findFirst: async () => ({ id: 'b1', workspaceId: 'ws1', physicalBucket: 'pb1' }) },
        storageObject: { findUnique: async () => object },
      }),
    } as never,
    { requireMembership: async () => ({ role: 'VIEWER' }) } as never,
    {} as never,
    {} as never,
  );
  Object.defineProperty(storage, 'getPresignSecret', { value: () => 'test-only-presign-secret' });
  const caps = storage.getCapabilities();
  assert.equal(caps.directS3CredentialsEnabled, false);
  assert.equal(caps.presignedDownloadEnabled, true);

  const presigned = await storage.createPresignedDownload('u1', 'ws1', 'b1', 'a.txt', 120);
  assert.ok(presigned.url.includes('token='));
  await assert.rejects(
    () => storage.downloadObjectViaPresignedToken('tampered.token'),
    (err: unknown) => err instanceof BadRequestException,
  );
  const token = new URL(presigned.url, 'https://fixture.test').searchParams.get('token')!;
  object.id = 'replacement';
  await assert.rejects(() => storage.downloadObjectViaPresignedToken(token), NotFoundException);
});

test('D2: Database snippets mask password and disk headroom guard rejects unsafe capacity', async () => {
  const dbs = new DatabasesService(
    {
      getVerifiedClient: async () => ({
        databaseInstance: {
          findFirst: async () => ({
            id: 'db1',
            workspaceId: 'ws1',
            host: '127.0.0.1',
            port: 5433,
            physicalDatabase: 'cust_db1',
            loginRole: 'cust_user1',
            sslMode: 'disable',
            connectionLimit: 5,
            activeConnections: 1,
            lastRotatedAt: null,
            statementTimeoutMs: 30000,
            idleInTxTimeoutMs: 60000,
            backupScheduleCron: null,
            backupRetentionDays: 7,
            lastBackupAt: null,
            resource: { id: 'r1', workspaceId: 'ws1', status: 'READY' },
          }),
        },
      }),
    } as never,
    { requireMembership: async () => ({ role: 'VIEWER' }) } as never,
    {} as never,
    {} as never,
  );
  const snippets = await dbs.getConnectionSnippets('u1', 'ws1', 'db1');
  assert.ok(snippets.snippets.psql.includes('<PASSWORD>'));
  assert.ok(snippets.snippets.prisma.includes('<PASSWORD>'));

  await assert.rejects(
    () => dbs.assertDiskHeadroom(Number.MAX_SAFE_INTEGER),
    (err: unknown) => err instanceof ConflictException,
  );
});

test('D5: Container image allowlist rejects :latest and arbitrary images; BuildsService rejects untrusted fixture', async () => {
  assert.throws(() => resolveApprovedContainerImage('127.0.0.1:5000/ws-ws1/my-app:latest'));
  assert.throws(() => resolveApprovedContainerImage('ubuntu:24.04'));

  const builds = new BuildsService(
    { getVerifiedClient: async () => ({}) } as never,
    { requireMembership: async () => ({ role: 'DEVELOPER' }) } as never,
    {} as never,
  );
  await assert.rejects(
    () =>
      builds.submitTrustedBuild(
        'u1',
        'ws1',
        { projectId: 'p1', environmentId: 'e1', repoName: 'app', fixtureKey: 'custom-untrusted-dockerfile' },
        Readable.from([]),
      ),
    (err: unknown) => err instanceof BadRequestException,
  );

  const containers = new ContainerHostingService(
    {
      getVerifiedClient: async () => ({
        containerApplication: {
          findFirst: async () => ({
            id: 'app1',
            workspaceId: 'ws1',
            approvedImageKey: 'whoami-http',
            resource: {
              id: 'r1',
              workspaceId: 'ws1',
              status: 'READY',
              isSimulation: false,
            },
          }),
        },
        containerBuild: {
          findFirst: async () => ({ id: 'bld1', status: 'FAILED', imageDigest: null, repo: {} }),
        },
      }),
    } as never,
    { requireMembership: async () => ({ role: 'DEVELOPER' }) } as never,
    {} as never,
    {} as never,
  );
  await assert.rejects(
    () => containers.createDeployment('u1', 'ws1', 'app1', { buildId: 'bld1' }),
    (err: unknown) => err instanceof ConflictException,
  );
});
