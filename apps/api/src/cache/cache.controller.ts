import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { CacheService } from './cache.service';

@Controller('workspaces/:workspaceId/caches')
@UseGuards(AuthGuard)
export class CacheController {
  constructor(private readonly cacheService: CacheService) {}

  @Get()
  listCaches(@Req() req: AuthenticatedRequest, @Param('workspaceId') workspaceId: string) {
    return this.cacheService.listCaches(req.authSession!.user.id, workspaceId);
  }

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  createCache(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Body() body: { projectId?: unknown; environmentId?: unknown; name?: unknown; memoryMb?: unknown },
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.cacheService.createCache(
      req.authSession!.user.id,
      workspaceId,
      body,
      idempotencyKey?.trim() || undefined,
    );
  }

  @Get(':cacheId')
  getCache(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('cacheId') cacheId: string,
  ) {
    return this.cacheService.getCache(req.authSession!.user.id, workspaceId, cacheId);
  }

  @Patch(':cacheId')
  updateConfig(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('cacheId') cacheId: string,
    @Body() body: { defaultTtlSeconds?: unknown; maxKeys?: unknown; evictionPolicy?: unknown },
  ) {
    return this.cacheService.updateConfig(req.authSession!.user.id, workspaceId, cacheId, body);
  }

  @Get(':cacheId/keys')
  listKeys(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('cacheId') cacheId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('prefix') prefix?: string,
  ) {
    return this.cacheService.listKeys(req.authSession!.user.id, workspaceId, cacheId, {
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
      prefix,
    });
  }

  @Get(':cacheId/entries')
  getEntry(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('cacheId') cacheId: string,
    @Query('key') key = '',
  ) {
    return this.cacheService.getEntry(req.authSession!.user.id, workspaceId, cacheId, key);
  }

  @Put(':cacheId/entries')
  setEntry(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('cacheId') cacheId: string,
    @Body() body: { key?: unknown; value?: unknown; ttlSeconds?: unknown },
  ) {
    return this.cacheService.setEntry(req.authSession!.user.id, workspaceId, cacheId, body);
  }

  @Delete(':cacheId/entries')
  deleteEntry(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('cacheId') cacheId: string,
    @Query('key') key = '',
  ) {
    return this.cacheService.deleteEntry(req.authSession!.user.id, workspaceId, cacheId, key);
  }

  @Get(':cacheId/entries/exists')
  existsEntry(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('cacheId') cacheId: string,
    @Query('key') key = '',
  ) {
    return this.cacheService.existsEntry(req.authSession!.user.id, workspaceId, cacheId, key);
  }

  @Get(':cacheId/entries/ttl')
  getTtl(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('cacheId') cacheId: string,
    @Query('key') key = '',
  ) {
    return this.cacheService.getTtl(req.authSession!.user.id, workspaceId, cacheId, key);
  }

  @Post(':cacheId/entries/expire')
  @HttpCode(HttpStatus.OK)
  expireEntry(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('cacheId') cacheId: string,
    @Body() body: { key?: unknown; ttlSeconds?: unknown },
  ) {
    return this.cacheService.expireEntry(
      req.authSession!.user.id,
      workspaceId,
      cacheId,
      String(body.key ?? ''),
      body.ttlSeconds,
    );
  }

  @Post(':cacheId/entries/incr')
  @HttpCode(HttpStatus.OK)
  incrEntry(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('cacheId') cacheId: string,
    @Body() body: { key?: unknown; delta?: unknown },
  ) {
    return this.cacheService.incrEntry(
      req.authSession!.user.id,
      workspaceId,
      cacheId,
      String(body.key ?? ''),
      body.delta !== undefined ? Number(body.delta) : 1,
    );
  }

  @Delete(':cacheId')
  @HttpCode(HttpStatus.ACCEPTED)
  deleteCache(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('cacheId') cacheId: string,
    @Body() body: { confirmName?: unknown },
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.cacheService.deleteCache(
      req.authSession!.user.id,
      workspaceId,
      cacheId,
      body?.confirmName,
      idempotencyKey?.trim() || undefined,
    );
  }
}
