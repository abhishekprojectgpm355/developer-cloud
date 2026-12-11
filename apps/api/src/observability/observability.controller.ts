import {
  Body,
  Controller,
  Delete,
  Get,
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
import { ObservabilityService } from './observability.service';

@Controller('workspaces/:workspaceId/observability')
@UseGuards(AuthGuard)
export class ObservabilityController {
  constructor(private readonly observabilityService: ObservabilityService) {}

  @Get('overview')
  getOverview(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Query('projectId') projectId?: string,
    @Query('environmentId') environmentId?: string,
  ) {
    return this.observabilityService.getOverview(req.authSession!.user.id, workspaceId, {
      projectId,
      environmentId,
    });
  }

  @Get('health')
  listResourceHealth(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Query('projectId') projectId?: string,
    @Query('environmentId') environmentId?: string,
  ) {
    return this.observabilityService.listResourceHealth(req.authSession!.user.id, workspaceId, {
      projectId,
      environmentId,
    });
  }

  @Get('resources/:resourceId/metrics')
  getResourceMetrics(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('resourceId') resourceId: string,
    @Query('metricKey') metricKey?: string,
    @Query('rangeHours') rangeHours?: string,
  ) {
    return this.observabilityService.getResourceMetrics(
      req.authSession!.user.id,
      workspaceId,
      resourceId,
      { metricKey, rangeHours },
    );
  }

  @Get('logs')
  listLogs(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Query('projectId') projectId?: string,
    @Query('environmentId') environmentId?: string,
    @Query('resourceId') resourceId?: string,
    @Query('serviceType') serviceType?: string,
    @Query('severity') severity?: string,
    @Query('search') search?: string,
    @Query('rangeHours') rangeHours?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.observabilityService.listLogs(req.authSession!.user.id, workspaceId, {
      projectId,
      environmentId,
      resourceId,
      serviceType,
      severity,
      search,
      rangeHours,
      limit,
      offset,
    });
  }

  @Get('alerts/rules')
  listAlertRules(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
  ) {
    return this.observabilityService.listAlertRules(req.authSession!.user.id, workspaceId);
  }

  @Post('alerts/rules')
  createAlertRule(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Body()
    body: {
      name?: unknown;
      conditionType?: unknown;
      threshold?: unknown;
      resourceId?: unknown;
      evaluationIntervalSec?: unknown;
      sustainedSeconds?: unknown;
      cooldownSeconds?: unknown;
    },
  ) {
    return this.observabilityService.createAlertRule(req.authSession!.user.id, workspaceId, body);
  }

  @Patch('alerts/rules/:ruleId')
  updateAlertRule(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('ruleId') ruleId: string,
    @Body() body: { enabled?: unknown; threshold?: unknown; name?: unknown },
  ) {
    return this.observabilityService.updateAlertRule(
      req.authSession!.user.id,
      workspaceId,
      ruleId,
      body,
    );
  }

  @Delete('alerts/rules/:ruleId')
  deleteAlertRule(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('ruleId') ruleId: string,
  ) {
    return this.observabilityService.deleteAlertRule(req.authSession!.user.id, workspaceId, ruleId);
  }

  @Get('alerts/incidents')
  listIncidents(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Query('status') status?: string,
  ) {
    return this.observabilityService.listIncidents(req.authSession!.user.id, workspaceId, status);
  }

  @Post('alerts/incidents/:incidentId/acknowledge')
  @HttpCode(HttpStatus.OK)
  acknowledgeIncident(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('incidentId') incidentId: string,
  ) {
    return this.observabilityService.acknowledgeIncident(
      req.authSession!.user.id,
      workspaceId,
      incidentId,
    );
  }

  @Post('alerts/incidents/:incidentId/resolve')
  @HttpCode(HttpStatus.OK)
  resolveIncident(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('incidentId') incidentId: string,
  ) {
    return this.observabilityService.resolveIncident(
      req.authSession!.user.id,
      workspaceId,
      incidentId,
    );
  }

  @Patch('settings')
  updateSettings(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Body() body: { samplingIntervalSec?: unknown; retentionHours?: unknown },
  ) {
    return this.observabilityService.updateSettings(req.authSession!.user.id, workspaceId, body);
  }
}
