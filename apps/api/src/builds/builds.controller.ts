import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Readable } from 'node:stream';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { BuildsService } from './builds.service';

@Controller('workspaces/:workspaceId')
@UseGuards(AuthGuard)
export class BuildsController {
  constructor(private readonly buildsService: BuildsService) {}

  @Get('builds')
  getOverview(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
  ) {
    return this.buildsService.getOverview(req.authSession!.user.id, workspaceId);
  }

  @Get('builds/:buildId')
  getBuild(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('buildId') buildId: string,
  ) {
    return this.buildsService.getBuild(req.authSession!.user.id, workspaceId, buildId);
  }

  @Post('builds/upload')
  @HttpCode(HttpStatus.ACCEPTED)
  submitBuild(
    @Req() req: AuthenticatedRequest & Readable,
    @Param('workspaceId') workspaceId: string,
    @Query('projectId') projectId = '',
    @Query('environmentId') environmentId = '',
    @Query('repoName') repoName = '',
    @Query('fixtureKey') fixtureKey = 'static-nginx-alpine',
    @Query('sourceType') sourceType?: string,
    @Query('dockerfilePath') dockerfilePath?: string,
    @Query('tag') tag?: string,
    @Query('applicationId') applicationId?: string,
  ) {
    const contentLengthHeader =
      typeof req.headers['content-length'] === 'string'
        ? req.headers['content-length']
        : undefined;
    return this.buildsService.submitTrustedBuild(
      req.authSession!.user.id,
      workspaceId,
      { projectId, environmentId, repoName, fixtureKey, sourceType, dockerfilePath, tag, applicationId },
      req,
      contentLengthHeader,
    );
  }

  @Post('builds/:buildId/cancel')
  @HttpCode(HttpStatus.OK)
  cancelBuild(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('buildId') buildId: string,
  ) {
    return this.buildsService.cancelBuild(req.authSession!.user.id, workspaceId, buildId);
  }

  @Get('images')
  listRepositories(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
  ) {
    return this.buildsService.listRepositories(req.authSession!.user.id, workspaceId);
  }
}
