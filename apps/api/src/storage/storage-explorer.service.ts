import {
  CopyObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { createSeaweedS3Client } from '@cloud/provisioning';
import sharp from 'sharp';
import { createHash, randomBytes } from 'crypto';
import { Readable } from 'node:stream';
import { DatabaseService } from '../database/database.service';
import { AuditService } from '../workspaces/audit.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';
import { publicDownloadBucketFilter, sanitizeDownloadFilename, validateObjectKey } from './storage-validation';

const PREVIEW_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const PREVIEW_TEXT_TYPES = new Set([
  'text/plain',
  'application/json',
  'text/csv',
  'text/markdown',
  'application/xml',
  'text/xml',
]);
const MAX_IMAGE_PREVIEW_BYTES = 10 * 1024 * 1024; // 10 MiB
const MAX_TEXT_PREVIEW_BYTES = 256 * 1024; // 256 KiB
const MAX_BATCH_OBJECTS = 50;
const MIN_SHARE_TTL_SECONDS = 60;
const MAX_SHARE_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

function hashShareToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

function shareObjectVersion(object: { id: string; etag: string | null }): string {
  return createHash('sha256').update(JSON.stringify([object.id, object.etag])).digest('base64url');
}

function encodeCopySource(bucket: string, key: string): string {
  const encodedKey = key
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return `${encodeURIComponent(bucket)}/${encodedKey}`;
}

export function validateCustomMetadata(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new BadRequestException('customMetadata must be a key-value object');
  }
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > 16) {
    throw new BadRequestException('customMetadata supports at most 16 entries');
  }
  const clean: Record<string, string> = {};
  for (const [k, v] of entries) {
    const key = k.trim();
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(key)) {
      throw new BadRequestException(
        `Invalid metadata key "${key}": use 1–64 alphanumeric, underscore, dot, or hyphen characters`,
      );
    }
    if (typeof v !== 'string') {
      throw new BadRequestException(`Metadata value for "${key}" must be a string`);
    }
    if (v.length > 256 || /[\x00-\x1f\x7f]/.test(v)) {
      throw new BadRequestException(
        `Metadata value for "${key}" must be <= 256 printable characters`,
      );
    }
    clean[key] = v;
  }
  return clean;
}

function previewWidth(variant?: string): number | undefined {
  if (variant === undefined) return undefined;
  if (variant === 'thumbnail') return 320;
  if (variant === 'preview') return 1280;
  throw new BadRequestException('Unknown image variant');
}

