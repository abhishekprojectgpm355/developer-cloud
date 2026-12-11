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
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { QueuesService } from './queues.service';

@Controller('workspaces/:workspaceId/queues')
@UseGuards(AuthGuard)
export class QueuesController {
  constructor(private readonly queuesService: QueuesService) {}

  @Get()
  listQueues(@Req() req: AuthenticatedRequest, @Param('workspaceId') workspaceId: string) {
    return this.queuesService.listQueues(req.authSession!.user.id, workspaceId);
  }

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  createQueue(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Body() body: { projectId?: unknown; environmentId?: unknown; name?: unknown },
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.queuesService.createQueue(
      req.authSession!.user.id,
      workspaceId,
      body,
      idempotencyKey?.trim() || undefined,
    );
  }

  @Get(':queueId')
  getQueue(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('queueId') queueId: string,
  ) {
    return this.queuesService.getQueue(req.authSession!.user.id, workspaceId, queueId);
  }

  @Patch(':queueId')
  updateQueueConfig(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('queueId') queueId: string,
    @Body()
    body: {
      defaultMaxAttempts?: unknown;
      defaultBackoffMs?: unknown;
      defaultLeaseSeconds?: unknown;
      retentionHours?: unknown;
    },
  ) {
    return this.queuesService.updateQueueConfig(req.authSession!.user.id, workspaceId, queueId, body);
  }

  @Post(':queueId/pause')
  @HttpCode(HttpStatus.OK)
  pauseQueue(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('queueId') queueId: string,
  ) {
    return this.queuesService.setPaused(req.authSession!.user.id, workspaceId, queueId, true);
  }

  @Post(':queueId/resume')
  @HttpCode(HttpStatus.OK)
  resumeQueue(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('queueId') queueId: string,
  ) {
    return this.queuesService.setPaused(req.authSession!.user.id, workspaceId, queueId, false);
  }

  @Post(':queueId/jobs')
  enqueueJob(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('queueId') queueId: string,
    @Body()
    body: {
      name?: unknown;
      payload?: unknown;
      delaySeconds?: unknown;
      priority?: unknown;
      maxAttempts?: unknown;
      backoffMs?: unknown;
    },
  ) {
    return this.queuesService.enqueueJob(req.authSession!.user.id, workspaceId, queueId, body);
  }

  @Get(':queueId/jobs')
  listJobs(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('queueId') queueId: string,
    @Query('status') status?: string,
    @Query('name') name?: string,
    @Query('olderThanHours') olderThanHours?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.queuesService.listJobs(req.authSession!.user.id, workspaceId, queueId, {
      status,
      name,
      olderThanHours: olderThanHours ? Number(olderThanHours) : undefined,
      page: page ? Number(page) : undefined,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get(':queueId/jobs/:jobId')
  getJob(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('queueId') queueId: string,
    @Param('jobId') jobId: string,
  ) {
    return this.queuesService.getJob(req.authSession!.user.id, workspaceId, queueId, jobId);
  }

  @Post(':queueId/claim')
  @HttpCode(HttpStatus.OK)
  claimNextJob(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('queueId') queueId: string,
    @Body() body: { consumerId?: unknown; leaseSeconds?: unknown; jobNames?: unknown },
  ) {
    return this.queuesService.claimNextJob(req.authSession!.user.id, workspaceId, queueId, body);
  }

  @Post(':queueId/jobs/:jobId/renew')
  @HttpCode(HttpStatus.OK)
  renewLease(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('queueId') queueId: string,
    @Param('jobId') jobId: string,
    @Body() body: { leaseToken?: unknown; leaseSeconds?: unknown },
  ) {
    return this.queuesService.renewLease(req.authSession!.user.id, workspaceId, queueId, jobId, body);
  }

  @Post(':queueId/jobs/:jobId/ack')
  @HttpCode(HttpStatus.OK)
  acknowledgeJob(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('queueId') queueId: string,
    @Param('jobId') jobId: string,
    @Body() body: { leaseToken?: unknown; result?: unknown },
  ) {
    return this.queuesService.acknowledgeJob(
      req.authSession!.user.id,
      workspaceId,
      queueId,
      jobId,
      body,
    );
  }

  @Post(':queueId/jobs/:jobId/fail')
  @HttpCode(HttpStatus.OK)
  failJob(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('queueId') queueId: string,
    @Param('jobId') jobId: string,
    @Body() body: { leaseToken?: unknown; errorCode?: unknown; errorMessage?: unknown },
  ) {
    return this.queuesService.failJob(req.authSession!.user.id, workspaceId, queueId, jobId, body);
  }

  @Post(':queueId/jobs/:jobId/retry')
  @HttpCode(HttpStatus.OK)
  retryJob(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('queueId') queueId: string,
    @Param('jobId') jobId: string,
  ) {
    return this.queuesService.retryJob(req.authSession!.user.id, workspaceId, queueId, jobId);
  }

  @Post(':queueId/jobs/:jobId/cancel')
  @HttpCode(HttpStatus.OK)
  cancelJob(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('queueId') queueId: string,
    @Param('jobId') jobId: string,
  ) {
    return this.queuesService.cancelJob(req.authSession!.user.id, workspaceId, queueId, jobId);
  }

  @Post(':queueId/backlog/cancel')
  @HttpCode(HttpStatus.OK)
  cancelBacklog(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('queueId') queueId: string,
    @Body() body: { name?: unknown; status?: unknown; olderThanHours?: unknown; confirm?: unknown; reason?: unknown },
  ) {
    return this.queuesService.cancelBacklog(req.authSession!.user.id, workspaceId, queueId, body);
  }

  @Delete(':queueId')
  @HttpCode(HttpStatus.ACCEPTED)
  deleteQueue(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('queueId') queueId: string,
    @Body() body: { confirmName?: unknown },
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.queuesService.deleteQueue(
      req.authSession!.user.id,
      workspaceId,
      queueId,
      body?.confirmName,
      idempotencyKey?.trim() || undefined,
    );
  }
}
