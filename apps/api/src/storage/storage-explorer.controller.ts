import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Writable } from 'stream';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { StorageExplorerService } from './storage-explorer.service';

interface PreviewResponse extends Writable {
  setHeader(name: string, value: string): void;
  send(body: Buffer): void;
}

@Controller('workspaces/:workspaceId/storage/buckets/:bucketId')
@UseGuards(AuthGuard)
export class StorageExplorerController {
  constructor(private readonly explorerService: StorageExplorerService) {}

  @Get('explorer/objects')
  async listObjectsEnhanced(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('bucketId') bucketId: string,
    @Query('prefix') prefix?: string,
    @Query('search') search?: string,
    @Query('sortBy') sortBy?: 'name' | 'size' | 'updatedAt',
    @Query('sortDir') sortDir?: 'asc' | 'desc',
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    return this.explorerService.listObjectsEnhanced(
      req.authSession!.user.id,
      workspaceId,
      bucketId,
      {
        prefix,
        search,
        sortBy,
        sortDir,
        cursor,
        limit: limit ? Number(limit) : undefined,
      },
    );
  }

  @Get('explorer/preview')
  async previewObject(
    @Req() req: AuthenticatedRequest,
    @Res() res: PreviewResponse,
    @Param('workspaceId') workspaceId: string,
    @Param('bucketId') bucketId: string,
    @Query('key') key?: string,
    @Query('variant') variant?: string,
  ) {
    const result = await this.explorerService.previewObject(
      req.authSession!.user.id,
      workspaceId,
      bucketId,
      key,
      variant,
    );
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Content-Length', String(result.buffer.length));
    res.setHeader('Content-Disposition', `inline; filename="${result.filename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; img-src 'self'; style-src 'none'; script-src 'none'",
    );
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Preview-Truncated', result.truncated ? 'true' : 'false');
    res.send(result.buffer);
  }

  @Patch('explorer/metadata')
  async updateMetadata(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('bucketId') bucketId: string,
    @Body() body: { key?: unknown; customMetadata?: unknown },
  ) {
    return this.explorerService.updateObjectMetadata(
      req.authSession!.user.id,
      workspaceId,
      bucketId,
      body?.key,
      body?.customMetadata,
    );
  }

  @Post('explorer/copy')
  @HttpCode(HttpStatus.OK)
  async copyObject(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('bucketId') bucketId: string,
    @Body()
    body: {
      sourceKey?: string;
      destinationKey?: string;
      destinationBucketId?: string;
      overwrite?: boolean;
    },
  ) {
    return this.explorerService.copyOrMoveObject(req.authSession!.user.id, workspaceId, bucketId, {
      operation: 'COPY',
      sourceKey: body?.sourceKey ?? '',
      destinationKey: body?.destinationKey ?? '',
      destinationBucketId: body?.destinationBucketId,
      overwrite: Boolean(body?.overwrite),
    });
  }

  @Post('explorer/move')
  @HttpCode(HttpStatus.OK)
  async moveObject(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('bucketId') bucketId: string,
    @Body()
    body: {
      sourceKey?: string;
      destinationKey?: string;
      destinationBucketId?: string;
      overwrite?: boolean;
    },
  ) {
    return this.explorerService.copyOrMoveObject(req.authSession!.user.id, workspaceId, bucketId, {
      operation: 'MOVE',
      sourceKey: body?.sourceKey ?? '',
      destinationKey: body?.destinationKey ?? '',
      destinationBucketId: body?.destinationBucketId,
      overwrite: Boolean(body?.overwrite),
    });
  }

  @Post('explorer/delete-batch')
  @HttpCode(HttpStatus.OK)
  async deleteBatch(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('bucketId') bucketId: string,
    @Body() body: { keys?: unknown; confirmDelete?: boolean },
  ) {
    return this.explorerService.deleteObjectsBatch(
      req.authSession!.user.id,
      workspaceId,
      bucketId,
      body?.keys,
      Boolean(body?.confirmDelete),
    );
  }

  @Get('explorer/analytics')
  async getAnalytics(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('bucketId') bucketId: string,
  ) {
    return this.explorerService.getBucketAnalytics(
      req.authSession!.user.id,
      workspaceId,
      bucketId,
    );
  }

  @Get('shares')
  async listShares(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('bucketId') bucketId: string,
  ) {
    return this.explorerService.listShareLinks(req.authSession!.user.id, workspaceId, bucketId);
  }

  @Post('shares')
  async createShare(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('bucketId') bucketId: string,
    @Body() body: { key?: unknown; expiresInSeconds?: unknown; label?: unknown },
  ) {
    return this.explorerService.createShareLink(
      req.authSession!.user.id,
      workspaceId,
      bucketId,
      body,
    );
  }

  @Post('shares/:shareId/revoke')
  @HttpCode(HttpStatus.OK)
  async revokeShare(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('bucketId') bucketId: string,
    @Param('shareId') shareId: string,
  ) {
    return this.explorerService.revokeShareLink(
      req.authSession!.user.id,
      workspaceId,
      bucketId,
      shareId,
    );
  }
}
