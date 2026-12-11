import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { PipelinesService } from './pipelines.service';

@Controller('workspaces/:workspaceId/pipelines')
@UseGuards(AuthGuard)
export class PipelinesController {
  constructor(private readonly pipelinesService: PipelinesService) {}

  @Get()
  listPipelines(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
  ) {
    return this.pipelinesService.listPipelines(req.authSession!.user.id, workspaceId);
  }

  @Post()
  createPipeline(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Body()
    body: {
      applicationId?: unknown;
      environmentId?: unknown;
      name?: unknown;
      triggerBranch?: unknown;
      requireApproval?: unknown;
    },
  ) {
    return this.pipelinesService.createPipeline(req.authSession!.user.id, workspaceId, body);
  }

  @Get('runs/:runId')
  getRunDetail(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('runId') runId: string,
  ) {
    return this.pipelinesService.getRunDetail(req.authSession!.user.id, workspaceId, runId);
  }

  @Post('runs/:runId/cancel')
  @HttpCode(HttpStatus.OK)
  cancelRun(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('runId') runId: string,
  ) {
    return this.pipelinesService.cancelRun(req.authSession!.user.id, workspaceId, runId);
  }

  @Post('runs/:runId/approvals/:approvalId')
  @HttpCode(HttpStatus.OK)
  approveDeployment(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('runId') runId: string,
    @Param('approvalId') approvalId: string,
    @Body() body: { decision?: unknown; reason?: unknown },
  ) {
    return this.pipelinesService.approveDeployment(
      req.authSession!.user.id,
      workspaceId,
      runId,
      approvalId,
      body,
    );
  }

  @Get(':pipelineId')
  getPipelineDetail(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('pipelineId') pipelineId: string,
  ) {
    return this.pipelinesService.getPipelineDetail(
      req.authSession!.user.id,
      workspaceId,
      pipelineId,
    );
  }

  @Post(':pipelineId/runs')
  triggerRun(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('pipelineId') pipelineId: string,
    @Body() body: { idempotencyKey?: unknown; triggerSource?: unknown; commitSha?: unknown },
  ) {
    return this.pipelinesService.triggerRun(
      req.authSession!.user.id,
      workspaceId,
      pipelineId,
      body,
    );
  }
}
