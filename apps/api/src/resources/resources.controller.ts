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
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { CreateResourceBody, ResourcesService } from './resources.service';

@Controller('workspaces/:workspaceId')
@UseGuards(AuthGuard)
export class ResourcesController {
  constructor(private readonly resourcesService: ResourcesService) {}

  @Get('resources')
  async listWorkspaceResources(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Query('projectId') projectId?: string,
    @Query('environmentId') environmentId?: string,
    @Query('includeDeleted') includeDeleted?: string,
  ) {
    return this.resourcesService.listWorkspaceResources(req.authSession!.user.id, workspaceId, {
      projectId,
      environmentId,
      includeDeleted: includeDeleted === 'true',
    });
  }

  @Get('projects/:projectId/environments/:environmentId/resources')
  async listEnvironmentResources(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Param('environmentId') environmentId: string,
  ) {
    return this.resourcesService.listEnvironmentResources(
      req.authSession!.user.id,
      workspaceId,
      projectId,
      environmentId,
    );
  }

  @Post('projects/:projectId/environments/:environmentId/resources')
  @HttpCode(HttpStatus.ACCEPTED)
  async createResource(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Param('environmentId') environmentId: string,
    @Body() body: CreateResourceBody,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.resourcesService.createResource(
      req.authSession!.user.id,
      workspaceId,
      projectId,
      environmentId,
      body,
      idempotencyKey?.trim() || undefined,
    );
  }

  @Get('resources/:resourceId')
  async getResource(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('resourceId') resourceId: string,
  ) {
    return this.resourcesService.getResource(req.authSession!.user.id, workspaceId, resourceId);
  }

  @Delete('resources/:resourceId')
  @HttpCode(HttpStatus.ACCEPTED)
  async deleteResource(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('resourceId') resourceId: string,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.resourcesService.deleteResource(
      req.authSession!.user.id,
      workspaceId,
      resourceId,
      idempotencyKey?.trim() || undefined,
    );
  }

  @Post('resources/:resourceId/retry')
  @HttpCode(HttpStatus.ACCEPTED)
  async retryResource(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('resourceId') resourceId: string,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.resourcesService.retryResource(
      req.authSession!.user.id,
      workspaceId,
      resourceId,
      idempotencyKey?.trim() || undefined,
    );
  }

  @Get('resources/:resourceId/operations')
  async listResourceOperations(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('resourceId') resourceId: string,
  ) {
    return this.resourcesService.listResourceOperations(
      req.authSession!.user.id,
      workspaceId,
      resourceId,
      req.authSession?.apiKey,
    );
  }

  @Get('operations')
  async listWorkspaceOperations(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Query('status') status?: string,
    @Query('type') type?: string,
    @Query('projectId') projectId?: string,
    @Query('environmentId') environmentId?: string,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ) {
    return this.resourcesService.listWorkspaceOperations(
      req.authSession!.user.id,
      workspaceId,
      {
        status,
        type,
        projectId,
        environmentId,
        limit: limit ? Number(limit) : undefined,
        cursor,
      },
      req.authSession?.apiKey,
    );
  }

  @Get('operations/:operationId')
  async getOperation(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('operationId') operationId: string,
  ) {
    return this.resourcesService.getOperation(
      req.authSession!.user.id,
      workspaceId,
      operationId,
      req.authSession?.apiKey,
    );
  }

  @Post('operations/:operationId/retry')
  @HttpCode(HttpStatus.ACCEPTED)
  async retryOperation(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('operationId') operationId: string,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.resourcesService.retryOperation(
      req.authSession!.user.id,
      workspaceId,
      operationId,
      idempotencyKey?.trim() || undefined,
      req.authSession?.apiKey,
    );
  }

  @Get('quotas')
  async getQuotas(@Req() req: AuthenticatedRequest, @Param('workspaceId') workspaceId: string) {
    return this.resourcesService.getQuotas(req.authSession!.user.id, workspaceId);
  }

  @Get('usage')
  async getUsage(@Req() req: AuthenticatedRequest, @Param('workspaceId') workspaceId: string) {
    return this.resourcesService.getUsage(req.authSession!.user.id, workspaceId);
  }

  @Get('entitlements')
  async getEntitlements(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
  ) {
    return this.resourcesService.getEntitlements(req.authSession!.user.id, workspaceId);
  }

  @Get('service-availability')
  async getServiceAvailability(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
  ) {
    return this.resourcesService.getServiceAvailability(req.authSession!.user.id, workspaceId);
  }
}
