import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { RepositoriesService } from './repositories.service';

@Controller('workspaces/:workspaceId/repositories')
@UseGuards(AuthGuard)
export class RepositoriesController {
  constructor(private readonly repositoriesService: RepositoriesService) {}

  @Get('providers')
  getProviders() {
    return this.repositoriesService.getProviderStatus();
  }

  @Get()
  listRepositories(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
  ) {
    return this.repositoriesService.listRepositories(req.authSession!.user.id, workspaceId);
  }

  @Post()
  createRepository(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Body()
    body: {
      name?: unknown;
      defaultBranch?: unknown;
      templateKey?: unknown;
      externalUrl?: unknown;
    },
  ) {
    return this.repositoriesService.createRepository(req.authSession!.user.id, workspaceId, body);
  }

  @Get(':repoId')
  getRepositoryDetail(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('repoId') repoId: string,
    @Query('branch') branch?: string,
  ) {
    return this.repositoriesService.getRepositoryDetail(
      req.authSession!.user.id,
      workspaceId,
      repoId,
      branch,
    );
  }

  @Get(':repoId/file')
  readRepositoryFile(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('repoId') repoId: string,
    @Query('path') filePath = 'README.md',
    @Query('ref') ref?: string,
  ) {
    return this.repositoriesService.readRepositoryFile(
      req.authSession!.user.id,
      workspaceId,
      repoId,
      filePath,
      ref,
    );
  }

  @Post(':repoId/bindings')
  bindApplication(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('repoId') repoId: string,
    @Body() body: { applicationId?: unknown; branch?: unknown; autoTrigger?: unknown },
  ) {
    return this.repositoriesService.bindApplication(
      req.authSession!.user.id,
      workspaceId,
      repoId,
      body,
    );
  }

  @Delete(':repoId/bindings/:bindingId')
  unbindApplication(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('repoId') repoId: string,
    @Param('bindingId') bindingId: string,
  ) {
    return this.repositoriesService.unbindApplication(
      req.authSession!.user.id,
      workspaceId,
      repoId,
      bindingId,
    );
  }

  @Post(':repoId/commits')
  commitFixtureChange(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('repoId') repoId: string,
    @Body() body: { relPath?: unknown; content?: unknown; message?: unknown },
  ) {
    return this.repositoriesService.commitFixtureChange(
      req.authSession!.user.id,
      workspaceId,
      repoId,
      body,
    );
  }

  @Delete(':repoId')
  deleteRepository(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('repoId') repoId: string,
  ) {
    return this.repositoriesService.deleteRepository(req.authSession!.user.id, workspaceId, repoId);
  }
}
