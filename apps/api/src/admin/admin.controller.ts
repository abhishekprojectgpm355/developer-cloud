import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { AdminMfaService } from './admin-mfa.service';
import { AdminService } from './admin.service';
import {
  AdminMfaSetup,
  PlatformAdminGuard,
  PlatformRoles,
  type PlatformAdminRequest,
} from './platform-admin.guard';

@Controller('admin')
@UseGuards(AuthGuard, PlatformAdminGuard)
export class AdminController {
  constructor(
    private readonly adminService: AdminService,
    private readonly adminMfaService: AdminMfaService,
  ) {}

  @Get('me')
  @AdminMfaSetup()
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR', 'PLATFORM_AUDITOR')
  async getProfile(@Req() req: PlatformAdminRequest) {
    const profile = await this.adminService.getMyAdminProfile(req.authSession!.user.id);
    const { mfaRequired, mfaEnabled, mfaVerified } = req.platformAdmin!;
    return { ...profile, mfaEnforced: mfaRequired, mfaEnabled, mfaVerified };
  }

  @Post('mfa/enroll')
  @AdminMfaSetup()
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR', 'PLATFORM_AUDITOR')
  enrollMfa(@Req() req: PlatformAdminRequest) {
    return this.adminMfaService.enrollMfa(req.authSession!.user.id, req.authSession!.user.email);
  }

  @Post('mfa/verify')
  @AdminMfaSetup()
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR', 'PLATFORM_AUDITOR')
  verifyMfa(@Req() req: PlatformAdminRequest, @Body() body: { code?: string }) {
    return this.adminMfaService.verifyAndActivateMfa(
      req.authSession!.user.id,
      body?.code ?? '',
      req.authSession!.session.id,
    );
  }

  @Post('mfa/regenerate-recovery')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR', 'PLATFORM_AUDITOR')
  regenerateRecoveryCodes(@Req() req: PlatformAdminRequest) {
    return this.adminMfaService.regenerateRecoveryCodes(req.authSession!.user.id);
  }

  @Get('overview')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR', 'PLATFORM_AUDITOR')
  getOverview() {
    return this.adminService.getOverview();
  }

  @Get('users')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR', 'PLATFORM_AUDITOR')
  listUsers(
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.adminService.listUsers(
      q,
      page ? Number(page) : 1,
      pageSize ? Number(pageSize) : 20,
    );
  }

  @Get('users/:userId')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR', 'PLATFORM_AUDITOR')
  getUser(@Param('userId') userId: string) {
    return this.adminService.getUser(userId);
  }

  @Get('users/:userId/usage')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR', 'PLATFORM_AUDITOR')
  getUserUsage(@Param('userId') userId: string) {
    return this.adminService.getUserUsage(userId);
  }

  @Post('users/:userId/suspend')
  @HttpCode(HttpStatus.OK)
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN')
  suspendUser(
    @Req() req: PlatformAdminRequest,
    @Param('userId') userId: string,
    @Body() body: { reason?: unknown },
  ) {
    return this.adminService.suspendUser(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      userId,
      body?.reason,
    );
  }

  @Post('users/:userId/restore')
  @HttpCode(HttpStatus.OK)
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN')
  restoreUser(
    @Req() req: PlatformAdminRequest,
    @Param('userId') userId: string,
    @Body() body: { reason?: unknown },
  ) {
    return this.adminService.restoreUser(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      userId,
      body?.reason,
    );
  }

  @Post('users/:userId/revoke-sessions')
  @HttpCode(HttpStatus.OK)
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN')
  revokeUserSessions(
    @Req() req: PlatformAdminRequest,
    @Param('userId') userId: string,
    @Body() body: { reason?: unknown },
  ) {
    return this.adminService.revokeUserSessions(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      userId,
      body?.reason,
    );
  }

  @Get('workspaces')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR', 'PLATFORM_AUDITOR')
  listWorkspaces(
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.adminService.listWorkspaces(
      q,
      page ? Number(page) : 1,
      pageSize ? Number(pageSize) : 20,
    );
  }

  @Get('workspaces/:workspaceId')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR', 'PLATFORM_AUDITOR')
  getWorkspace(@Param('workspaceId') workspaceId: string) {
    return this.adminService.getWorkspace(workspaceId);
  }

  @Post('workspaces/:workspaceId/suspend')
  @HttpCode(HttpStatus.OK)
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN')
  suspendWorkspace(
    @Req() req: PlatformAdminRequest,
    @Param('workspaceId') workspaceId: string,
    @Body() body: { reason?: unknown },
  ) {
    return this.adminService.suspendWorkspace(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      workspaceId,
      body?.reason,
    );
  }

  @Post('workspaces/:workspaceId/restore')
  @HttpCode(HttpStatus.OK)
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN')
  restoreWorkspace(
    @Req() req: PlatformAdminRequest,
    @Param('workspaceId') workspaceId: string,
    @Body() body: { reason?: unknown },
  ) {
    return this.adminService.restoreWorkspace(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      workspaceId,
      body?.reason,
    );
  }

