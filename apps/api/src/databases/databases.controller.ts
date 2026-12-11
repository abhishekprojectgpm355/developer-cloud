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
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Writable } from 'node:stream';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { DatabasesService } from './databases.service';

type DownloadResponse = Writable & {
  setHeader(name: string, value: string): void;
};

@Controller('workspaces/:workspaceId/databases')
@UseGuards(AuthGuard)
export class DatabasesController {
  constructor(private readonly databasesService: DatabasesService) {}

  @Get()
  async listDatabases(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
  ) {
    return this.databasesService.listDatabases(req.authSession!.user.id, workspaceId);
  }

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  async createDatabase(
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
    return this.databasesService.createDatabase(
      req.authSession!.user.id,
      workspaceId,
      body,
      idempotencyKey?.trim() || undefined,
    );
  }

  @Get(':databaseId')
  async getDatabase(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('databaseId') databaseId: string,
  ) {
    return this.databasesService.getDatabase(req.authSession!.user.id, workspaceId, databaseId);
  }

  @Get(':databaseId/stats')
  async getDatabaseStats(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('databaseId') databaseId: string,
  ) {
    return this.databasesService.getDatabaseStats(
      req.authSession!.user.id,
      workspaceId,
      databaseId,
    );
  }

  @Post(':databaseId/credentials')
  @HttpCode(HttpStatus.OK)
  async retrieveCredentials(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('databaseId') databaseId: string,
  ) {
    return this.databasesService.retrieveCredentials(
      req.authSession!.user.id,
      workspaceId,
      databaseId,
    );
  }

  @Post(':databaseId/rotate-password')
  @HttpCode(HttpStatus.OK)
  async rotatePassword(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('databaseId') databaseId: string,
  ) {
    return this.databasesService.rotatePassword(
      req.authSession!.user.id,
      workspaceId,
      databaseId,
    );
  }

  @Get(':databaseId/backups')
  async listBackups(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('databaseId') databaseId: string,
  ) {
    return this.databasesService.listBackups(req.authSession!.user.id, workspaceId, databaseId);
  }

  @Post(':databaseId/backups')
  async createBackup(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('databaseId') databaseId: string,
  ) {
    return this.databasesService.createBackup(req.authSession!.user.id, workspaceId, databaseId);
  }

  @Post('backups/:backupId/restore')
  async restoreBackup(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('backupId') backupId: string,
    @Body() body: { name?: unknown; slug?: unknown; storageMb?: unknown },
  ) {
    return this.databasesService.restoreBackup(
      req.authSession!.user.id,
      workspaceId,
      backupId,
      body,
    );
  }

  @Post('backups/:backupId/verify')
  @HttpCode(HttpStatus.OK)
  async verifyBackup(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('backupId') backupId: string,
  ) {
    return this.databasesService.verifyBackupIntegrity(
      req.authSession!.user.id,
      workspaceId,
      backupId,
    );
  }

  @Get('backups/:backupId/download')
  async downloadBackup(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('backupId') backupId: string,
    @Res() res: DownloadResponse,
  ) {
    const file = await this.databasesService.prepareBackupDownload(
      req.authSession!.user.id,
      workspaceId,
      backupId,
    );
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.setHeader('Content-Length', String(file.sizeBytes));
    res.setHeader('X-Backup-Sha256', file.sha256);
    file.stream.pipe(res);
  }

  @Delete('backups/:backupId')
  async deleteBackup(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('backupId') backupId: string,
    @Query('force') force?: string,
  ) {
    return this.databasesService.deleteBackup(
      req.authSession!.user.id,
      workspaceId,
      backupId,
      force === 'true',
    );
  }

  @Get(':databaseId/snippets')
  async getSnippets(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('databaseId') databaseId: string,
  ) {
    return this.databasesService.getConnectionSnippets(req.authSession!.user.id, workspaceId, databaseId);
  }

  @Post(':databaseId/terminate-sessions')
  @HttpCode(HttpStatus.OK)
  async terminateSessions(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('databaseId') databaseId: string,
  ) {
    return this.databasesService.terminateOwnedSessions(
      req.authSession!.user.id,
      workspaceId,
      databaseId,
    );
  }

  @Put(':databaseId/backup-policy')
  async updateBackupPolicy(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('databaseId') databaseId: string,
    @Body() body: { backupScheduleCron?: string | null; backupRetentionDays?: number },
  ) {
    return this.databasesService.updateBackupPolicy(
      req.authSession!.user.id,
      workspaceId,
      databaseId,
      body,
    );
  }

  @Post(':databaseId/backups/cleanup')
  @HttpCode(HttpStatus.OK)
  async cleanupBackups(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('databaseId') databaseId: string,
  ) {
    return this.databasesService.cleanupExpiredBackups(
      req.authSession!.user.id,
      workspaceId,
      databaseId,
    );
  }

  @Delete(':databaseId')
  @HttpCode(HttpStatus.ACCEPTED)
  async deleteDatabase(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('databaseId') databaseId: string,
    @Body() body: { confirmName?: unknown },
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.databasesService.deleteDatabase(
      req.authSession!.user.id,
      workspaceId,
      databaseId,
      body?.confirmName,
      idempotencyKey?.trim() || undefined,
    );
  }
}