async function resizePreview(buffer: Buffer, width: number): Promise<Buffer> {
  const isPng = buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const isJpeg = buffer.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
  const isWebp = buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
  if (!isPng && !isJpeg && !isWebp) throw new UnsupportedMediaTypeException('Use a PNG, JPEG or WebP image');
  try {
    return await sharp(buffer, { limitInputPixels: 24_000_000 })
      .rotate()
      .resize({ width, height: width, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    throw new UnsupportedMediaTypeException('Image could not be decoded within preview limits');
  }
}

@Injectable()
export class StorageExplorerService {
  private readonly s3ClientFactory: () => S3Client = createSeaweedS3Client;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authz: WorkspaceAuthzService,
    private readonly audit: AuditService,
  ) {}

  private async resolveReadyBucket(workspaceId: string, bucketIdOrResourceId: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const bucket = await prisma.storageBucket.findFirst({
      where: {
        workspaceId,
        OR: [{ id: bucketIdOrResourceId }, { resourceId: bucketIdOrResourceId }],
      },
      include: { resource: true },
    });
    if (!bucket || !bucket.resource) {
      throw new NotFoundException('Storage bucket not found');
    }
    if (bucket.resource.status !== 'READY') {
      throw new ConflictException(`Bucket is not ready (status: ${bucket.resource.status})`);
    }
    return bucket;
  }

  async listObjectsEnhanced(
    userId: string,
    workspaceId: string,
    bucketId: string,
    opts?: {
      prefix?: string;
      search?: string;
      sortBy?: 'name' | 'size' | 'updatedAt';
      sortDir?: 'asc' | 'desc';
      cursor?: string;
      limit?: number;
    },
  ) {
    await this.authz.requireMembership(userId, workspaceId);
    const bucket = await this.resolveReadyBucket(workspaceId, bucketId);
    const prefix = opts?.prefix ? validateObjectKey(opts.prefix, true) : '';
    const search = opts?.search?.trim().toLowerCase() || '';
    const limit = Math.min(200, Math.max(1, Math.floor(opts?.limit ?? 100)));

    const prisma = await this.databaseService.getVerifiedClient();
    const allMatching = await prisma.storageObject.findMany({
      where: {
        workspaceId,
        bucketId: bucket.id,
        ...(prefix ? { objectKey: { startsWith: prefix } } : {}),
        ...(opts?.cursor && !search ? { objectKey: { gt: opts.cursor } } : {}),
      },
      orderBy: { objectKey: 'asc' },
      take: 1000,
    });

    const folderSet = new Set<string>();
    let files: Array<{
      id: string;
      key: string;
      name: string;
      sizeBytes: number;
      contentType: string;
      etag: string | null;
      sha256: string | null;
      customMetadata: Record<string, string> | null;
      createdAt: Date;
      updatedAt: Date;
    }> = [];

    for (const obj of allMatching) {
      if (obj.objectKey === prefix && obj.isFolderMarker) continue;
      const rest = prefix ? obj.objectKey.slice(prefix.length) : obj.objectKey;
      const slashIdx = rest.indexOf('/');
      if (slashIdx >= 0) {
        const folderPrefix = `${prefix}${rest.slice(0, slashIdx + 1)}`;
        if (!search || folderPrefix.toLowerCase().includes(search)) {
          folderSet.add(folderPrefix);
        }
      } else if (!obj.isFolderMarker) {
        if (!search || rest.toLowerCase().includes(search) || obj.objectKey.toLowerCase().includes(search)) {
          files.push({
            id: obj.id,
            key: obj.objectKey,
            name: rest,
            sizeBytes: Number(obj.sizeBytes),
            contentType: obj.contentType,
            etag: obj.etag,
            sha256: obj.sha256,
            customMetadata:
              obj.customMetadata && typeof obj.customMetadata === 'object'
                ? (obj.customMetadata as Record<string, string>)
                : null,
            createdAt: obj.createdAt,
            updatedAt: obj.updatedAt,
          });
        }
      }
    }

    const dir = opts?.sortDir === 'desc' ? -1 : 1;
    const sortBy = opts?.sortBy ?? 'name';
    files = files.sort((a, b) => {
      if (sortBy === 'size') return (a.sizeBytes - b.sizeBytes) * dir;
      if (sortBy === 'updatedAt') {
        return (new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime()) * dir;
      }
      return a.name.localeCompare(b.name) * dir;
    });

    const folders = Array.from(folderSet)
      .sort((a, b) => a.localeCompare(b) * (sortBy === 'name' ? dir : 1))
      .map((f) => ({
        prefix: f,
        name: f.slice(prefix.length, -1),
      }));

    const slicedFiles = files.slice(0, limit);
    const nextCursor =
      files.length > limit ? (slicedFiles[slicedFiles.length - 1]?.key ?? null) : null;

    return {
      bucketId: bucket.id,
      prefix,
      folders,
      objects: slicedFiles,
      nextCursor,
      boundedScanLimitReached: allMatching.length >= 1000,
    };
  }

  async previewObject(
    userId: string,
    workspaceId: string,
    bucketId: string,
    rawKey?: string,
    variant?: string,
  ): Promise<{
    kind: 'image' | 'text';
    contentType: string;
    filename: string;
    buffer: Buffer;
    truncated: boolean;
  }> {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER', 'VIEWER']);
    const width = previewWidth(variant);
    const key = validateObjectKey(rawKey);
    const bucket = await this.resolveReadyBucket(workspaceId, bucketId);
    const prisma = await this.databaseService.getVerifiedClient();
    const obj = await prisma.storageObject.findUnique({
      where: { bucketId_objectKey: { bucketId: bucket.id, objectKey: key } },
    });
    if (!obj) {
      throw new NotFoundException('Object not found');
    }

    const mime = (obj.contentType || 'application/octet-stream').split(';')[0]!.trim().toLowerCase();
    const isImage = PREVIEW_IMAGE_TYPES.has(mime);
    const isText = PREVIEW_TEXT_TYPES.has(mime);

    if ((!isImage && !isText) || (width && !isImage)) {
      throw new UnsupportedMediaTypeException(
        `Inline preview is disabled for "${mime}". Download the object directly instead.`,
      );
    }

    if (isImage && Number(obj.sizeBytes) > MAX_IMAGE_PREVIEW_BYTES) {
      throw new BadRequestException(
        `Image exceeds maximum inline preview size (${MAX_IMAGE_PREVIEW_BYTES} bytes). Download instead.`,
      );
    }

    const s3 = this.s3ClientFactory();
    const rangeEnd = isText ? MAX_TEXT_PREVIEW_BYTES - 1 : undefined;
    const resp = await s3.send(
      new GetObjectCommand({
        Bucket: bucket.physicalBucket,
        Key: key,
        ...(rangeEnd !== undefined ? { Range: `bytes=0-${rangeEnd}` } : {}),
      }),
    );

    const stream = resp.Body as Readable;
    const chunks: Buffer[] = [];
    let total = 0;
    const cap = isText ? MAX_TEXT_PREVIEW_BYTES : MAX_IMAGE_PREVIEW_BYTES;
    for await (const chunk of stream) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
      const remaining = cap - total;
      if (isImage && buf.length > remaining) throw new BadRequestException('Image exceeds the inline preview size limit');
      if (remaining <= 0) break;
      chunks.push(buf.length > remaining ? buf.subarray(0, remaining) : buf);
      total += Math.min(buf.length, remaining);
    }

    const buffer = Buffer.concat(chunks);
    if (width) {
      const image = await resizePreview(buffer, width);
      return { kind: 'image', contentType: 'image/webp', filename: 'preview.webp', buffer: image, truncated: false };
    }

    return {
      kind: isImage ? 'image' : 'text',
      contentType: isImage ? mime : 'text/plain; charset=utf-8',
      filename: sanitizeDownloadFilename(key),
      buffer,
      truncated: isText && Number(obj.sizeBytes) > MAX_TEXT_PREVIEW_BYTES,
    };
  }

  async updateObjectMetadata(
    userId: string,
    workspaceId: string,
    bucketId: string,
    rawKey: unknown,
    customMetadataRaw: unknown,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const key = validateObjectKey(rawKey);
    const customMetadata = validateCustomMetadata(customMetadataRaw);
    const bucket = await this.resolveReadyBucket(workspaceId, bucketId);

    const prisma = await this.databaseService.getVerifiedClient();
    const existing = await prisma.storageObject.findUnique({
      where: { bucketId_objectKey: { bucketId: bucket.id, objectKey: key } },
    });
    if (!existing) {
      throw new NotFoundException('Object not found');
    }

    const updated = await prisma.storageObject.update({
      where: { id: existing.id },
      data: { customMetadata },
    });

    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'storage.metadata_updated',
      targetType: 'storage_object',
      targetId: existing.id,
      metadata: {
        bucketId: bucket.id,
        objectKey: key,
        metadataKeyCount: Object.keys(customMetadata).length,
      },
    });

    return {
      id: updated.id,
      objectKey: updated.objectKey,
      customMetadata: updated.customMetadata,
      updatedAt: updated.updatedAt,
    };
  }

  async copyOrMoveObject(
    userId: string,
    workspaceId: string,
    sourceBucketId: string,
    input: {
      operation: 'COPY' | 'MOVE';
      sourceKey: string;
      destinationKey: string;
      destinationBucketId?: string;
      overwrite?: boolean;
    },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const srcKey = validateObjectKey(input.sourceKey);
    const destKey = validateObjectKey(input.destinationKey);
    const srcBucket = await this.resolveReadyBucket(workspaceId, sourceBucketId);
    const destBucket =
      input.destinationBucketId && input.destinationBucketId !== srcBucket.id
        ? await this.resolveReadyBucket(workspaceId, input.destinationBucketId)
        : srcBucket;

    if (srcBucket.id === destBucket.id && srcKey === destKey) {
      throw new BadRequestException('Source and destination object keys must differ');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const srcObj = await prisma.storageObject.findUnique({
      where: { bucketId_objectKey: { bucketId: srcBucket.id, objectKey: srcKey } },
    });
    if (!srcObj || srcObj.isFolderMarker) {
      throw new NotFoundException(`Source object "${srcKey}" not found`);
    }

    const existingDest = await prisma.storageObject.findUnique({
      where: { bucketId_objectKey: { bucketId: destBucket.id, objectKey: destKey } },
    });
    if (existingDest && !input.overwrite) {
      throw new ConflictException(`Destination object "${destKey}" already exists`);
    }

    const neededBytes = existingDest
      ? Math.max(0, Number(srcObj.sizeBytes) - Number(existingDest.sizeBytes))
      : Number(srcObj.sizeBytes);

    // Reserve destination capacity before S3 CopyObject
    const reservation = await prisma.$transaction(async (tx) => {
      const freshDest = await tx.storageBucket.findUniqueOrThrow({ where: { id: destBucket.id } });
      const projected = freshDest.usedBytes + freshDest.reservedBytes + BigInt(neededBytes);
      if (projected > freshDest.allocatedBytes) {
        throw new ConflictException(
          `Bucket quota exceeded: need ${neededBytes} bytes, available ${Number(freshDest.allocatedBytes - freshDest.usedBytes - freshDest.reservedBytes)} bytes`,
        );
      }
      if (neededBytes > 0) {
        await tx.storageBucket.update({
          where: { id: destBucket.id },
          data: { reservedBytes: { increment: BigInt(neededBytes) } },
        });
      }
      return tx.storageUploadReservation.create({
        data: {
          workspaceId,
          bucketId: destBucket.id,
          objectKey: destKey,
          reservedBytes: BigInt(neededBytes),
          requestedByUserId: userId,
          expiresAt: new Date(Date.now() + 5 * 60 * 1000),
        },
      });
    });

    const s3 = this.s3ClientFactory();
    try {
      await s3.send(
        new CopyObjectCommand({
          Bucket: destBucket.physicalBucket,
          CopySource: encodeCopySource(srcBucket.physicalBucket, srcKey),
          Key: destKey,
        }),
      );

      // Verify destination exists in SeaweedFS before committing or deleting source
      const head = await s3.send(
        new HeadObjectCommand({
          Bucket: destBucket.physicalBucket,
          Key: destKey,
        }),
      );

      const destObj = await prisma.$transaction(async (tx) => {
        const upserted = await tx.storageObject.upsert({
          where: { bucketId_objectKey: { bucketId: destBucket.id, objectKey: destKey } },
          create: {
            workspaceId,
            bucketId: destBucket.id,
            objectKey: destKey,
            sizeBytes: srcObj.sizeBytes,
            contentType: srcObj.contentType,
            etag: head.ETag ?? srcObj.etag,
            sha256: srcObj.sha256,
            customMetadata: srcObj.customMetadata ?? undefined,
            createdByUserId: userId,
          },
          update: {
            sizeBytes: srcObj.sizeBytes,
            contentType: srcObj.contentType,
            etag: head.ETag ?? srcObj.etag,
            sha256: srcObj.sha256,
            customMetadata: srcObj.customMetadata ?? undefined,
          },
        });

        await tx.storageBucket.update({
          where: { id: destBucket.id },
          data: {
            usedBytes: existingDest
              ? { increment: srcObj.sizeBytes - existingDest.sizeBytes }
              : { increment: srcObj.sizeBytes },
            reservedBytes: neededBytes > 0 ? { decrement: BigInt(neededBytes) } : undefined,
            objectCount: existingDest ? undefined : { increment: 1 },
          },
        });

        await tx.storageUploadReservation.update({
          where: { id: reservation.id },
          data: { status: 'COMMITTED', actualBytes: srcObj.sizeBytes },
        });

        return upserted;
      });

      let sourceDeleted = false;
      if (input.operation === 'MOVE') {
        await s3.send(new DeleteObjectCommand({ Bucket: srcBucket.physicalBucket, Key: srcKey }));
        await prisma.$transaction(async (tx) => {
          await tx.storageObject.delete({ where: { id: srcObj.id } });
          await tx.storageBucket.update({
            where: { id: srcBucket.id },
            data: {
              usedBytes: { decrement: srcObj.sizeBytes },
              objectCount: { decrement: 1 },
            },
          });
        });
        sourceDeleted = true;
      }

      await this.audit.record(prisma, {
        workspaceId,
        actorUserId: userId,
        action: input.operation === 'MOVE' ? 'storage.object_moved' : 'storage.object_copied',
        targetType: 'storage_object',
        targetId: destObj.id,
        metadata: {
          sourceBucketId: srcBucket.id,
          sourceKey: srcKey,
          destinationBucketId: destBucket.id,
          destinationKey: destKey,
          sourceDeleted,
        },
      });

      return {
        operation: input.operation,
        atomic: input.operation === 'COPY',
        sourceKey: srcKey,
        destinationKey: destKey,
        destinationBucketId: destBucket.id,
        sizeBytes: Number(destObj.sizeBytes),
        sourceDeleted,
      };
    } catch (err) {
      await prisma.$transaction(async (tx) => {
        if (neededBytes > 0) {
          await tx.storageBucket.update({
            where: { id: destBucket.id },
            data: { reservedBytes: { decrement: BigInt(neededBytes) } },
          });
        }
        await tx.storageUploadReservation.update({
          where: { id: reservation.id },
          data: { status: 'ABORTED' },
        });
      }).catch(() => undefined);
      throw err;
    }
  }

  async deleteObjectsBatch(
    userId: string,
    workspaceId: string,
    bucketId: string,
    keys: unknown,
    confirmDelete: boolean,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    if (!confirmDelete) {
      throw new BadRequestException('Explicit confirmation is required for batch deletion');
    }
    if (!Array.isArray(keys) || keys.length === 0 || keys.length > MAX_BATCH_OBJECTS) {
      throw new BadRequestException(`Provide between 1 and ${MAX_BATCH_OBJECTS} keys`);
    }

    const bucket = await this.resolveReadyBucket(workspaceId, bucketId);
    const prisma = await this.databaseService.getVerifiedClient();
    const s3 = this.s3ClientFactory();

    const deleted: string[] = [];
    const failed: Array<{ key: string; error: string }> = [];

    for (const raw of keys) {
      try {
        const key = validateObjectKey(raw, true);
        const existing = await prisma.storageObject.findUnique({
          where: { bucketId_objectKey: { bucketId: bucket.id, objectKey: key } },
        });
        if (!existing) {
          failed.push({ key, error: 'Object not found' });
          continue;
        }
        await s3.send(new DeleteObjectCommand({ Bucket: bucket.physicalBucket, Key: key }));
        await prisma.$transaction(async (tx) => {
          await tx.storageObject.delete({ where: { id: existing.id } });
          if (!existing.isFolderMarker) {
            await tx.storageBucket.update({
              where: { id: bucket.id },
              data: {
                usedBytes: { decrement: existing.sizeBytes },
                objectCount: { decrement: 1 },
              },
            });
          }
        });
        deleted.push(key);
      } catch (err) {
        failed.push({
          key: String(raw),
          error: err instanceof Error ? err.message : 'Delete failed',
        });
      }
    }

    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'storage.objects_batch_deleted',
      targetType: 'storage_bucket',
      targetId: bucket.id,
      metadata: { deletedCount: deleted.length, failedCount: failed.length },
    });

    return { deleted, failed };
  }

  async listShareLinks(userId: string, workspaceId: string, bucketId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const bucket = await this.resolveReadyBucket(workspaceId, bucketId);
    const prisma = await this.databaseService.getVerifiedClient();
    const rows = await prisma.storageShareLink.findMany({
      where: { workspaceId, bucketId: bucket.id },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true,
        objectKey: true,
        label: true,
        expiresAt: true,
        revokedAt: true,
        downloadCount: true,
        lastAccessedAt: true,
        createdAt: true,
      },
    });
    return rows;
  }

  async createShareLink(
    userId: string,
    workspaceId: string,
    bucketId: string,
    body: { key?: unknown; expiresInSeconds?: unknown; label?: unknown },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const key = validateObjectKey(body.key);
    const prisma = await this.databaseService.getVerifiedClient();
    const bucket = await prisma.storageBucket.findFirst({
      where: { workspaceId, OR: [{ id: bucketId }, { resourceId: bucketId }], ...publicDownloadBucketFilter },
      select: { id: true },
    });
    if (!bucket) throw new NotFoundException('Storage bucket is unavailable');
    const obj = await prisma.storageObject.findUnique({
      where: { bucketId_objectKey: { bucketId: bucket.id, objectKey: key } },
    });
    if (!obj || obj.isFolderMarker) {
      throw new NotFoundException('Object not found');
    }

    const rawTtl = Number(body.expiresInSeconds ?? 3600);
    const ttlSeconds = Number.isFinite(rawTtl)
      ? Math.min(MAX_SHARE_TTL_SECONDS, Math.max(MIN_SHARE_TTL_SECONDS, Math.trunc(rawTtl)))
      : 3600;
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
    const label =
      typeof body.label === 'string' && body.label.trim()
        ? body.label.trim().slice(0, 80)
        : null;

    if (!obj.etag) throw new ConflictException('This object does not have a downloadable version');
    const rawToken = `${randomBytes(32).toString('base64url')}.${shareObjectVersion(obj)}`;
    const tokenHash = hashShareToken(rawToken);

    const created = await prisma.storageShareLink.create({
      data: {
        workspaceId,
        bucketId: bucket.id,
        objectKey: key,
        tokenHash,
        createdByUserId: userId,
        label,
        expiresAt,
      },
      select: {
        id: true,
        objectKey: true,
        label: true,
        expiresAt: true,
        revokedAt: true,
        downloadCount: true,
        createdAt: true,
      },
    });

    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'storage.share_link_created',
      targetType: 'storage_share_link',
      targetId: created.id,
      metadata: {
        bucketId: bucket.id,
        objectKey: key,
        expiresAt: created.expiresAt.toISOString(),
      },
    });

    return {
      share: created,
      shareUrl: `/api/v1/storage/share/${rawToken}`,
      oneTimeTokenNotice:
        'Copy this share link now. Only its SHA-256 hash is stored server-side.',
    };
  }

  async revokeShareLink(
    userId: string,
    workspaceId: string,
    bucketId: string,
    shareId: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const bucket = await this.resolveReadyBucket(workspaceId, bucketId);
    const prisma = await this.databaseService.getVerifiedClient();
    const existing = await prisma.storageShareLink.findFirst({
      where: { id: shareId, workspaceId, bucketId: bucket.id },
    });
    if (!existing) {
      throw new NotFoundException('Share link not found');
    }

    const updated = await prisma.storageShareLink.update({
      where: { id: existing.id },
      data: { revokedAt: existing.revokedAt ?? new Date() },
      select: {
        id: true,
        objectKey: true,
        revokedAt: true,
      },
    });

    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'storage.share_link_revoked',
      targetType: 'storage_share_link',
      targetId: existing.id,
      metadata: { bucketId: bucket.id, objectKey: existing.objectKey },
    });

    return updated;
  }

  async downloadViaManagedShareToken(rawToken: string, variant?: string) {
    if (typeof rawToken !== 'string' || !/^[\w-]{43}\.[\w-]{43}$/.test(rawToken)) {
      throw new BadRequestException('Invalid share token');
    }
    const tokenHash = hashShareToken(rawToken);
    const prisma = await this.databaseService.getVerifiedClient();
    const share = await prisma.storageShareLink.findUnique({
      where: { tokenHash },
      include: { bucket: { include: { resource: true } } },
    });

    if (!share) {
      throw new NotFoundException('Share link not found');
    }
    if (share.revokedAt) {
      throw new ConflictException('This share link has been revoked');
    }
    if (share.expiresAt <= new Date()) {
      throw new ConflictException('This share link has expired');
    }
    if (!share.bucket?.resource || share.bucket.resource.status !== 'READY') {
      throw new ConflictException('Storage bucket is unavailable');
    }

    const obj = await prisma.storageObject.findUnique({
      where: {
        bucketId_objectKey: { bucketId: share.bucketId, objectKey: share.objectKey },
      },
    });
    if (!obj || obj.isFolderMarker || !obj.etag || !rawToken.endsWith(`.${shareObjectVersion(obj)}`)) {
      throw new NotFoundException('The shared object version is unavailable');
    }

    const width = previewWidth(variant);
    if (width && (!PREVIEW_IMAGE_TYPES.has(obj.contentType.split(';')[0]!.trim().toLowerCase()) ||
        Number(obj.sizeBytes) > MAX_IMAGE_PREVIEW_BYTES)) {
      throw new UnsupportedMediaTypeException('Shared object is outside the image preview limits');
    }

    const claimed = await prisma.storageShareLink.updateMany({
      where: {
        id: share.id,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        bucket: publicDownloadBucketFilter,
      },
      data: {
        downloadCount: { increment: 1 },
        lastAccessedAt: new Date(),
      },
    });
    if (claimed.count !== 1) throw new NotFoundException('Share link is unavailable');

    const s3 = this.s3ClientFactory();
    const resp = await s3.send(
      new GetObjectCommand({
        Bucket: share.bucket.physicalBucket,
        Key: share.objectKey,
        IfMatch: `"${obj.etag.replace(/^"|"$/g, '')}"`,
      }),
    );
    if (resp.ETag?.replace(/^"|"$/g, '') !== obj.etag.replace(/^"|"$/g, '')) {
      (resp.Body as Readable | undefined)?.destroy();
      throw new NotFoundException('The shared object version is unavailable');
    }

    if (width) {
      const stream = resp.Body as Readable;
      const chunks: Buffer[] = [];
      let bytes = 0;
      for await (const chunk of stream) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
        bytes += buffer.length;
        if (bytes > MAX_IMAGE_PREVIEW_BYTES) throw new BadRequestException('Image exceeds the inline preview size limit');
        chunks.push(buffer);
      }
      const image = await resizePreview(Buffer.concat(chunks), width);
      return { stream: Readable.from([image]), contentType: 'image/webp', contentLength: image.length,
        filename: 'preview.webp', etag: undefined };
    }

    return {
      stream: resp.Body as Readable,
      contentType: obj.contentType || 'application/octet-stream',
      contentLength: Number(obj.sizeBytes),
      filename: sanitizeDownloadFilename(share.objectKey),
      etag: obj.etag ?? undefined,
    };
  }

  async getBucketAnalytics(userId: string, workspaceId: string, bucketId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const bucket = await this.resolveReadyBucket(workspaceId, bucketId);
    const prisma = await this.databaseService.getVerifiedClient();

    const objects = await prisma.storageObject.findMany({
      where: { workspaceId, bucketId: bucket.id, isFolderMarker: false },
      orderBy: { sizeBytes: 'desc' },
      take: 1000,
      select: {
        objectKey: true,
        contentType: true,
        sizeBytes: true,
        updatedAt: true,
      },
    });

    const categories: Record<string, { category: string; count: number; bytes: number }> = {
      images: { category: 'Images', count: 0, bytes: 0 },
      text: { category: 'Text & Data (JSON/CSV)', count: 0, bytes: 0 },
      documents: { category: 'Documents (PDF)', count: 0, bytes: 0 },
      other: { category: 'Binary / Other', count: 0, bytes: 0 },
    };

    for (const obj of objects) {
      const mime = (obj.contentType || '').toLowerCase();
      const size = Number(obj.sizeBytes);
      if (mime.startsWith('image/')) {
        categories.images.count += 1;
        categories.images.bytes += size;
      } else if (mime.startsWith('text/') || mime === 'application/json') {
        categories.text.count += 1;
        categories.text.bytes += size;
      } else if (mime === 'application/pdf') {
        categories.documents.count += 1;
        categories.documents.bytes += size;
      } else {
        categories.other.count += 1;
        categories.other.bytes += size;
      }
    }

    const activeShareLinksCount = await prisma.storageShareLink.count({
      where: {
        workspaceId,
        bucketId: bucket.id,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
    });

    const allocatedBytes = Number(bucket.allocatedBytes);
    const usedBytes = Number(bucket.usedBytes);
    const reservedBytes = Number(bucket.reservedBytes);

    return {
      bucketId: bucket.id,
      allocatedBytes,
      usedBytes,
      reservedBytes,
      availableBytes: Math.max(0, allocatedBytes - usedBytes - reservedBytes),
      objectCount: bucket.objectCount,
      lastReconciledAt: bucket.lastReconciledAt,
      activeShareLinksCount,
      typeDistribution: Object.values(categories).filter((c) => c.count > 0),
      largestObjects: objects.slice(0, 10).map((o) => ({
        key: o.objectKey,
        contentType: o.contentType,
        sizeBytes: Number(o.sizeBytes),
        updatedAt: o.updatedAt,
      })),
      bandwidthNote:
        'Per-request S3 egress bandwidth is not metered in local preview; storage quota, reserved upload bytes, and object counts are live.',
    };
  }
}