  @Get('plans')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR', 'PLATFORM_AUDITOR')
  listPlans() {
    return this.adminService.listPlans();
  }

  @Put('workspaces/:workspaceId/plan')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN')
  assignWorkspacePlan(
    @Req() req: PlatformAdminRequest,
    @Param('workspaceId') workspaceId: string,
    @Body() body: { planCode?: unknown; versionNumber?: unknown; reason?: unknown },
  ) {
    return this.adminService.assignWorkspacePlan(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      workspaceId,
      body,
    );
  }

  @Post('workspaces/:workspaceId/overrides')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN')
  createEntitlementOverride(
    @Req() req: PlatformAdminRequest,
    @Param('workspaceId') workspaceId: string,
    @Body()
    body: {
      resourceType?: unknown;
      maxTotalResources?: unknown;
      maxCount?: unknown;
      maxStorageMb?: unknown;
      maxMemoryMb?: unknown;
      maxCpuMillicores?: unknown;
      expiresAt?: unknown;
      reason?: unknown;
    },
  ) {
    return this.adminService.createEntitlementOverride(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      workspaceId,
      body,
    );
  }

  @Delete('overrides/:overrideId')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN')
  revokeEntitlementOverride(
    @Req() req: PlatformAdminRequest,
    @Param('overrideId') overrideId: string,
    @Body() body: { reason?: unknown },
  ) {
    return this.adminService.revokeEntitlementOverride(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      overrideId,
      body?.reason,
    );
  }

  @Get('service-availability')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR', 'PLATFORM_AUDITOR')
  listServiceAvailability() {
    return this.adminService.listServiceAvailability();
  }

  @Put('service-availability/:resourceType')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR')
  updateServiceAvailability(
    @Req() req: PlatformAdminRequest,
    @Param('resourceType') resourceType: string,
    @Body() body: { state?: unknown; message?: unknown; reason?: unknown },
  ) {
    return this.adminService.updateServiceAvailability(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      resourceType,
      body,
    );
  }

  @Get('capacity')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR', 'PLATFORM_AUDITOR')
  getCapacityOverview() {
    return this.adminService.getCapacityOverview();
  }

  @Put('capacity/:resourceType')
  @PlatformRoles('PLATFORM_OWNER')
  updateCapacityConfig(
    @Req() req: PlatformAdminRequest,
    @Param('resourceType') resourceType: string,
    @Body()
    body: {
      maxGlobalCount?: unknown;
      maxGlobalStorageMb?: unknown;
      maxGlobalMemoryMb?: unknown;
      maxGlobalCpuMillicores?: unknown;
      reason?: unknown;
    },
  ) {
    return this.adminService.updateCapacityConfig(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      resourceType,
      body,
    );
  }

  @Get('health')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR', 'PLATFORM_AUDITOR')
  getServiceHealth() {
    return this.adminService.getServiceHealth();
  }

  @Get('operations')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR', 'PLATFORM_AUDITOR')
  listOperations(
    @Query('resourceType') resourceType?: string,
    @Query('workspaceId') workspaceId?: string,
    @Query('status') status?: string,
    @Query('type') type?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.adminService.listOperations({
      resourceType,
      workspaceId,
      status,
      type,
      page: page ? Number(page) : 1,
      pageSize: pageSize ? Number(pageSize) : 20,
    });
  }

  @Post('operations/:operationId/retry')
  @HttpCode(HttpStatus.ACCEPTED)
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR')
  retryOperation(
    @Req() req: PlatformAdminRequest,
    @Param('operationId') operationId: string,
    @Body() body: { reason?: unknown },
  ) {
    return this.adminService.retryOperation(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      operationId,
      body?.reason,
    );
  }

  @Get('roles')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_AUDITOR')
  listAdminMembers() {
    return this.adminService.listAdminMembers();
  }

  @Post('roles')
  @PlatformRoles('PLATFORM_OWNER')
  grantAdminRole(
    @Req() req: PlatformAdminRequest,
    @Body() body: { email?: unknown; role?: unknown; reason?: unknown },
  ) {
    return this.adminService.grantAdminRole(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      body,
    );
  }

  @Delete('roles/:memberId')
  @PlatformRoles('PLATFORM_OWNER')
  revokeAdminRole(
    @Req() req: PlatformAdminRequest,
    @Param('memberId') memberId: string,
    @Body() body: { reason?: unknown },
  ) {
    return this.adminService.revokeAdminRole(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      memberId,
      body?.reason,
    );
  }

  @Get('audit')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR', 'PLATFORM_AUDITOR')
  listAuditEvents(
    @Query('action') action?: string,
    @Query('targetType') targetType?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.adminService.listAuditEvents({
      action,
      targetType,
      page: page ? Number(page) : 1,
      pageSize: pageSize ? Number(pageSize) : 25,
    });
  }
}
