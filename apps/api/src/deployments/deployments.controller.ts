import { Controller, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { DeploymentsService } from './deployments.service';

@Controller('workspaces/:workspaceId/deployments')
@UseGuards(AuthGuard)
export class DeploymentsController {
  constructor(private readonly deploymentsService: DeploymentsService) {}

  @Get()
  listDeployments(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('status') status?: string,
    @Query('resourceType') resourceType?: string,
    @Query('applicationId') applicationId?: string,
  ) {
    return this.deploymentsService.listWorkspaceDeployments(
      req.authSession!.user.id,
      workspaceId,
      {
        page: page ? Number(page) : undefined,
        limit: limit ? Number(limit) : undefined,
        search,
        status,
        resourceType,
        applicationId,
      },
    );
  }
}
