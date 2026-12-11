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
import { SchedulesService } from './schedules.service';

@Controller('workspaces/:workspaceId/schedules')
@UseGuards(AuthGuard)
export class SchedulesController {
  constructor(private readonly schedulesService: SchedulesService) {}

  @Get('presets')
  listPresets() {
    return this.schedulesService.listPresets();
  }

  @Get()
  listSchedules(@Req() req: AuthenticatedRequest, @Param('workspaceId') workspaceId: string) {
    return this.schedulesService.listSchedules(req.authSession!.user.id, workspaceId);
  }

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  createSchedule(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Body()
    body: {
      projectId?: unknown;
      environmentId?: unknown;
      name?: unknown;
      preset?: unknown;
      cronExpression?: unknown;
      timezone?: unknown;
      targetType?: unknown;
      targetQueueId?: unknown;
      targetJobName?: unknown;
      targetPayload?: unknown;
    },
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.schedulesService.createSchedule(
      req.authSession!.user.id,
      workspaceId,
      body,
      idempotencyKey?.trim() || undefined,
    );
  }

  @Get(':scheduleId')
  getSchedule(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('scheduleId') scheduleId: string,
  ) {
    return this.schedulesService.getSchedule(req.authSession!.user.id, workspaceId, scheduleId);
  }

  @Patch(':scheduleId')
  updateSchedule(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('scheduleId') scheduleId: string,
    @Body()
    body: {
      cronExpression?: unknown;
      timezone?: unknown;
      targetQueueId?: unknown;
      targetJobName?: unknown;
      targetPayload?: unknown;
      overlapPolicy?: unknown;
      missedPolicy?: unknown;
      maxRetries?: unknown;
      timeoutSeconds?: unknown;
    },
  ) {
    return this.schedulesService.updateSchedule(
      req.authSession!.user.id,
      workspaceId,
      scheduleId,
      body,
    );
  }

  @Post(':scheduleId/enable')
  @HttpCode(HttpStatus.OK)
  enableSchedule(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('scheduleId') scheduleId: string,
  ) {
    return this.schedulesService.setEnabled(req.authSession!.user.id, workspaceId, scheduleId, true);
  }

  @Post(':scheduleId/disable')
  @HttpCode(HttpStatus.OK)
  disableSchedule(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('scheduleId') scheduleId: string,
  ) {
    return this.schedulesService.setEnabled(req.authSession!.user.id, workspaceId, scheduleId, false);
  }

  @Post(':scheduleId/run-now')
  @HttpCode(HttpStatus.OK)
  runNow(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('scheduleId') scheduleId: string,
  ) {
    return this.schedulesService.runNow(req.authSession!.user.id, workspaceId, scheduleId);
  }

  @Get(':scheduleId/runs')
  listRuns(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('scheduleId') scheduleId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.schedulesService.listRuns(
      req.authSession!.user.id,
      workspaceId,
      scheduleId,
      page ? Number(page) : 1,
      limit ? Number(limit) : 20,
    );
  }

  @Delete(':scheduleId')
  @HttpCode(HttpStatus.ACCEPTED)
  deleteSchedule(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('scheduleId') scheduleId: string,
    @Body() body: { confirmName?: unknown },
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.schedulesService.deleteSchedule(
      req.authSession!.user.id,
      workspaceId,
      scheduleId,
      body?.confirmName,
      idempotencyKey?.trim() || undefined,
    );
  }
}
