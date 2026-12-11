import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Readable, Writable } from 'stream';
import { pipeline } from 'node:stream/promises';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { StorageExplorerService } from './storage-explorer.service';
import { StorageService } from './storage.service';

interface DownloadResponse extends Writable {
  setHeader(name: string, value: string): void;
}

async function sendDownload(stream: Readable, response: DownloadResponse) {
  try {
    await pipeline(stream, response);
  } catch {
    // The pipeline normally closes the streams on error or client disconnect.
    if (!response.destroyed) response.destroy();
  }
}

@Controller('storage')
export class StoragePresignedController {
  constructor(
    private readonly storageService: StorageService,
    private readonly explorerService: StorageExplorerService,
  ) {}

  @Get('presigned-download')
  async downloadPresigned(@Query('token') token: string, @Res() res: DownloadResponse) {
    const result = await this.storageService.downloadObjectViaPresignedToken(token ?? '');
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Content-Length', String(result.contentLength));
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    if (result.etag) res.setHeader('ETag', result.etag);
    await sendDownload(result.stream, res);
  }

  @Get('share/:token')
  async downloadManagedShare(@Param('token') token: string, @Res() res: DownloadResponse, @Query('variant') variant?: string) {
    const result = await this.explorerService.downloadViaManagedShareToken(token ?? '', variant);
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Content-Length', String(result.contentLength));
    res.setHeader('Content-Disposition', `${variant ? 'inline' : 'attachment'}; filename="${result.filename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    if (result.etag) res.setHeader('ETag', result.etag);
    await sendDownload(result.stream, res);
  }
}

@Controller('workspaces/:workspaceId/storage')
@UseGuards(AuthGuard)
export class StorageCapabilitiesController {
  constructor(private readonly storageService: StorageService) {}

  @Get('capabilities')
  getCapabilities() {
    return this.storageService.getCapabilities();
  }
}

@Controller('workspaces/:workspaceId/storage/buckets')
@UseGuards(AuthGuard)
export class StorageController {
  constructor(private readonly storageService: StorageService) {}

  @Get()
  async listBuckets(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
  ) {
    return this.storageService.listBuckets(req.authSession!.user.id, workspaceId);
  }

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  async createBucket(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Body()
    body: {
      projectId?: unknown;
      environmentId?: unknown;
      name?: unknown;
      slug?: unknown;
      storageMb?: unknown;
      provider?: unknown;
    },
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.storageService.createBucket(
      req.authSession!.user.id,
      workspaceId,
      body,
      idempotencyKey?.trim() || undefined,
    );
  }

  @Get(':bucketId')
  async getBucket(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('bucketId') bucketId: string,
  ) {
    return this.storageService.getBucket(req.authSession!.user.id, workspaceId, bucketId);
  }

  @Delete(':bucketId')
  @HttpCode(HttpStatus.ACCEPTED)
  async deleteBucket(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('bucketId') bucketId: string,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.storageService.deleteBucket(
      req.authSession!.user.id,
      workspaceId,
      bucketId,
      idempotencyKey?.trim() || undefined,
    );
  }

  @Get(':bucketId/usage')
  async getBucketUsage(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('bucketId') bucketId: string,
  ) {
    return this.storageService.getBucketUsage(req.authSession!.user.id, workspaceId, bucketId);
  }

  @Post(':bucketId/reconcile')
  async reconcileBucket(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('bucketId') bucketId: string,
  ) {
    return this.storageService.reconcileBucket(req.authSession!.user.id, workspaceId, bucketId);
  }

  @Get(':bucketId/objects')
  async listObjects(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('bucketId') bucketId: string,
    @Query('prefix') prefix?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    return this.storageService.listObjects(req.authSession!.user.id, workspaceId, bucketId, {
      prefix,
      cursor,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Post(':bucketId/folders')
  async createFolder(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('bucketId') bucketId: string,
    @Body() body: { prefix?: unknown },
  ) {
    return this.storageService.createFolder(
      req.authSession!.user.id,
      workspaceId,
      bucketId,
      body.prefix,
    );
  }

  @Post(':bucketId/objects/upload')
  async uploadObject(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('bucketId') bucketId: string,
    @Query('key') key?: string,
  ) {
    const contentLengthHeader =
      typeof req.headers['content-length'] === 'string'
        ? req.headers['content-length']
        : undefined;
    const contentType =
      (typeof req.headers['x-file-content-type'] === 'string'
        ? req.headers['x-file-content-type']
        : undefined) ||
      (typeof req.headers['content-type'] === 'string'
        ? req.headers['content-type']
        : undefined);

    return this.storageService.uploadObjectStream(
      req.authSession!.user.id,
      workspaceId,
      bucketId,
      key,
      req,
      { contentLengthHeader, contentType },
    );
  }

  @Get(':bucketId/objects/download')
  async downloadObject(
    @Req() req: AuthenticatedRequest,
    @Res() res: DownloadResponse,
    @Param('workspaceId') workspaceId: string,
    @Param('bucketId') bucketId: string,
    @Query('key') key?: string,
  ) {
    const result = await this.storageService.downloadObject(
      req.authSession!.user.id,
      workspaceId,
      bucketId,
      key,
    );

    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Content-Length', String(result.contentLength));
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    if (result.etag) {
      res.setHeader('ETag', result.etag);
    }

    await sendDownload(result.stream, res);
  }

  @Delete(':bucketId/objects')
  async deleteObject(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('bucketId') bucketId: string,
    @Query('key') key?: string,
  ) {
    return this.storageService.deleteObject(
      req.authSession!.user.id,
      workspaceId,
      bucketId,
      key,
    );
  }

  @Get(':bucketId/objects/metadata')
  async getObjectMetadata(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('bucketId') bucketId: string,
    @Query('key') key?: string,
  ) {
    return this.storageService.getObjectMetadata(req.authSession!.user.id, workspaceId, bucketId, key);
  }

  @Post(':bucketId/objects/presign-download')
  async presignDownload(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('bucketId') bucketId: string,
    @Body() body: { key?: string; expiresInSeconds?: number },
  ) {
    return this.storageService.createPresignedDownload(
      req.authSession!.user.id,
      workspaceId,
      bucketId,
      body.key,
      body.expiresInSeconds,
    );
  }

  @Get(':bucketId/multipart')
  async listMultipart(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('bucketId') bucketId: string,
  ) {
    return this.storageService.listMultipartUploads(req.authSession!.user.id, workspaceId, bucketId);
  }

  @Post(':bucketId/multipart/init')
  async initMultipart(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('bucketId') bucketId: string,
    @Body() body: { key?: string; contentType?: string; totalSizeBytes?: number },
  ) {
    return this.storageService.initMultipartUpload(
      req.authSession!.user.id,
      workspaceId,
      bucketId,
      body,
    );
  }

  @Post(':bucketId/multipart/:uploadId/part')
  async uploadPart(
    @Req() req: AuthenticatedRequest & Readable,
    @Param('workspaceId') workspaceId: string,
    @Param('bucketId') bucketId: string,
    @Param('uploadId') uploadId: string,
    @Query('partNumber') partNumber?: string,
  ) {
    return this.storageService.uploadMultipartPart(
      req.authSession!.user.id,
      workspaceId,
      bucketId,
      uploadId,
      Number(partNumber),
      req,
    );
  }

  @Post(':bucketId/multipart/:uploadId/complete')
  async completeMultipart(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('bucketId') bucketId: string,
    @Param('uploadId') uploadId: string,
  ) {
    return this.storageService.completeMultipartUpload(
      req.authSession!.user.id,
      workspaceId,
      bucketId,
      uploadId,
    );
  }

  @Post(':bucketId/multipart/:uploadId/abort')
  async abortMultipart(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('bucketId') bucketId: string,
    @Param('uploadId') uploadId: string,
  ) {
    return this.storageService.abortMultipartUpload(
      req.authSession!.user.id,
      workspaceId,
      bucketId,
      uploadId,
    );
  }
}
