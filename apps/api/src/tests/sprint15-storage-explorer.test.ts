import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import {
  StorageExplorerService,
  validateCustomMetadata,
} from '../storage/storage-explorer.service';

test('STR-15-01: Custom metadata validation enforces key format, value length, and entry count', () => {
  assert.deepEqual(validateCustomMetadata({ env: 'local', owner: 'studenthub' }), {
    env: 'local',
    owner: 'studenthub',
  });
  assert.throws(() => validateCustomMetadata({ 'bad key!': 'val' }), BadRequestException);
  assert.throws(() => validateCustomMetadata({ ok: 'x'.repeat(257) }), BadRequestException);
  const tooMany: Record<string, string> = {};
  for (let i = 0; i < 17; i++) tooMany[`k${i}`] = 'v';
  assert.throws(() => validateCustomMetadata(tooMany), BadRequestException);
});

test('STR-15-02: RBAC blocks VIEWER from copy, move, batch delete, metadata update, and share creation', async () => {
  const viewerAuthz = {
    requireMembership: async (_u: string, _w: string, allowedRoles?: string[]) => {
      if (allowedRoles && !allowedRoles.includes('VIEWER')) {
        throw new ForbiddenException('Insufficient workspace role');
      }
      return { role: 'VIEWER' };
    },
  };
  const svc = new StorageExplorerService({} as never, viewerAuthz as never, {} as never);

  await assert.rejects(
    () =>
      svc.copyOrMoveObject('u1', 'w1', 'b1', {
        operation: 'COPY',
        sourceKey: 'a.txt',
        destinationKey: 'b.txt',
      }),
    ForbiddenException,
  );
  await assert.rejects(
    () => svc.deleteObjectsBatch('u1', 'w1', 'b1', ['a.txt'], true),
    ForbiddenException,
  );
  await assert.rejects(
    () => svc.updateObjectMetadata('u1', 'w1', 'b1', 'a.txt', { k: 'v' }),
    ForbiddenException,
  );
  await assert.rejects(
    () => svc.createShareLink('u1', 'w1', 'b1', { key: 'a.txt', expiresInSeconds: 300 }),
    ForbiddenException,
  );
});

test('STR-15-03: Preview rejects HTML, SVG, and PDF inline rendering on control plane', async () => {
  const okAuthz = { requireMembership: async () => ({ role: 'OWNER' }) };
  for (const mime of ['text/html', 'image/svg+xml', 'application/pdf']) {
    const fakeDb = {
      getVerifiedClient: async () => ({
        storageBucket: {
          findFirst: async () => ({
            id: 'b1',
            physicalBucket: 'dc-b1',
            resource: { status: 'READY' },
          }),
        },
        storageObject: {
          findUnique: async () => ({
            id: 'o1',
            contentType: mime,
            sizeBytes: 128n,
          }),
        },
      }),
    };
    const svc = new StorageExplorerService(fakeDb as never, okAuthz as never, {} as never);
    await assert.rejects(
      () => svc.previewObject('u1', 'w1', 'b1', 'doc.file'),
      UnsupportedMediaTypeException,
    );
  }
});

test('STR-15-04: Managed share link rejects revoked and expired tokens without exposing raw tokens', async () => {
  const revokedDb = {
    getVerifiedClient: async () => ({
      storageShareLink: {
        findUnique: async () => ({
          id: 's1',
          revokedAt: new Date(),
          expiresAt: new Date(Date.now() + 60_000),
          bucket: { resource: { status: 'READY' } },
        }),
      },
    }),
  };
  const svc1 = new StorageExplorerService(revokedDb as never, {} as never, {} as never);
  await assert.rejects(
    () => svc1.downloadViaManagedShareToken(`${'a'.repeat(43)}.${'a'.repeat(43)}`),
    ConflictException,
  );

  const expiredDb = {
    getVerifiedClient: async () => ({
      storageShareLink: {
        findUnique: async () => ({
          id: 's2',
          revokedAt: null,
          expiresAt: new Date(Date.now() - 60_000),
          bucket: { resource: { status: 'READY' } },
        }),
      },
    }),
  };
  const svc2 = new StorageExplorerService(expiredDb as never, {} as never, {} as never);
  await assert.rejects(
    () => svc2.downloadViaManagedShareToken(`${'b'.repeat(43)}.${'b'.repeat(43)}`),
    ConflictException,
  );
});


test('Storage image preview outputs a bounded WebP variant', async () => {
  const png = await sharp({
    create: { width: 800, height: 400, channels: 3, background: '#006c63' },
  }).png().toBuffer();
  const object = { id: 'object', etag: 'fixture-etag', contentType: 'image/png', sizeBytes: BigInt(png.length) };
  const version = createHash('sha256').update(JSON.stringify([object.id, object.etag])).digest('base64url');
  const token = `${'x'.repeat(43)}.${version}`;
  let shareAvailable = true;
  let providerReads = 0;
  const db = {
    getVerifiedClient: async () => ({
      storageBucket: {
        findFirst: async () => ({ id: 'bucket', physicalBucket: 'private-bucket', provider: 'SEAWEEDFS', resource: { status: 'READY' } }),
      },
      storageShareLink: {
        findUnique: async () => ({
          id: 'share',
          bucketId: 'bucket',
          objectKey: 'asset.png',
          revokedAt: null,
          expiresAt: new Date(Date.now() + 60_000),
          bucket: { physicalBucket: 'private-bucket', provider: 'SEAWEEDFS', resource: { status: 'READY' } },
        }),
        updateMany: async () => ({ count: shareAvailable ? 1 : 0 }),
      },
      storageObject: {
        findUnique: async () => object,
      },
    }),
  };
  const service = new StorageExplorerService(db as never, { requireMembership: async () => ({}) } as never, {} as never);
  Object.defineProperty(service, 's3ClientFactory', {
    value: () => {
      return { send: async () => {
        providerReads += 1;
        return { Body: Readable.from([png]), ETag: '"fixture-etag"' };
      } };
    },
  });

  const result = await service.previewObject('user', 'workspace', 'bucket', 'asset.png', 'thumbnail');
  const metadata = await sharp(result.buffer).metadata();
  assert.equal(result.contentType, 'image/webp');
  assert.equal(metadata.width, 320);
  assert.equal(metadata.height, 160);
  const shared = await service.downloadViaManagedShareToken(token, 'thumbnail');
  const chunks: Buffer[] = [];
  for await (const chunk of shared.stream) chunks.push(chunk as Buffer);
  assert.equal((await sharp(Buffer.concat(chunks)).metadata()).width, 320);
  assert.equal(shared.contentType, 'image/webp');
  shareAvailable = false;
  const readsBeforeDeniedDownload = providerReads;
  await assert.rejects(() => service.downloadViaManagedShareToken(token, 'thumbnail'), NotFoundException);
  assert.equal(providerReads, readsBeforeDeniedDownload);
  shareAvailable = true;
  object.etag = 'replacement-etag';
  await assert.rejects(() => service.downloadViaManagedShareToken(token, 'thumbnail'), NotFoundException);
  await assert.rejects(() => service.previewObject('user', 'workspace', 'bucket', 'asset.png', 'unknown'), BadRequestException);
});
