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
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { StaticHostingService } from './static-hosting.service';

@Controller('workspaces/:workspaceId/static-sites')
@UseGuards(AuthGuard)
export class StaticHostingController {
  constructor(private readonly staticHostingService: StaticHostingService) {}

  @Get()
  listSites(@Req() req: AuthenticatedRequest, @Param('workspaceId') workspaceId: string) {
    return this.staticHostingService.listSites(req.authSession!.user.id, workspaceId);
  }

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  createSite(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Body()
    body: {
      projectId?: unknown;
      environmentId?: unknown;
      name?: unknown;
      subdomain?: unknown;
      provider?: unknown;
    },
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.staticHostingService.createSite(
      req.authSession!.user.id,
      workspaceId,
      body,
      idempotencyKey?.trim() || undefined,
    );
  }

  @Get(':siteId')
  getSite(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('siteId') siteId: string,
  ) {
    return this.staticHostingService.getSite(req.authSession!.user.id, workspaceId, siteId);
  }

  @Get(':siteId/traffic')
  async getSiteTraffic(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('siteId') siteId: string,
  ) {
    await this.staticHostingService.getSite(req.authSession!.user.id, workspaceId, siteId);
    return {
      siteId,
      status: 'UNAVAILABLE',
      billable: false,
      requests: null,
      egressBytes: null,
      reason:
        'Access log traffic metrics are unavailable and non-billable in local development.',
    };
  }

  @Patch(':siteId')
  updateSite(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('siteId') siteId: string,
    @Body() body: { spaMode?: unknown; config?: unknown },
  ) {
    return this.staticHostingService.updateSiteSettings(
      req.authSession!.user.id,
      workspaceId,
      siteId,
      body,
    );
  }

  @Delete(':siteId')
  @HttpCode(HttpStatus.ACCEPTED)
  deleteSite(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('siteId') siteId: string,
    @Body() body: { confirmName?: unknown },
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.staticHostingService.deleteSite(
      req.authSession!.user.id,
      workspaceId,
      siteId,
      body?.confirmName,
      idempotencyKey?.trim() || undefined,
    );
  }

  @Get(':siteId/deployments')
  listDeployments(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('siteId') siteId: string,
  ) {
    return this.staticHostingService.listDeployments(req.authSession!.user.id, workspaceId, siteId);
  }

  @Post(':siteId/deployments/upload')
  uploadDeployment(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('siteId') siteId: string,
  ) {
    const contentLengthHeader =
      typeof req.headers['content-length'] === 'string'
        ? req.headers['content-length']
        : undefined;
    return this.staticHostingService.uploadDeploymentStream(
      req.authSession!.user.id,
      workspaceId,
      siteId,
      req,
      contentLengthHeader,
    );
  }

  @Post(':siteId/deployments/:deploymentId/activate')
  @HttpCode(HttpStatus.OK)
  activateDeployment(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('siteId') siteId: string,
    @Param('deploymentId') deploymentId: string,
  ) {
    return this.staticHostingService.activateDeployment(
      req.authSession!.user.id,
      workspaceId,
      siteId,
      deploymentId,
    );
  }

  @Delete(':siteId/deployments/:deploymentId')
  deleteDeployment(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('siteId') siteId: string,
    @Param('deploymentId') deploymentId: string,
  ) {
    return this.staticHostingService.deleteDeployment(
      req.authSession!.user.id,
      workspaceId,
      siteId,
      deploymentId,
    );
  }

  @Post(':siteId/domains')
  requestCustomDomain(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('siteId') siteId: string,
    @Body() body: { hostname?: unknown },
  ) {
    return this.staticHostingService.requestCustomDomain(
      req.authSession!.user.id,
      workspaceId,
      siteId,
      body?.hostname,
    );
  }

  @Post(':siteId/domains/:domainId/verify')
  @HttpCode(HttpStatus.OK)
  verifyCustomDomain(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('siteId') siteId: string,
    @Param('domainId') domainId: string,
  ) {
    return this.staticHostingService.verifyCustomDomain(
      req.authSession!.user.id,
      workspaceId,
      siteId,
      domainId,
    );
  }

  @Delete(':siteId/domains/:domainId')
  removeCustomDomain(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('siteId') siteId: string,
    @Param('domainId') domainId: string,
  ) {
    return this.staticHostingService.removeCustomDomain(
      req.authSession!.user.id,
      workspaceId,
      siteId,
      domainId,
    );
  }

  @Post(':siteId/domains/:domainId/primary')
  @HttpCode(HttpStatus.OK)
  setPrimaryDomain(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('siteId') siteId: string,
    @Param('domainId') domainId: string,
  ) {
    return this.staticHostingService.setPrimaryDomain(
      req.authSession!.user.id,
      workspaceId,
      siteId,
      domainId,
    );
  }

  @Post(':siteId/deployments/:deploymentId/preview')
  @HttpCode(HttpStatus.OK)
  enablePreviewDeployment(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('siteId') siteId: string,
    @Param('deploymentId') deploymentId: string,
  ) {
    return this.staticHostingService.enablePreviewDeployment(
      req.authSession!.user.id,
      workspaceId,
      siteId,
      deploymentId,
    );
  }

  @Delete(':siteId/deployments/:deploymentId/preview')
  disablePreviewDeployment(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('siteId') siteId: string,
    @Param('deploymentId') deploymentId: string,
  ) {
    return this.staticHostingService.disablePreviewDeployment(
      req.authSession!.user.id,
      workspaceId,
      siteId,
      deploymentId,
    );
  }

  @Get(':siteId/deployments/:deploymentId/files')
  listDeploymentFiles(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('siteId') siteId: string,
    @Param('deploymentId') deploymentId: string,
  ) {
    return this.staticHostingService.listDeploymentFiles(
      req.authSession!.user.id,
      workspaceId,
      siteId,
      deploymentId,
    );
  }

  @Get(':siteId/backend-routes')
  getBackendRoutes(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('siteId') siteId: string,
  ) {
    return this.staticHostingService.getSiteBackendRoutes(
      req.authSession!.user.id,
      workspaceId,
      siteId,
    );
  }

  @Put(':siteId/backend-routes')
  setBackendRoutes(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('siteId') siteId: string,
    @Body() body: { targetContainerAppId?: unknown; pathPrefixes?: unknown },
  ) {
    return this.staticHostingService.setSiteBackendRoutes(
      req.authSession!.user.id,
      workspaceId,
      siteId,
      body,
    );
  }

  @Delete(':siteId/backend-routes')
  clearBackendRoutes(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('siteId') siteId: string,
  ) {
    return this.staticHostingService.clearSiteBackendRoutes(
      req.authSession!.user.id,
      workspaceId,
      siteId,
    );
  }
}
