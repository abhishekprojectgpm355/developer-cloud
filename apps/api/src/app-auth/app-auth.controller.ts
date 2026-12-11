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
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { AppAuthService } from './app-auth.service';
import { EmailDeliveryService } from './email-delivery.service';

@Controller('workspaces/:workspaceId/app-auth')
@UseGuards(AuthGuard)
export class AppAuthController {
  constructor(
    private readonly appAuthService: AppAuthService,
    private readonly emailDeliveryService: EmailDeliveryService,
  ) {}

  @Get()
  listInstances(@Req() req: AuthenticatedRequest, @Param('workspaceId') workspaceId: string) {
    return this.appAuthService.listInstances(req.authSession!.user.id, workspaceId);
  }

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  createInstance(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Body()
    body: {
      projectId?: unknown;
      environmentId?: unknown;
      name?: unknown;
      slug?: unknown;
      provider?: unknown;
    },
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.appAuthService.createInstance(
      req.authSession!.user.id,
      workspaceId,
      body,
      idempotencyKey?.trim() || undefined,
    );
  }

  @Get(':instanceId')
  getInstance(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
  ) {
    return this.appAuthService.getInstance(req.authSession!.user.id, workspaceId, instanceId);
  }

  @Patch(':instanceId')
  updateInstance(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Body()
    body: {
      displayName?: unknown;
      registrationAllowed?: unknown;
      passwordMinLength?: unknown;
      accessTokenLifespanSec?: unknown;
      ssoSessionIdleSec?: unknown;
      ssoSessionMaxSec?: unknown;
    },
  ) {
    return this.appAuthService.updateInstanceSettings(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      body,
    );
  }

  @Delete(':instanceId')
  @HttpCode(HttpStatus.ACCEPTED)
  deleteInstance(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Body() body: { confirmName?: unknown },
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.appAuthService.deleteInstance(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      body?.confirmName,
      idempotencyKey?.trim() || undefined,
    );
  }

  @Get(':instanceId/usage')
  getUsage(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
  ) {
    return this.appAuthService.getUsageObservations(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
    );
  }

  @Post(':instanceId/verify-token')
  @HttpCode(HttpStatus.OK)
  verifyToken(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Body() body: { token?: unknown },
  ) {
    return this.appAuthService.verifyAccessToken(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      body?.token,
    );
  }

  @Get(':instanceId/clients')
  listClients(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
  ) {
    return this.appAuthService.listClients(req.authSession!.user.id, workspaceId, instanceId);
  }

  @Post(':instanceId/clients')
  createClient(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Body()
    body: {
      clientId?: unknown;
      name?: unknown;
      clientType?: unknown;
      redirectUris?: unknown;
      webOrigins?: unknown;
    },
  ) {
    return this.appAuthService.createClient(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      body,
    );
  }

  @Patch(':instanceId/clients/:clientId')
  updateClient(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Param('clientId') clientId: string,
    @Body() body: { name?: unknown; redirectUris?: unknown; webOrigins?: unknown },
  ) {
    return this.appAuthService.updateClient(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      clientId,
      body,
    );
  }

  @Post(':instanceId/clients/:clientId/rotate-secret')
  @HttpCode(HttpStatus.OK)
  rotateClientSecret(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Param('clientId') clientId: string,
  ) {
    return this.appAuthService.rotateClientSecret(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      clientId,
    );
  }

  @Post(':instanceId/clients/:clientId/secret')
  @HttpCode(HttpStatus.OK)
  retrieveClientSecret(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Param('clientId') clientId: string,
  ) {
    return this.appAuthService.retrieveClientSecret(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      clientId,
    );
  }

  @Delete(':instanceId/clients/:clientId')
  deleteClient(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Param('clientId') clientId: string,
  ) {
    return this.appAuthService.deleteClient(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      clientId,
    );
  }

  @Get(':instanceId/users')
  listUsers(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Query('search') search?: string,
    @Query('first') first?: string,
    @Query('max') max?: string,
  ) {
    return this.appAuthService.listUsers(req.authSession!.user.id, workspaceId, instanceId, {
      search,
      first: first ? Number(first) : undefined,
      max: max ? Number(max) : undefined,
    });
  }

  @Post(':instanceId/users')
  createUser(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Body()
    body: {
      username?: unknown;
      email?: unknown;
      firstName?: unknown;
      lastName?: unknown;
      temporaryPassword?: unknown;
    },
  ) {
    return this.appAuthService.createUser(req.authSession!.user.id, workspaceId, instanceId, body);
  }

  @Patch(':instanceId/users/:kcUserId/status')
  setUserStatus(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Param('kcUserId') kcUserId: string,
    @Body() body: { enabled?: unknown },
  ) {
    return this.appAuthService.setUserEnabled(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      kcUserId,
      Boolean(body?.enabled),
    );
  }

  @Post(':instanceId/users/:kcUserId/reset-password')
  @HttpCode(HttpStatus.OK)
  resetUserPassword(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Param('kcUserId') kcUserId: string,
    @Body() body: { password?: unknown },
  ) {
    return this.appAuthService.resetUserPassword(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      kcUserId,
      body?.password,
    );
  }

  @Post(':instanceId/users/:kcUserId/logout')
  @HttpCode(HttpStatus.OK)
  logoutUserSessions(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Param('kcUserId') kcUserId: string,
  ) {
    return this.appAuthService.logoutUserSessions(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      kcUserId,
    );
  }

  @Delete(':instanceId/users/:kcUserId')
  deleteUser(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Param('kcUserId') kcUserId: string,
  ) {
    return this.appAuthService.deleteUser(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      kcUserId,
    );
  }

  @Get(':instanceId/email-settings')
  getEmailSettings(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
  ) {
    return this.emailDeliveryService.getEmailSettings(req.authSession!.user.id, workspaceId, instanceId);
  }

  @Put(':instanceId/email-settings')
  updateEmailSettings(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.emailDeliveryService.updateEmailSettings(req.authSession!.user.id, workspaceId, instanceId, body);
  }

  @Post(':instanceId/email/verification-request')
  @HttpCode(HttpStatus.OK)
  requestEmailVerification(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Body() body: { email?: unknown },
  ) {
    return this.emailDeliveryService.requestVerificationEmail(req.authSession!.user.id, workspaceId, instanceId, body?.email);
  }

  @Post(':instanceId/email/verify')
  @HttpCode(HttpStatus.OK)
  confirmEmailVerification(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Body() body: { token?: unknown },
  ) {
    return this.emailDeliveryService.confirmEmailVerification(req.authSession!.user.id, workspaceId, instanceId, body?.token);
  }

  @Post(':instanceId/email/forgot-password')
  @HttpCode(HttpStatus.OK)
  requestPasswordRecovery(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Body() body: { email?: unknown },
  ) {
    return this.emailDeliveryService.requestPasswordRecovery(req.authSession!.user.id, workspaceId, instanceId, body?.email);
  }

  @Post(':instanceId/email/reset-password')
  @HttpCode(HttpStatus.OK)
  completePasswordRecovery(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Body() body: { token?: unknown; newPassword?: unknown },
  ) {
    return this.emailDeliveryService.completePasswordRecovery(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      body?.token,
      body?.newPassword,
    );
  }
}
