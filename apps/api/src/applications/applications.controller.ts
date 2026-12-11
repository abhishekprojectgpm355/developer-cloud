import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Writable } from 'node:stream';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { ApplicationsService, type SlotBindingInput } from './applications.service';

interface ZipResponse extends Writable {
  setHeader(name: string, value: string): void;
  send(body: Buffer): void;
}

@Controller('application-templates')
export class ApplicationTemplatesController {
  constructor(private readonly appsService: ApplicationsService) {}

  @Get()
  listTemplates() {
    return this.appsService.listTemplates();
  }
}

@Controller('workspaces/:workspaceId/applications')
@UseGuards(AuthGuard)
export class ApplicationsController {
  constructor(private readonly appsService: ApplicationsService) {}

  @Get()
  listApplications(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
  ) {
    return this.appsService.listApplications(req.authSession!.user.id, workspaceId);
  }

  @Post('preflight')
  @HttpCode(HttpStatus.OK)
  preflight(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Body()
    body: {
      templateSlug?: string;
      projectId?: string;
      environmentId?: string;
      slots?: SlotBindingInput[];
    },
  ) {
    return this.appsService.preflight(req.authSession!.user.id, workspaceId, body);
  }

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  createApplication(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Body()
    body: {
      templateSlug?: string;
      projectId?: string;
      environmentId?: string;
      name?: string;
      slug?: string;
      slots?: SlotBindingInput[];
      confirmProvisioning?: boolean;
    },
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.appsService.createApplication(
      req.authSession!.user.id,
      workspaceId,
      body,
      idempotencyKey?.trim() || undefined,
    );
  }

  @Get(':appId')
  getApplicationDetail(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
  ) {
    return this.appsService.getApplicationDetail(req.authSession!.user.id, workspaceId, appId);
  }

  @Post(':appId/retry')
  @HttpCode(HttpStatus.OK)
  retryProvisioning(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
  ) {
    return this.appsService.retryProvisioning(req.authSession!.user.id, workspaceId, appId);
  }

  @Get(':appId/starter.zip')
  async downloadStarter(
    @Req() req: AuthenticatedRequest,
    @Res() res: ZipResponse,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
  ) {
    const result = await this.appsService.generateStarterArchive(
      req.authSession!.user.id,
      workspaceId,
      appId,
    );
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Length', String(result.buffer.length));
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.send(result.buffer);
  }

  @Post(':appId/deploy-static')
  @HttpCode(HttpStatus.OK)
  deployStatic(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
  ) {
    return this.appsService.deployTrustedFrontend(req.authSession!.user.id, workspaceId, appId);
  }

  @Post(':appId/archive')
  @HttpCode(HttpStatus.OK)
  archiveApplication(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
  ) {
    return this.appsService.archiveApplication(req.authSession!.user.id, workspaceId, appId);
  }

  @Post(':appId/cleanup')
  @HttpCode(HttpStatus.OK)
  cleanupCreatedResources(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
    @Body() body: { confirmCleanup?: boolean; confirmName?: string },
  ) {
    return this.appsService.cleanupCreatedResources(
      req.authSession!.user.id,
      workspaceId,
      appId,
      body,
    );
  }
}
