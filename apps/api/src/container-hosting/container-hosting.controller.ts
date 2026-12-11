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
import { ContainerHostingService } from './container-hosting.service';

@Controller('workspaces/:workspaceId/container-apps')
@UseGuards(AuthGuard)
export class ContainerHostingController {
  constructor(private readonly containerHostingService: ContainerHostingService) {}

  @Get('images')
  listApprovedImages() {
    return this.containerHostingService.listApprovedImages();
  }

  @Get()
  listApplications(@Req() req: AuthenticatedRequest, @Param('workspaceId') workspaceId: string) {
    return this.containerHostingService.listApplications(req.authSession!.user.id, workspaceId);
  }

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  createApplication(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Body()
    body: {
      projectId?: unknown;
      environmentId?: unknown;
      name?: unknown;
      subdomain?: unknown;
      approvedImageKey?: unknown;
      containerPort?: unknown;
      healthCheckPath?: unknown;
    },
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.containerHostingService.createApplication(
      req.authSession!.user.id,
      workspaceId,
      body,
      idempotencyKey?.trim() || undefined,
    );
  }

  @Get(':appId')
  getApplication(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
  ) {
    return this.containerHostingService.getApplication(
      req.authSession!.user.id,
      workspaceId,
      appId,
    );
  }

  @Patch(':appId')
  updateConfiguration(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
    @Body()
    body: {
      containerPort?: unknown;
      healthCheckPath?: unknown;
      healthIntervalSeconds?: unknown;
      healthTimeoutSeconds?: unknown;
      healthRetries?: unknown;
      healthStartPeriodSeconds?: unknown;
      startupTimeoutSeconds?: unknown;
      cpuMillicoresLimit?: unknown;
      memoryMbLimit?: unknown;
      [key: string]: unknown;
    },
  ) {
    return this.containerHostingService.updateConfiguration(
      req.authSession!.user.id,
      workspaceId,
      appId,
      body,
    );
  }

  @Post(':appId/env/bulk')
  @HttpCode(HttpStatus.OK)
  bulkImportEnv(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
    @Body() body: { rawText?: unknown; isSecret?: unknown },
  ) {
    return this.containerHostingService.bulkImportEnvironmentVariables(
      req.authSession!.user.id,
      workspaceId,
      appId,
      body,
    );
  }

  @Put(':appId/env')
  setEnvironmentVariables(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
    @Body()
    body: {
      variables?: Array<{
        key?: unknown;
        value?: unknown;
        isSecret?: unknown;
        isRequired?: unknown;
        secretId?: unknown;
      }>;
    },
  ) {
    return this.containerHostingService.setEnvironmentVariables(
      req.authSession!.user.id,
      workspaceId,
      appId,
      body,
    );
  }

  @Delete(':appId/env/:key')
  deleteEnvironmentVariable(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
    @Param('key') key: string,
  ) {
    return this.containerHostingService.deleteEnvironmentVariable(
      req.authSession!.user.id,
      workspaceId,
      appId,
      key,
    );
  }

  @Get(':appId/deployments')
  listDeployments(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
  ) {
    return this.containerHostingService.listDeployments(
      req.authSession!.user.id,
      workspaceId,
      appId,
    );
  }

  @Post(':appId/deployments')
  createDeployment(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
    @Body()
    body: {
      approvedImageKey?: unknown;
      buildId?: unknown;
      containerPort?: unknown;
      healthCheckPath?: unknown;
    },
  ) {
    return this.containerHostingService.createDeployment(
      req.authSession!.user.id,
      workspaceId,
      appId,
      body,
    );
  }

  @Post(':appId/deployments/:deploymentId/activate')
  @HttpCode(HttpStatus.OK)
  activateDeployment(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
    @Param('deploymentId') deploymentId: string,
  ) {
    return this.containerHostingService.activateDeployment(
      req.authSession!.user.id,
      workspaceId,
      appId,
      deploymentId,
    );
  }

  @Post(':appId/start')
  @HttpCode(HttpStatus.OK)
  startApplication(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
  ) {
    return this.containerHostingService.startApplication(
      req.authSession!.user.id,
      workspaceId,
      appId,
    );
  }

  @Post(':appId/stop')
  @HttpCode(HttpStatus.OK)
  stopApplication(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
  ) {
    return this.containerHostingService.stopApplication(
      req.authSession!.user.id,
      workspaceId,
      appId,
    );
  }

  @Post(':appId/restart')
  @HttpCode(HttpStatus.OK)
  restartApplication(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
  ) {
    return this.containerHostingService.restartApplication(
      req.authSession!.user.id,
      workspaceId,
      appId,
    );
  }

  @Get(':appId/logs')
  getLogs(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
    @Query('tail') tail?: string,
    @Query('search') search?: string,
  ) {
    return this.containerHostingService.getLogs(
      req.authSession!.user.id,
      workspaceId,
      appId,
      tail ? Number(tail) : 100,
      search,
    );
  }

  @Get(':appId/stats')
  getRuntimeStats(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
  ) {
    return this.containerHostingService.getRuntimeStats(
      req.authSession!.user.id,
      workspaceId,
      appId,
    );
  }

  @Get(':appId/volumes')
  listVolumes(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
  ) {
    return this.containerHostingService.listVolumes(req.authSession!.user.id, workspaceId, appId);
  }

  @Post(':appId/volumes')
  createVolume(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
    @Body() body: { name?: unknown; mountPath?: unknown; sizeMb?: unknown },
  ) {
    return this.containerHostingService.createVolume(req.authSession!.user.id, workspaceId, appId, body);
  }

