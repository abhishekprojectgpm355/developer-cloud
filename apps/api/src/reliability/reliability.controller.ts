import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import {
  PlatformAdminGuard,
  PlatformRoles,
  type PlatformAdminRequest,
} from '../admin/platform-admin.guard';
import { PlatformBackupService } from './platform-backup.service';
import { OperationsReliabilityService } from './operations-reliability.service';

@Controller()
export class ReliabilityController {
  constructor(
    private readonly backupService: PlatformBackupService,
    private readonly opsService: OperationsReliabilityService,
  ) {}

  @Get('status/summary')
  getStatusPageSummary() {
    return this.opsService.getStatusPageData();
  }

  @Get('admin/operations/health')
  @UseGuards(AuthGuard, PlatformAdminGuard)
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR', 'PLATFORM_AUDITOR')
  getHealthMatrix() {
    return this.opsService.getPlatformHealthMatrix();
  }

  @Get('admin/operations/backups')
  @UseGuards(AuthGuard, PlatformAdminGuard)
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR', 'PLATFORM_AUDITOR')
  getBackupOverview() {
    return this.backupService.getBackupOverview();
  }

  @Post('admin/operations/backups/execute')
  @UseGuards(AuthGuard, PlatformAdminGuard)
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR')
  executeBackup(
    @Req() req: PlatformAdminRequest,
    @Body()
    body: {
      policyName: string;
      targetRef?: string;
      idempotencyKey?: string;
      isDisposableFixture?: boolean;
      reason: string;
    },
  ) {
    return this.backupService.executeBackup(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      body,
    );
  }

  @Post('admin/operations/backups/:executionId/verify')
  @UseGuards(AuthGuard, PlatformAdminGuard)
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR')
  verifyBackup(
    @Req() req: PlatformAdminRequest,
    @Param('executionId') executionId: string,
  ) {
    return this.backupService.verifyExecution(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      executionId,
    );
  }

  @Post('admin/operations/backups/retention')
  @UseGuards(AuthGuard, PlatformAdminGuard)
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN')
  runRetention(
    @Req() req: PlatformAdminRequest,
    @Body() body: { targetType: string; onlyDisposableFixtures?: boolean; reason: string },
  ) {
    return this.backupService.runRetentionCleanup(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      body,
    );
  }

  @Post('admin/operations/dr/start')
  @UseGuards(AuthGuard, PlatformAdminGuard)
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN')
  startDr(
    @Req() req: PlatformAdminRequest,
    @Body()
    body: {
      mode: 'DRY_RUN_PREFLIGHT' | 'ISOLATED_DRILL' | 'PRODUCTION_RECOVERY';
      confirmProductionRecovery?: boolean;
      idempotencyKey?: string;
    },
  ) {
    return this.backupService.startDrWorkflow(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      body,
    );
  }

  @Post('admin/operations/dr/:runId/stages/:stageNumber/complete')
  @UseGuards(AuthGuard, PlatformAdminGuard)
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN')
  advanceDrStage(
    @Req() req: PlatformAdminRequest,
    @Param('runId') runId: string,
    @Param('stageNumber') stageNumber: string,
    @Body() body?: { note?: string },
  ) {
    return this.backupService.advanceDrStage(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      runId,
      Number(stageNumber),
      body?.note,
    );
  }

  @Get('admin/operations/alerts')
  @UseGuards(AuthGuard, PlatformAdminGuard)
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR', 'PLATFORM_AUDITOR')
  listAlerts(@Query('status') status?: string) {
    return this.opsService.listAlerts(status);
  }

  @Post('admin/operations/alerts/evaluate')
  @UseGuards(AuthGuard, PlatformAdminGuard)
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR')
  evaluateAlerts() {
    return this.opsService.evaluateOperationalAlerts();
  }

  @Post('admin/operations/alerts/:alertId/ack')
  @UseGuards(AuthGuard, PlatformAdminGuard)
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR')
  ackAlert(@Req() req: PlatformAdminRequest, @Param('alertId') alertId: string) {
    return this.opsService.acknowledgeAlert(req.authSession!.user.id, alertId);
  }

  @Post('admin/operations/alerts/:alertId/resolve')
  @UseGuards(AuthGuard, PlatformAdminGuard)
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR')
  resolveAlert(@Req() req: PlatformAdminRequest, @Param('alertId') alertId: string) {
    return this.opsService.resolveAlert(req.authSession!.user.id, alertId);
  }

  @Get('admin/operations/incidents')
  @UseGuards(AuthGuard, PlatformAdminGuard)
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR', 'PLATFORM_AUDITOR')
  listIncidents() {
    return this.opsService.listIncidents();
  }

  @Post('admin/operations/incidents')
  @UseGuards(AuthGuard, PlatformAdminGuard)
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR')
  createIncident(
    @Req() req: PlatformAdminRequest,
    @Body()
    body: {
      severity: 'MINOR' | 'MAJOR' | 'CRITICAL';
      affectedServices: string[];
      title: string;
      internalSummary: string;
      customerSafeSummary: string;
      isCustomerVisible?: boolean;
    },
  ) {
    return this.opsService.createIncident(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      body,
    );
  }

  @Post('admin/operations/incidents/:incidentId/updates')
  @UseGuards(AuthGuard, PlatformAdminGuard)
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR')
  addIncidentUpdate(
    @Req() req: PlatformAdminRequest,
    @Param('incidentId') incidentId: string,
    @Body()
    body: {
      status: 'INVESTIGATING' | 'IDENTIFIED' | 'MONITORING' | 'RESOLVED';
      internalNote: string;
      customerSafeNote: string;
    },
  ) {
    return this.opsService.addIncidentUpdate(req.authSession!.user.id, incidentId, body);
  }
}
