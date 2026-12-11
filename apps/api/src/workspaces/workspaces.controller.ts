import { Body, Controller, Get, Header, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { WorkspacesService } from './workspaces.service';

@Controller('workspaces')
@UseGuards(AuthGuard)
export class WorkspacesController {
  constructor(private readonly workspacesService: WorkspacesService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async listWorkspaces(@Req() req: AuthenticatedRequest) {
    const { user, apiKey } = req.authSession!;
    const workspaces = await this.workspacesService.listWorkspaces(user.id);
    return apiKey ? workspaces.filter(({ id }) => id === apiKey.workspaceId) : workspaces;
  }

  @Post()
  createWorkspace(@Req() req: AuthenticatedRequest, @Body() body: { name?: unknown; slug?: unknown }) {
    return this.workspacesService.createWorkspace(req.authSession!.user.id, body);
  }

  @Get(':workspaceId')
  @Header('Cache-Control', 'no-store')
  getWorkspace(@Req() req: AuthenticatedRequest, @Param('workspaceId') workspaceId: string) {
    return this.workspacesService.getWorkspace(req.authSession!.user.id, workspaceId);
  }

  @Patch(':workspaceId')
  updateWorkspace(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Body() body: { name?: unknown; status?: unknown },
  ) {
    return this.workspacesService.updateWorkspace(req.authSession!.user.id, workspaceId, body);
  }

  @Get(':workspaceId/projects')
  @Header('Cache-Control', 'no-store')
  listProjects(@Req() req: AuthenticatedRequest, @Param('workspaceId') workspaceId: string) {
    return this.workspacesService.listProjects(req.authSession!.user.id, workspaceId);
  }

  @Post(':workspaceId/projects')
  createProject(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Body() body: { name?: unknown; slug?: unknown; description?: unknown },
  ) {
    return this.workspacesService.createProject(req.authSession!.user.id, workspaceId, body);
  }

  @Get(':workspaceId/projects/:projectId')
  @Header('Cache-Control', 'no-store')
  getProject(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
  ) {
    return this.workspacesService.getProject(req.authSession!.user.id, workspaceId, projectId);
  }

  @Patch(':workspaceId/projects/:projectId')
  updateProject(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Body() body: { name?: unknown; description?: unknown; status?: unknown },
  ) {
    return this.workspacesService.updateProject(req.authSession!.user.id, workspaceId, projectId, body);
  }

  @Post(':workspaceId/projects/:projectId/archive')
  archiveProject(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
  ) {
    return this.workspacesService.archiveProject(req.authSession!.user.id, workspaceId, projectId);
  }

  @Get(':workspaceId/projects/:projectId/environments')
  @Header('Cache-Control', 'no-store')
  listEnvironments(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
  ) {
    return this.workspacesService.listEnvironments(req.authSession!.user.id, workspaceId, projectId);
  }

  @Post(':workspaceId/projects/:projectId/environments')
  createEnvironment(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Body() body: { name?: unknown; slug?: unknown; description?: unknown },
  ) {
    return this.workspacesService.createEnvironment(req.authSession!.user.id, workspaceId, projectId, body);
  }

  @Get(':workspaceId/projects/:projectId/environments/:environmentId')
  @Header('Cache-Control', 'no-store')
  getEnvironment(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Param('environmentId') environmentId: string,
  ) {
    return this.workspacesService.getEnvironment(req.authSession!.user.id, workspaceId, projectId, environmentId);
  }

  @Patch(':workspaceId/projects/:projectId/environments/:environmentId')
  updateEnvironment(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Param('environmentId') environmentId: string,
    @Body() body: { name?: unknown; description?: unknown; status?: unknown },
  ) {
    return this.workspacesService.updateEnvironment(
      req.authSession!.user.id,
      workspaceId,
      projectId,
      environmentId,
      body,
    );
  }

  @Post(':workspaceId/projects/:projectId/environments/:environmentId/archive')
  archiveEnvironment(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Param('environmentId') environmentId: string,
  ) {
    return this.workspacesService.archiveEnvironment(
      req.authSession!.user.id,
      workspaceId,
      projectId,
      environmentId,
    );
  }

  @Get(':workspaceId/search')
  searchWorkspace(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Query('q') q = '',
  ) {
    return this.workspacesService.searchWorkspace(req.authSession!.user.id, workspaceId, q);
  }

  @Get(':workspaceId/overview')
  getWorkspaceOverview(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
  ) {
    return this.workspacesService.getWorkspaceOverview(req.authSession!.user.id, workspaceId);
  }
}
