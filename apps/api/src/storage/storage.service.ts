import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  DeleteObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { createSeaweedS3Client } from '@cloud/provisioning';
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import * as fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import * as path from 'node:path';
import { Readable, Transform } from 'stream';
import { DatabaseService } from '../database/database.service';
import { ResourcesService } from '../resources/resources.service';
import { AuditService } from '../workspaces/audit.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';
import {
  getMaxUploadBytes,
  publicDownloadBucketFilter,
  sanitizeDownloadFilename,
  validateObjectKey,
} from './storage-validation';

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private s3ClientFactory: () => S3Client = createSeaweedS3Client;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authz: WorkspaceAuthzService,
    private readonly audit: AuditService,
    private readonly resourcesService: ResourcesService,
  ) {}

  setS3ClientFactoryForTesting(factory: () => S3Client): void {
    this.s3ClientFactory = factory;
  }

  private serializeBucket(
    resource: {
      id: string;
      workspaceId: string;
      projectId: string;
      environmentId: string;
      name: string;
      slug: string;
      provider: string;
      isSimulation: boolean;
      status: string;
      errorCode: string | null;
      errorMessage: string | null;
      createdAt: Date;
      updatedAt: Date;
      environment?: unknown;
      allocation?: { storageMb: number; active: boolean } | null;
    },
    bucket: {
      id: string;
      physicalBucket: string;
      provider: string;
      allocatedBytes: bigint;
      usedBytes: bigint;
      reservedBytes: bigint;
      objectCount: number;
      accessMode: string;
      lastReconciledAt: Date | null;
    } | null,
  ) {
    const allocatedBytes = bucket
      ? Number(bucket.allocatedBytes)
      : (resource.allocation?.storageMb ?? 256) * 1024 * 1024;
    const usedBytes = bucket ? Number(bucket.usedBytes) : 0;
    const reservedBytes = bucket ? Number(bucket.reservedBytes) : 0;
    const availableBytes = Math.max(0, allocatedBytes - usedBytes - reservedBytes);

    return {
      id: bucket?.id ?? resource.id,
      resourceId: resource.id,
      workspaceId: resource.workspaceId,
      projectId: resource.projectId,
      environmentId: resource.environmentId,
      name: resource.name,
      slug: resource.slug,
      provider: resource.provider,
      isSimulation: resource.isSimulation,
      status: resource.status,
      physicalBucket: bucket?.physicalBucket ?? null,
      accessMode: bucket?.accessMode ?? 'PRIVATE',
      allocatedBytes,
      usedBytes,
      reservedBytes,
      availableBytes,
      objectCount: bucket?.objectCount ?? 0,
      lastReconciledAt: bucket?.lastReconciledAt ?? null,
      errorCode: resource.errorCode,
      errorMessage: resource.errorMessage,
      environment: resource.environment ?? null,
      createdAt: resource.createdAt,
      updatedAt: resource.updatedAt,
    };
  }

  private async resolveAuthorizedBucket(workspaceId: string, bucketIdOrResourceId: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const bucket = await prisma.storageBucket.findFirst({
      where: {
        workspaceId,
        OR: [{ id: bucketIdOrResourceId }, { resourceId: bucketIdOrResourceId }],
      },
      include: {
        resource: {
          include: {
            environment: {
              select: {
                id: true,
                name: true,
                slug: true,
                project: { select: { id: true, name: true, slug: true } },
              },
            },
            allocation: true,
          },
        },
      },
    });

    if (bucket) {
      return { bucket, resource: bucket.resource };
    }

    const resource = await prisma.resource.findFirst({
      where: {
        workspaceId,
        id: bucketIdOrResourceId,
        type: 'OBJECT_STORAGE',
      },
      include: {
        environment: {
          select: {
            id: true,
            name: true,
            slug: true,
            project: { select: { id: true, name: true, slug: true } },
          },
        },
        allocation: true,
      },
    });

    if (!resource) {
      throw new NotFoundException('Storage bucket not found');
    }

    return { bucket: null, resource };
  }

  async listBuckets(userId: string, workspaceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const resources = await prisma.resource.findMany({
      where: {
        workspaceId,
        type: 'OBJECT_STORAGE',
        status: { not: 'DELETED' },
      },
      include: {
        storageBucket: true,
        allocation: true,
        environment: {
          select: {
            id: true,
            name: true,
            slug: true,
            project: { select: { id: true, name: true, slug: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return resources.map((r) => this.serializeBucket(r, r.storageBucket));
  }

  async createBucket(
    userId: string,
    workspaceId: string,
    body: {
      projectId?: unknown;
      environmentId?: unknown;
      name?: unknown;
      slug?: unknown;
      storageMb?: unknown;
      provider?: unknown;
    },
    idempotencyKey?: string,
  ) {
    if (typeof body.projectId !== 'string' || !body.projectId.trim()) {
      throw new BadRequestException('projectId is required');
    }
    if (typeof body.environmentId !== 'string' || !body.environmentId.trim()) {
      throw new BadRequestException('environmentId is required');
    }

    const provider =
      typeof body.provider === 'string' && body.provider.trim()
        ? body.provider.trim().toUpperCase()
        : 'SEAWEEDFS';

    const storageMb =
      typeof body.storageMb === 'number' && Number.isFinite(body.storageMb)
        ? Math.floor(body.storageMb)
        : 256;

    return this.resourcesService.createResource(
      userId,
      workspaceId,
      body.projectId.trim(),
      body.environmentId.trim(),
      {
        name: body.name,
        slug: body.slug,
        type: 'OBJECT_STORAGE',
        provider,
        spec: { storageMb },
      },
      idempotencyKey,
    );
  }

  async getBucket(userId: string, workspaceId: string, bucketId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const { bucket, resource } = await this.resolveAuthorizedBucket(workspaceId, bucketId);
    const summary = this.serializeBucket(resource, bucket);

    return {
      ...summary,
      integration: {
        bucketName: summary.slug,
        physicalBucket: summary.physicalBucket,
        accessMode: 'PRIVATE',
        apiBasePath: `/api/v1/workspaces/${workspaceId}/storage/buckets/${summary.id}`,
        directS3Enabled: false,
        directS3Status: 'PENDING_SCOPED_CREDENTIALS',
        directS3Reason:
          'Direct S3 writes are disabled in this sprint so workspace upload quotas are strictly enforced through the authenticated control-plane API.',
        maxObjectSizeBytes: getMaxUploadBytes(),
        supportedOperations: [
          'GET .../objects (list with prefix & pagination)',
          'POST .../objects/upload?key=<objectKey> (streamed upload)',
          'GET .../objects/download?key=<objectKey> (streamed download)',
          'POST .../folders (create logical prefix)',
          'DELETE .../objects?key=<objectKey> (delete object)',
          'GET .../usage (reserved & actual byte accounting)',
        ],
      },
    };
  }

  async getBucketUsage(userId: string, workspaceId: string, bucketId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const { bucket, resource } = await this.resolveAuthorizedBucket(workspaceId, bucketId);
    const s = this.serializeBucket(resource, bucket);
    return {
      bucketId: s.id,
      resourceId: s.resourceId,
      allocatedBytes: s.allocatedBytes,
      usedBytes: s.usedBytes,
      reservedBytes: s.reservedBytes,
      availableBytes: s.availableBytes,
      objectCount: s.objectCount,
      lastReconciledAt: s.lastReconciledAt,
    };
  }

  async listObjects(
    userId: string,
    workspaceId: string,
    bucketId: string,
    opts?: { prefix?: string; cursor?: string; limit?: number },
  ) {
    await this.authz.requireMembership(userId, workspaceId);
    const { bucket, resource } = await this.resolveAuthorizedBucket(workspaceId, bucketId);
    if (!bucket || resource.status !== 'READY') {
      throw new ConflictException(`Bucket is not ready (status: ${resource.status})`);
    }

    const prefix = opts?.prefix ? validateObjectKey(opts.prefix, true) : '';
    const limit = Math.min(200, Math.max(1, opts?.limit ?? 100));

    const prisma = await this.databaseService.getVerifiedClient();
    const allMatching = await prisma.storageObject.findMany({
      where: {
        workspaceId,
        bucketId: bucket.id,
        ...(prefix ? { objectKey: { startsWith: prefix } } : {}),
        ...(opts?.cursor ? { objectKey: { gt: opts.cursor } } : {}),
      },
      orderBy: { objectKey: 'asc' },
      take: 1000,
    });

    const folderSet = new Set<string>();
    const files: Array<{
      id: string;
      key: string;
      name: string;
      sizeBytes: number;
      contentType: string;
      etag: string | null;
      sha256: string | null;
      updatedAt: Date;
    }> = [];

    for (const obj of allMatching) {
      if (obj.objectKey === prefix && obj.isFolderMarker) {
        continue;
      }
      const rest = prefix ? obj.objectKey.slice(prefix.length) : obj.objectKey;
      const slashIdx = rest.indexOf('/');
      if (slashIdx >= 0) {
        const folderPrefix = `${prefix}${rest.slice(0, slashIdx + 1)}`;
        folderSet.add(folderPrefix);
      } else if (!obj.isFolderMarker) {
        files.push({
          id: obj.id,
          key: obj.objectKey,
          name: rest,
          sizeBytes: Number(obj.sizeBytes),
          contentType: obj.contentType,
          etag: obj.etag,
          sha256: obj.sha256,
          updatedAt: obj.updatedAt,
        });
      }
    }

    const folders = Array.from(folderSet)
      .sort()
      .map((f) => ({
        prefix: f,
        name: f.slice(prefix.length, -1),
      }));

    const slicedFiles = files.slice(0, limit);
    const nextCursor =
      files.length > limit ? slicedFiles[slicedFiles.length - 1]?.key ?? null : null;

    return {
      bucketId: bucket.id,
      prefix,
      folders,
      objects: slicedFiles,
      nextCursor,
    };
  }

  async createFolder(
    userId: string,
    workspaceId: string,
    bucketId: string,
    rawPrefix: unknown,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { bucket, resource } = await this.resolveAuthorizedBucket(workspaceId, bucketId);
    if (!bucket || resource.status !== 'READY') {
      throw new ConflictException(`Bucket is not ready (status: ${resource.status})`);
    }

    if (typeof rawPrefix !== 'string' || !rawPrefix.trim()) {
      throw new BadRequestException('Folder prefix is required');
    }
    const normalized = rawPrefix.trim().endsWith('/')
      ? rawPrefix.trim()
      : `${rawPrefix.trim()}/`;
    const folderKey = validateObjectKey(normalized, true);

    const s3 = this.s3ClientFactory();
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket.physicalBucket,
        Key: folderKey,
        Body: Buffer.alloc(0),
        ContentLength: 0,
        ContentType: 'application/x-directory',
      }),
    );

    const prisma = await this.databaseService.getVerifiedClient();
    const obj = await prisma.$transaction(async (tx) => {
      const upserted = await tx.storageObject.upsert({
        where: {
          bucketId_objectKey: { bucketId: bucket.id, objectKey: folderKey },
        },
        update: { isFolderMarker: true },
        create: {
          workspaceId,
          bucketId: bucket.id,
          objectKey: folderKey,
          sizeBytes: 0n,
          contentType: 'application/x-directory',
          isFolderMarker: true,
          createdByUserId: userId,
        },
      });

      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'storage.folder_created',
        targetType: 'storage_bucket',
        targetId: bucket.id,
        metadata: { folderKey },
      });

      return upserted;
    });

    return {
      id: obj.id,
      key: obj.objectKey,
      isFolderMarker: true,
    };
  }

  async uploadObjectStream(
    userId: string,
    workspaceId: string,
    bucketId: string,
    rawKey: unknown,
    stream: Readable,
    opts: { contentLengthHeader?: string; contentType?: string },
  ) {
    let earlyStreamError: Error | null = null;
    const earlyErrorHandler = (err: Error) => {
      earlyStreamError = err;
    };
    stream.on('error', earlyErrorHandler);

    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const objectKey = validateObjectKey(rawKey, false);

    const { bucket, resource } = await this.resolveAuthorizedBucket(workspaceId, bucketId);
    if (!bucket || resource.status !== 'READY') {
      throw new ConflictException(`Bucket is not ready (status: ${resource.status})`);
    }

    const maxBytes = getMaxUploadBytes();
    let declaredLength: number | null = null;
    if (opts.contentLengthHeader !== undefined) {
      const parsed = Number(opts.contentLengthHeader);
      if (!Number.isFinite(parsed) || parsed < 0) {
        throw new BadRequestException('Invalid Content-Length header');
      }
      declaredLength = Math.floor(parsed);
      if (declaredLength > maxBytes) {
        throw new PayloadTooLargeException(
          `Object size ${declaredLength} bytes exceeds maximum allowed ${maxBytes} bytes`,
        );
      }
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const reserveBytes = BigInt(declaredLength ?? maxBytes);

    const reservation = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${bucket.id}))`;

      const expired = await tx.storageUploadReservation.findMany({
        where: { bucketId: bucket.id, status: 'PENDING', expiresAt: { lt: new Date() } },
        select: { id: true, reservedBytes: true },
      });
      if (expired.length > 0) {
        const releaseBytes = expired.reduce((acc, r) => acc + r.reservedBytes, 0n);
        await tx.storageUploadReservation.updateMany({
          where: { id: { in: expired.map((r) => r.id) } },
          data: { status: 'ABORTED' },
        });
        await tx.storageBucket.update({
          where: { id: bucket.id },
          data: { reservedBytes: { decrement: releaseBytes } },
        });
      }

      const freshBucket = await tx.storageBucket.findUniqueOrThrow({
        where: { id: bucket.id },
      });
      const existingObj = await tx.storageObject.findUnique({
        where: { bucketId_objectKey: { bucketId: bucket.id, objectKey } },
      });

      const oldSize = existingObj && !existingObj.isFolderMarker ? existingObj.sizeBytes : 0n;
      const netAdditional = reserveBytes > oldSize ? reserveBytes - oldSize : 0n;
      const available =
        freshBucket.allocatedBytes - freshBucket.usedBytes - freshBucket.reservedBytes;

      if (netAdditional > available) {
        throw new ConflictException(
          `Bucket storage quota exceeded: need ${netAdditional.toString()} additional bytes, only ${available.toString()} bytes available`,
        );
      }

      await tx.storageBucket.update({
        where: { id: bucket.id },
        data: { reservedBytes: { increment: reserveBytes } },
      });

      return tx.storageUploadReservation.create({
        data: {
          workspaceId,
          bucketId: bucket.id,
          objectKey,
          reservedBytes: reserveBytes,
          status: 'PENDING',
          requestedByUserId: userId,
          expiresAt: new Date(Date.now() + 15 * 60 * 1000),
        },
      });
    });

    let actualBytes = 0;
    const hash = createHash('sha256');
    const maxAllowedStreamBytes = Number(reserveBytes);

    const meteringTransform = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        actualBytes += chunk.length;
        if (actualBytes > maxBytes || actualBytes > maxAllowedStreamBytes) {
          callback(
            new PayloadTooLargeException(
              `Streamed upload exceeded reserved/maximum byte limit (${maxAllowedStreamBytes} bytes)`,
            ),
          );
          return;
        }
        hash.update(chunk);
        callback(null, chunk);
      },
    });
    meteringTransform.on('error', () => {});

    stream.off('error', earlyErrorHandler);
    stream.on('error', (err) => {
      meteringTransform.destroy(err);
    });
    stream.on('close', () => {
      if ((stream as Readable & { complete?: boolean }).complete === false && !meteringTransform.destroyed) {
        meteringTransform.destroy(new Error('Upload stream closed before completion'));
      }
    });
    if (earlyStreamError) {
      meteringTransform.destroy(earlyStreamError);
    }
    const meteredStream = stream.pipe(meteringTransform);

    const contentType = opts.contentType?.trim() || 'application/octet-stream';
    const s3 = this.s3ClientFactory();
    const abortController = new AbortController();
    const abortOnClientDisconnect = () => {
      if ((stream as Readable & { complete?: boolean }).complete === false && !abortController.signal.aborted) {
        abortController.abort(new Error('Upload stream closed before completion'));
      }
    };
    stream.on('close', abortOnClientDisconnect);
    stream.on('error', () => {
      if (!abortController.signal.aborted) {
        abortController.abort(new Error('Upload stream errored'));
      }
    });

    try {
      const putRes = await s3.send(
        new PutObjectCommand({
          Bucket: bucket.physicalBucket,
          Key: objectKey,
          Body: meteredStream,
          ...(declaredLength !== null ? { ContentLength: declaredLength } : {}),
          ContentType: contentType,
        }),
        { abortSignal: abortController.signal },
      );

      if (declaredLength !== null && actualBytes !== declaredLength) {
        throw new BadRequestException(
          `Streamed byte count (${actualBytes}) did not match Content-Length (${declaredLength})`,
        );
      }

      const sha256 = hash.digest('hex');
      const actualBig = BigInt(actualBytes);

      const saved = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${bucket.id}))`;

        const existingObj = await tx.storageObject.findUnique({
          where: { bucketId_objectKey: { bucketId: bucket.id, objectKey } },
        });
        const oldSize = existingObj && !existingObj.isFolderMarker ? existingObj.sizeBytes : 0n;
        const isNewFile = !existingObj || existingObj.isFolderMarker;

        const upserted = await tx.storageObject.upsert({
          where: { bucketId_objectKey: { bucketId: bucket.id, objectKey } },
          update: {
            sizeBytes: actualBig,
            contentType,
            etag: putRes.ETag?.replace(/"/g, '') ?? null,
            sha256,
            isFolderMarker: false,
            createdByUserId: userId,
          },
          create: {
            workspaceId,
            bucketId: bucket.id,
            objectKey,
            sizeBytes: actualBig,
            contentType,
            etag: putRes.ETag?.replace(/"/g, '') ?? null,
            sha256,
            isFolderMarker: false,
            createdByUserId: userId,
          },
        });

        const freshBucket = await tx.storageBucket.findUniqueOrThrow({
          where: { id: bucket.id },
        });
        const nextReserved =
          freshBucket.reservedBytes >= reserveBytes
            ? freshBucket.reservedBytes - reserveBytes
            : 0n;
        const nextUsed = freshBucket.usedBytes - oldSize + actualBig;

        await tx.storageBucket.update({
          where: { id: bucket.id },
          data: {
            reservedBytes: nextReserved,
            usedBytes: nextUsed < 0n ? 0n : nextUsed,
            ...(isNewFile ? { objectCount: { increment: 1 } } : {}),
          },
        });

        await tx.storageUploadReservation.update({
          where: { id: reservation.id },
          data: {
            status: 'COMMITTED',
            actualBytes: actualBig,
          },
        });

        await tx.usageEvent.create({
          data: {
            workspaceId,
            resourceId: resource.id,
            resourceType: 'OBJECT_STORAGE',
            eventType: 'OBJECT_UPLOADED',
            metadata: {
              bucketId: bucket.id,
              objectKey,
              bytes: actualBytes,
              bytesDelta: Number(actualBig - oldSize),
              sha256,
            },
          },
        });

        await this.audit.record(tx, {
          workspaceId,
          actorUserId: userId,
          action: 'storage.object_uploaded',
          targetType: 'storage_bucket',
          targetId: bucket.id,
          metadata: { objectKey, sizeBytes: actualBytes, sha256 },
        });

        return upserted;
      });

      return {
        id: saved.id,
        key: saved.objectKey,
        sizeBytes: Number(saved.sizeBytes),
        contentType: saved.contentType,
        etag: saved.etag,
        sha256: saved.sha256,
      };
    } catch (err) {
      // Conservative failure handling: release reservation only if object is confirmed absent or stream failed before commit
      await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${bucket.id}))`;
        const freshBucket = await tx.storageBucket.findUniqueOrThrow({
          where: { id: bucket.id },
        });
        const nextReserved =
          freshBucket.reservedBytes >= reserveBytes
            ? freshBucket.reservedBytes - reserveBytes
            : 0n;
        await tx.storageBucket.update({
          where: { id: bucket.id },
          data: { reservedBytes: nextReserved },
        });
        await tx.storageUploadReservation.update({
          where: { id: reservation.id },
          data: { status: 'ABORTED', actualBytes: BigInt(actualBytes) },
        });
      });
      throw this.mapUploadProviderError(err, bucket.id, objectKey);
    }
  }

  private mapUploadProviderError(err: unknown, bucketId: string, objectKey: string): never {
    if (err instanceof HttpException) {
      throw err;
    }
    const errObj = err as { name?: string; Code?: string; message?: string; $metadata?: { httpStatusCode?: number } };
    const code = errObj?.Code || errObj?.name || 'UnknownError';
    const statusCode = errObj?.$metadata?.httpStatusCode;
    this.logger.error(
      `Storage upload failed for bucket=${bucketId} key=${objectKey} code=${code} status=${statusCode ?? 'n/a'}: ${errObj?.message ?? String(err)}`,
    );
    const isCapacityOrBackend5xx =
      code === 'InternalError' ||
      code === 'ServiceUnavailable' ||
      code === 'InsufficientStorage' ||
      (typeof statusCode === 'number' && statusCode >= 500);
    if (isCapacityOrBackend5xx) {
      throw new ServiceUnavailableException({
        code: 'STORAGE_PLATFORM_CAPACITY_EXHAUSTED',
        message:
          'Object storage platform capacity is temporarily exhausted or unavailable. Your workspace quota was not charged. Please try again later or contact platform support.',
      });
    }
    throw new ServiceUnavailableException({
      code: 'STORAGE_SERVICE_UNAVAILABLE',
      message:
        'Object storage upload could not be completed due to a temporary service interruption. Your workspace quota reservation has been released.',
    });
  }

  async downloadObject(
    userId: string,
    workspaceId: string,
    bucketId: string,
    rawKey: unknown,
  ): Promise<{
    stream: Readable;
    contentType: string;
    contentLength: number;
    filename: string;
    etag: string | null;
  }> {
    await this.authz.requireMembership(userId, workspaceId);
    const objectKey = validateObjectKey(rawKey, false);
    const { bucket, resource } = await this.resolveAuthorizedBucket(workspaceId, bucketId);
    if (!bucket || resource.status !== 'READY') {
      throw new ConflictException(`Bucket is not ready (status: ${resource.status})`);
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const obj = await prisma.storageObject.findUnique({
      where: { bucketId_objectKey: { bucketId: bucket.id, objectKey } },
    });
    if (!obj || obj.isFolderMarker) {
      throw new NotFoundException('Object not found');
    }

    const s3 = this.s3ClientFactory();
    const getRes = await s3.send(
      new GetObjectCommand({
        Bucket: bucket.physicalBucket,
        Key: objectKey,
      }),
    );

    if (!getRes.Body) {
      throw new NotFoundException('Object body unavailable');
    }

    const bodyStream =
      getRes.Body instanceof Readable
        ? getRes.Body
        : Readable.from(getRes.Body as AsyncIterable<Uint8Array>);

    return {
      stream: bodyStream,
      contentType: obj.contentType || 'application/octet-stream',
      contentLength: Number(obj.sizeBytes),
      filename: sanitizeDownloadFilename(objectKey),
      etag: obj.etag,
    };
  }

  async deleteObject(
    userId: string,
    workspaceId: string,
    bucketId: string,
    rawKey: unknown,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const objectKey = validateObjectKey(rawKey, true);
    const { bucket, resource } = await this.resolveAuthorizedBucket(workspaceId, bucketId);
    if (!bucket || resource.status !== 'READY') {
      throw new ConflictException(`Bucket is not ready (status: ${resource.status})`);
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const existing = await prisma.storageObject.findUnique({
      where: { bucketId_objectKey: { bucketId: bucket.id, objectKey } },
    });
    if (!existing) {
      throw new NotFoundException('Object not found');
    }

    const s3 = this.s3ClientFactory();
    await s3.send(new DeleteObjectCommand({ Bucket: bucket.physicalBucket, Key: objectKey }));

    // Confirm absence in SeaweedFS before decrementing accounting
    try {
      await s3.send(
        new HeadObjectCommand({
          Bucket: bucket.physicalBucket,
          Key: objectKey,
        }),
      );
      throw new ConflictException('Provider did not confirm object deletion');
    } catch (err) {
      const code = (err as { $metadata?: { httpStatusCode?: number }; name?: string })
        ?.$metadata?.httpStatusCode;
      const name = (err as { name?: string })?.name;
      if (code !== 404 && name !== 'NotFound' && name !== 'NoSuchKey') {
        if (err instanceof ConflictException) throw err;
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${bucket.id}))`;

      const deleted = await tx.storageObject.deleteMany({
        where: { id: existing.id },
      });

      if (deleted.count > 0 && !existing.isFolderMarker) {
        const freshBucket = await tx.storageBucket.findUniqueOrThrow({
          where: { id: bucket.id },
        });
        const nextUsed =
          freshBucket.usedBytes >= existing.sizeBytes
            ? freshBucket.usedBytes - existing.sizeBytes
            : 0n;

        await tx.storageBucket.update({
          where: { id: bucket.id },
          data: {
            usedBytes: nextUsed,
            objectCount: Math.max(0, freshBucket.objectCount - 1),
          },
        });

        await tx.usageEvent.create({
          data: {
            workspaceId,
            resourceId: resource.id,
            resourceType: 'OBJECT_STORAGE',
            eventType: 'OBJECT_DELETED',
            metadata: {
              bucketId: bucket.id,
              objectKey,
              bytesReleased: Number(existing.sizeBytes),
            },
          },
        });
      }

      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'storage.object_deleted',
        targetType: 'storage_bucket',
        targetId: bucket.id,
        metadata: { objectKey, sizeBytes: Number(existing.sizeBytes) },
      });
    });

    return { deleted: true, key: objectKey };
  }

  async deleteBucket(
    userId: string,
    workspaceId: string,
    bucketId: string,
    idempotencyKey?: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { bucket, resource } = await this.resolveAuthorizedBucket(workspaceId, bucketId);

    if (bucket) {
      const prisma = await this.databaseService.getVerifiedClient();
      const nonFolderCount = await prisma.storageObject.count({
        where: { bucketId: bucket.id, isFolderMarker: false },
      });
      if (nonFolderCount > 0 || bucket.objectCount > 0) {
        throw new ConflictException(
          'Cannot delete non-empty bucket. Delete all objects before requesting bucket deletion.',
        );
      }

      // Verify SeaweedFS physical bucket is empty
      const s3 = this.s3ClientFactory();
      const listed = await s3.send(
        new ListObjectsV2Command({ Bucket: bucket.physicalBucket, MaxKeys: 1 }),
      );
      if ((listed.Contents?.length ?? 0) > 0) {
        throw new ConflictException(
          'Cannot delete non-empty bucket. Delete all objects first.',
        );
      }
    }

    return this.resourcesService.deleteResource(
      userId,
      workspaceId,
      resource.id,
      idempotencyKey,
    );
  }

  async reconcileBucket(userId: string, workspaceId: string, bucketId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { bucket, resource } = await this.resolveAuthorizedBucket(workspaceId, bucketId);
    if (!bucket || resource.status !== 'READY') {
      throw new ConflictException(`Bucket is not ready (status: ${resource.status})`);
    }

    const s3 = this.s3ClientFactory();
    let continuationToken: string | undefined;
    const providerObjects = new Map<string, { size: bigint; etag: string | null }>();
    let pages = 0;

    do {
      const res = await s3.send(
        new ListObjectsV2Command({
          Bucket: bucket.physicalBucket,
          MaxKeys: 500,
          ContinuationToken: continuationToken,
        }),
      );
      for (const item of res.Contents ?? []) {
        if (item.Key) {
          providerObjects.set(item.Key, {
            size: BigInt(item.Size ?? 0),
            etag: item.ETag?.replace(/"/g, '') ?? null,
          });
        }
      }
      continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
      pages++;
    } while (continuationToken && pages < 20);

    const prisma = await this.databaseService.getVerifiedClient();
    const result = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${bucket.id}))`;

      await tx.storageUploadReservation.updateMany({
        where: { bucketId: bucket.id, status: 'PENDING', expiresAt: { lt: new Date() } },
        data: { status: 'ABORTED' },
      });

      let totalBytes = 0n;
      let count = 0;
      for (const [key, meta] of providerObjects.entries()) {
        const isFolder = key.endsWith('/') && meta.size === 0n;
        if (!isFolder) {
          totalBytes += meta.size;
          count++;
        }
        await tx.storageObject.upsert({
          where: { bucketId_objectKey: { bucketId: bucket.id, objectKey: key } },
          update: {
            sizeBytes: meta.size,
            etag: meta.etag,
            isFolderMarker: isFolder,
          },
          create: {
            workspaceId,
            bucketId: bucket.id,
            objectKey: key,
            sizeBytes: meta.size,
            contentType: isFolder ? 'application/x-directory' : 'application/octet-stream',
            etag: meta.etag,
            isFolderMarker: isFolder,
          },
        });
      }

      // Remove stale DB records no longer present in SeaweedFS
      await tx.storageObject.deleteMany({
        where: {
          bucketId: bucket.id,
          objectKey: { notIn: Array.from(providerObjects.keys()) },
        },
      });

      const updated = await tx.storageBucket.update({
        where: { id: bucket.id },
        data: {
          usedBytes: totalBytes,
          objectCount: count,
          lastReconciledAt: new Date(),
        },
      });

      return updated;
    });

    return {
      bucketId: result.id,
      usedBytes: Number(result.usedBytes),
      objectCount: result.objectCount,
      lastReconciledAt: result.lastReconciledAt,
    };
  }

  // ==================== STAGE D1: CAPABILITIES, PRESIGNED URLS, METADATA & MULTIPART ====================

  private getPresignSecret(): string {
    const secret = process.env.STORAGE_PRESIGN_SECRET || process.env.BETTER_AUTH_SECRET;
    if (!secret || secret.trim().length < 32) throw new ServiceUnavailableException('Storage link signing is unavailable.');
    return secret;
  }

  private getMultipartDir(uploadId: string): string {
    const base = path.resolve(process.env.DEVCLOUD_DATA_ROOT || process.cwd(), '.tmp-multipart');
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(uploadId)) throw new BadRequestException('Invalid multipart upload ID.');
    return path.join(base, uploadId);
  }

  getCapabilities() {
    return {
      provider: 'SEAWEEDFS',
      directS3CredentialsEnabled: false,
      directS3Reason:
        'Direct S3 credentials remain disabled in local preview so all object writes route through API quota enforcement.',
      presignedDownloadEnabled: true,
      presignedUploadEnabled: false,
      multipartControlPlaneEnabled: true,
      maxUploadBytes: getMaxUploadBytes(),
    };
  }

  async getObjectMetadata(
    userId: string,
    workspaceId: string,
    bucketId: string,
    rawKey?: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER', 'VIEWER']);
    const key = validateObjectKey(rawKey);
    const prisma = await this.databaseService.getVerifiedClient();
    const bucket = await prisma.storageBucket.findFirst({
      where: { workspaceId, OR: [{ id: bucketId }, { resourceId: bucketId }] },
    });
    if (!bucket) throw new NotFoundException('Storage bucket not found.');
    const obj = await prisma.storageObject.findUnique({
      where: { bucketId_objectKey: { bucketId: bucket.id, objectKey: key } },
    });
    if (!obj) throw new NotFoundException('Object not found.');
    return {
      id: obj.id,
      bucketId: obj.bucketId,
      objectKey: obj.objectKey,
      sizeBytes: Number(obj.sizeBytes),
      contentType: obj.contentType,
      etag: obj.etag,
      sha256: obj.sha256,
      createdAt: obj.createdAt,
      updatedAt: obj.updatedAt,
    };
  }

  async createPresignedDownload(
    userId: string,
    workspaceId: string,
    bucketId: string,
    rawKey?: string,
    expiresInSeconds = 300,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER', 'VIEWER']);
    const key = validateObjectKey(rawKey);
    const prisma = await this.databaseService.getVerifiedClient();
    const bucket = await prisma.storageBucket.findFirst({
      where: { workspaceId, OR: [{ id: bucketId }, { resourceId: bucketId }], ...publicDownloadBucketFilter },
    });
    if (!bucket) throw new NotFoundException('Storage bucket not found.');
    const obj = await prisma.storageObject.findUnique({
      where: { bucketId_objectKey: { bucketId: bucket.id, objectKey: key } },
    });
    if (!obj) throw new NotFoundException('Object not found.');

    const ttl = Math.min(900, Math.max(60, Math.trunc(expiresInSeconds || 300)));
    if (obj.isFolderMarker || !obj.etag) {
      throw new ConflictException('This object does not have a downloadable version.');
    }
    const exp = Math.floor(Date.now() / 1000) + ttl;
    const payload = Buffer.from(
      JSON.stringify({ w: workspaceId, b: bucket.id, k: key, objectId: obj.id, etag: obj.etag, exp }),
      'utf8',
    ).toString('base64url');
    const sig = createHmac('sha256', this.getPresignSecret()).update(payload).digest('base64url');
    const token = `${payload}.${sig}`;

    return {
      url: `/api/v1/storage/presigned-download?token=${token}`,
      expiresAt: new Date(exp * 1000).toISOString(),
      expiresInSeconds: ttl,
      warning:
        'Presigned download URLs expire when the object changes or the time limit is reached.',
    };
  }

  async downloadObjectViaPresignedToken(token: string) {
    if (typeof token !== 'string' || token.length > 8192) {
      throw new BadRequestException('Invalid presigned token.');
    }
    const parts = token.split('.');
    if (parts.length !== 2) throw new BadRequestException('Invalid presigned token.');
    const [payloadB64, sigB64] = parts as [string, string];
    const expectedSig = createHmac('sha256', this.getPresignSecret())
      .update(payloadB64)
      .digest('base64url');
    const a = Buffer.from(sigB64, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new BadRequestException('Invalid presigned signature.');
    }

    let parsed: { w: string; b: string; k: string; objectId?: string; etag?: string; exp: number };
    try {
      parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    } catch {
      throw new BadRequestException('Malformed presigned payload.');
    }
    if (!parsed.exp || parsed.exp <= Math.floor(Date.now() / 1000)) {
      throw new BadRequestException('Presigned download URL has expired.');
    }
    if (!parsed.objectId || !parsed.etag) {
      throw new BadRequestException('Issue a new presigned download URL for this object.');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const bucket = await prisma.storageBucket.findFirst({
      where: { id: parsed.b, workspaceId: parsed.w, ...publicDownloadBucketFilter },
    });
    if (!bucket) throw new NotFoundException('Storage bucket not found.');
    const obj = await prisma.storageObject.findUnique({
      where: { bucketId_objectKey: { bucketId: bucket.id, objectKey: parsed.k } },
    });
    if (!obj || obj.isFolderMarker || obj.id !== parsed.objectId || obj.etag !== parsed.etag) {
      throw new NotFoundException('The shared object version is unavailable.');
    }

    const s3 = this.s3ClientFactory();
    const resp = await s3.send(new GetObjectCommand({
      Bucket: bucket.physicalBucket,
      Key: parsed.k,
      IfMatch: `"${parsed.etag.replace(/^"|"$/g, '')}"`,
    }));
    if (resp.ETag?.replace(/^"|"$/g, '') !== parsed.etag.replace(/^"|"$/g, '')) {
      (resp.Body as Readable | undefined)?.destroy();
      throw new NotFoundException('The shared object version is unavailable.');
    }
    return {
      stream: resp.Body as Readable,
      contentType: obj.contentType || 'application/octet-stream',
      contentLength: Number(obj.sizeBytes),
      filename: sanitizeDownloadFilename(parsed.k),
      etag: obj.etag ?? undefined,
    };
  }

  async listMultipartUploads(userId: string, workspaceId: string, bucketId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER', 'VIEWER']);
    const prisma = await this.databaseService.getVerifiedClient();
    const rows = await prisma.storageMultipartUpload.findMany({
      where: { workspaceId, bucketId },
      orderBy: { createdAt: 'desc' },
      take: 25,
    });
    return rows.map((r) => ({
      id: r.id,
      objectKey: r.objectKey,
      contentType: r.contentType,
      uploadedBytes: Number(r.uploadedBytes),
      partCount: r.partCount,
      status: r.status,
      expiresAt: r.expiresAt,
      createdAt: r.createdAt,
    }));
  }

  async initMultipartUpload(
    userId: string,
    workspaceId: string,
    bucketId: string,
    body: { key?: string; contentType?: string; totalSizeBytes?: number },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const key = validateObjectKey(body.key);
    const maxBytes = getMaxUploadBytes();
    if (body.totalSizeBytes !== undefined && (!Number.isSafeInteger(body.totalSizeBytes) || body.totalSizeBytes < 0)) {
      throw new BadRequestException('totalSizeBytes must be a non-negative integer.');
    }
    if (body.totalSizeBytes !== undefined && body.totalSizeBytes > maxBytes) {
      throw new PayloadTooLargeException(`Upload exceeds maximum ${maxBytes} bytes limit.`);
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const bucket = await prisma.storageBucket.findFirst({
      where: { workspaceId, OR: [{ id: bucketId }, { resourceId: bucketId }] },
    });
    if (!bucket) throw new NotFoundException('Storage bucket not found.');
    const available = bucket.allocatedBytes - bucket.usedBytes - bucket.reservedBytes;
    if (body.totalSizeBytes !== undefined && BigInt(body.totalSizeBytes) > available) {
      throw new ConflictException('Insufficient bucket storage quota for multipart upload.');
    }

    const now = new Date();
    const { upload, expired } = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'multipart:' + workspaceId}))`;
      const candidates = await tx.storageMultipartUpload.findMany({
        where: { workspaceId, status: 'IN_PROGRESS', expiresAt: { lte: now } }, select: { id: true }, take: 50,
      });
      const expired: string[] = [];
      for (const candidate of candidates) {
        const changed = await tx.storageMultipartUpload.updateMany({
          where: { id: candidate.id, workspaceId, status: 'IN_PROGRESS', expiresAt: { lte: now } },
          data: { status: 'ABORTED' },
        });
        if (changed.count === 1) expired.push(candidate.id);
      }
      const open = await tx.storageMultipartUpload.count({
        where: { workspaceId, status: { in: ['IN_PROGRESS', 'WRITING', 'FINALIZING'] } },
      });
      if (open >= 8) throw new ConflictException('Workspace has reached the multipart upload limit.');
      const created = await tx.storageMultipartUpload.create({
        data: {
          workspaceId,
          bucketId: bucket.id,
          objectKey: key,
          contentType: body.contentType || 'application/octet-stream',
          totalSizeBytes: body.totalSizeBytes !== undefined ? BigInt(body.totalSizeBytes) : null,
          expiresAt: new Date(Date.now() + 30 * 60_000),
          createdByUserId: userId,
        },
      });
      return { upload: created, expired };
    });
    for (const id of expired) await fs.rm(this.getMultipartDir(id), { recursive: true, force: true }).catch(() => undefined);
    await fs.mkdir(this.getMultipartDir(upload.id), { recursive: true });
    return {
      uploadId: upload.id,
      objectKey: upload.objectKey,
      expiresAt: upload.expiresAt,
      maxUploadBytes: maxBytes,
    };
  }

  async uploadMultipartPart(
    userId: string,
    workspaceId: string,
    bucketId: string,
    uploadId: string,
    partNumber: number,
    stream: Readable,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > 100) {
      throw new BadRequestException('partNumber must be an integer between 1 and 100.');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const upload = await prisma.storageMultipartUpload.findFirst({
      where: {
        id: uploadId,
        workspaceId,
        bucket: { OR: [{ id: bucketId }, { resourceId: bucketId }] },
      },
    });
    if (!upload || upload.status !== 'IN_PROGRESS' || upload.expiresAt <= new Date()) {
      throw new BadRequestException('Multipart upload session is invalid or expired.');
    }

    const dir = this.getMultipartDir(upload.id);
    const claimed = await prisma.storageMultipartUpload.updateMany({
      where: { id: upload.id, status: 'IN_PROGRESS', updatedAt: upload.updatedAt, expiresAt: { gt: new Date() } },
      data: { status: 'WRITING' },
    });
    if (claimed.count !== 1) throw new ConflictException('Multipart upload changed. Retry the part.');
    try {
      const chunks: Buffer[] = [];
      let partBytes = 0;
      const maxBytes = getMaxUploadBytes();
      for await (const chunk of stream) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        partBytes += buf.length;
        if (Number(upload.uploadedBytes) + partBytes > maxBytes) {
          throw new PayloadTooLargeException(`Multipart upload exceeds ${maxBytes} bytes limit.`);
        }
        chunks.push(buf);
      }
      const data = Buffer.concat(chunks);
      const parts = Array.isArray(upload.partsJson) ? [...(upload.partsJson as Array<{ partNumber: number; sizeBytes: number }>)] : [];
      const filtered = parts.filter((part) => part.partNumber !== partNumber);
      filtered.push({ partNumber, sizeBytes: data.length });
      filtered.sort((a, b) => a.partNumber - b.partNumber);
      const totalUploaded = filtered.reduce((sum, part) => sum + part.sizeBytes, 0);
      if (upload.totalSizeBytes !== null && BigInt(totalUploaded) > upload.totalSizeBytes) {
        throw new PayloadTooLargeException('Uploaded parts exceed the declared object size.');
      }
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, `part-${partNumber}.bin`), data);
      await prisma.storageMultipartUpload.update({
        where: { id: upload.id },
        data: { status: 'IN_PROGRESS', uploadedBytes: BigInt(totalUploaded), partCount: filtered.length, partsJson: filtered as never },
      });
      return { uploadId: upload.id, partNumber, sizeBytes: data.length, uploadedBytes: totalUploaded };
    } catch (error) {
      await prisma.storageMultipartUpload.updateMany({ where: { id: upload.id, status: 'WRITING' }, data: { status: 'IN_PROGRESS' } });
      throw error;
    }
  }

  async completeMultipartUpload(
    userId: string,
    workspaceId: string,
    bucketId: string,
    uploadId: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const prisma = await this.databaseService.getVerifiedClient();
    const upload = await prisma.storageMultipartUpload.findFirst({
      where: {
        id: uploadId,
        workspaceId,
        bucket: { OR: [{ id: bucketId }, { resourceId: bucketId }] },
      },
    });
    if (!upload || upload.status !== 'IN_PROGRESS' || upload.expiresAt <= new Date()) {
      throw new BadRequestException('Multipart upload is not in progress.');
    }
    const parts = Array.isArray(upload.partsJson) ? (upload.partsJson as Array<{ partNumber: number }>) : [];
    if (!parts.length) throw new BadRequestException('No parts uploaded.');
    if (upload.totalSizeBytes !== null && upload.uploadedBytes !== upload.totalSizeBytes) {
      throw new BadRequestException('Uploaded parts do not match the declared object size.');
    }

    const claimed = await prisma.storageMultipartUpload.updateMany({
      where: { id: upload.id, status: 'IN_PROGRESS', updatedAt: upload.updatedAt, expiresAt: { gt: new Date() } },
      data: { status: 'FINALIZING' },
    });
    if (claimed.count !== 1) throw new ConflictException('Multipart upload changed. Retry completion.');
    const dir = this.getMultipartDir(upload.id);
    async function* streamParts() {
      for (const part of [...parts].sort((a, b) => a.partNumber - b.partNumber)) {
        yield* createReadStream(path.join(dir, `part-${part.partNumber}.bin`));
      }
    }
    let result: Awaited<ReturnType<StorageService['uploadObjectStream']>>;
    try {
      result = await this.uploadObjectStream(userId, workspaceId, upload.bucketId, upload.objectKey, Readable.from(streamParts()), {
        contentLengthHeader: upload.uploadedBytes.toString(), contentType: upload.contentType,
      });
    } catch (error) {
      await prisma.storageMultipartUpload.updateMany({
        where: { id: upload.id, status: 'FINALIZING' }, data: { status: 'IN_PROGRESS' },
      });
      throw error;
    }
    await prisma.storageMultipartUpload.update({ where: { id: upload.id }, data: { status: 'COMPLETED' } });
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    return { objectKey: result.key, sizeBytes: result.sizeBytes, sha256: result.sha256, etag: result.etag };
  }

  async abortMultipartUpload(
    userId: string,
    workspaceId: string,
    bucketId: string,
    uploadId: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const prisma = await this.databaseService.getVerifiedClient();
    const aborted = await prisma.storageMultipartUpload.updateMany({
      where: {
        id: uploadId, workspaceId, status: 'IN_PROGRESS',
        bucket: { OR: [{ id: bucketId }, { resourceId: bucketId }] },
      },
      data: { status: 'ABORTED' },
    });
    if (aborted.count !== 1) throw new NotFoundException('Multipart upload not found or is not in progress.');
    await fs.rm(this.getMultipartDir(uploadId), { recursive: true, force: true }).catch(() => undefined);
    return { aborted: true, uploadId };
  }
}