  @Post(':appId/volumes/:volumeId/attach')
  @HttpCode(HttpStatus.OK)
  attachVolume(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
    @Param('volumeId') volumeId: string,
    @Body() body: { mountPath?: unknown },
  ) {
    return this.containerHostingService.attachVolume(req.authSession!.user.id, workspaceId, appId, volumeId, body);
  }

  @Post(':appId/volumes/:volumeId/detach')
  @HttpCode(HttpStatus.OK)
  detachVolume(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
    @Param('volumeId') volumeId: string,
  ) {
    return this.containerHostingService.detachVolume(req.authSession!.user.id, workspaceId, appId, volumeId);
  }

  @Delete(':appId/volumes/:volumeId')
  deleteVolume(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
    @Param('volumeId') volumeId: string,
    @Body() body: { confirmName?: unknown },
  ) {
    return this.containerHostingService.deleteVolume(
      req.authSession!.user.id,
      workspaceId,
      appId,
      volumeId,
      body?.confirmName,
    );
  }

  @Post(':appId/domains')
  addCustomDomain(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
    @Body() body: { hostname?: unknown },
  ) {
    return this.containerHostingService.addCustomDomain(req.authSession!.user.id, workspaceId, appId, body);
  }

  @Post(':appId/domains/:domainId/verify')
  @HttpCode(HttpStatus.OK)
  verifyCustomDomain(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
    @Param('domainId') domainId: string,
    @Body() body: { token?: unknown },
  ) {
    return this.containerHostingService.verifyCustomDomain(
      req.authSession!.user.id,
      workspaceId,
      appId,
      domainId,
      body?.token,
    );
  }

  @Delete(':appId/domains/:domainId')
  removeCustomDomain(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
    @Param('domainId') domainId: string,
  ) {
    return this.containerHostingService.removeCustomDomain(
      req.authSession!.user.id,
      workspaceId,
      appId,
      domainId,
    );
  }

  @Post(':appId/domains/:domainId/renew-cert')
  @HttpCode(HttpStatus.OK)
  renewDomainCertificate(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
    @Param('domainId') domainId: string,
  ) {
    return this.containerHostingService.renewCustomDomainCertificate(
      req.authSession!.user.id,
      workspaceId,
      appId,
      domainId,
    );
  }

  @Get(':appId/service-bindings')
  listServiceBindings(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
  ) {
    return this.containerHostingService.listServiceBindings(
      req.authSession!.user.id,
      workspaceId,
      appId,
    );
  }

  @Post(':appId/service-bindings')
  createServiceBinding(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
    @Body() body: { resourceId?: unknown; envVarPrefix?: unknown },
  ) {
    return this.containerHostingService.bindServiceResource(
      req.authSession!.user.id,
      workspaceId,
      appId,
      body,
    );
  }

  @Delete(':appId/service-bindings/:bindingId')
  removeServiceBinding(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
    @Param('bindingId') bindingId: string,
  ) {
    return this.containerHostingService.unbindServiceResource(
      req.authSession!.user.id,
      workspaceId,
      appId,
      bindingId,
    );
  }

  @Get(':appId/recovery-events')
  getRecoveryEvents(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
  ) {
    return this.containerHostingService.getRecoveryEvents(
      req.authSession!.user.id,
      workspaceId,
      appId,
    );
  }

  @Post(':appId/git/connect')
  @HttpCode(HttpStatus.OK)
  connectGitRepository(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
    @Body()
    body: {
      repositoryId?: unknown;
      branch?: unknown;
      sourceDir?: unknown;
      dockerfilePath?: unknown;
      autoDeployEnabled?: unknown;
      rotateWebhookSecret?: unknown;
    },
  ) {
    return this.containerHostingService.connectGitRepository(
      req.authSession!.user.id,
      workspaceId,
      appId,
      body,
    );
  }

  @Post(':appId/git/authorize-trusted-source')
  @HttpCode(HttpStatus.OK)
  authorizeTrustedSource(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
    @Body() body: { approved?: unknown; commitSha?: unknown },
  ) {
    return this.containerHostingService.authorizeTrustedSource(
      req.authSession!.user.id,
      workspaceId,
      appId,
      body,
    );
  }

  @Post(':appId/git/deploy')
  deployFromGit(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
    @Body() body: { branch?: unknown; commitSha?: unknown },
  ) {
    return this.containerHostingService.deployFromGit(
      req.authSession!.user.id,
      workspaceId,
      appId,
      body,
    );
  }

  @Delete(':appId')
  @HttpCode(HttpStatus.ACCEPTED)
  deleteApplication(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('appId') appId: string,
    @Body() body: { confirmName?: unknown },
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.containerHostingService.deleteApplication(
      req.authSession!.user.id,
      workspaceId,
      appId,
      body?.confirmName,
      idempotencyKey?.trim() || undefined,
    );
  }
}

@Controller('webhooks/container-apps')
export class ContainerWebhookController {
  constructor(private readonly containerHostingService: ContainerHostingService) {}

  @Post(':appId/git-push')
  @HttpCode(HttpStatus.OK)
  handleGitPushWebhook(
    @Param('appId') appId: string,
    @Headers('x-devcloud-signature-256') signature: string | undefined,
    @Headers('x-devcloud-timestamp') timestamp: string | undefined,
    @Headers('x-devcloud-delivery') deliveryId: string | undefined,
    @Body() body: { repositoryId?: unknown; branch?: unknown; commitSha?: unknown; eventType?: unknown },
  ) {
    return this.containerHostingService.handleGitPushWebhook(
      appId,
      { signature, timestamp, deliveryId },
      body,
    );
  }
}
