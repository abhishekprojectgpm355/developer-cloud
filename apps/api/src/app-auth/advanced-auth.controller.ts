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
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { RealmSecurityPolicyInput } from '@cloud/provisioning';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { AdvancedAuthService } from './advanced-auth.service';

@Controller('workspaces/:workspaceId/auth/instances/:instanceId/advanced')
@UseGuards(AuthGuard)
export class AdvancedAuthController {
  constructor(private readonly advancedAuth: AdvancedAuthService) {}

  // Identity Providers
  @Get('identity-providers')
  listIdentityProviders(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
  ) {
    return this.advancedAuth.listIdentityProviders(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
    );
  }

  @Put('identity-providers')
  upsertIdentityProvider(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Body()
    body: {
      providerType?: 'GOOGLE' | 'GITHUB' | 'OIDC';
      alias?: string;
      displayName?: string;
      enabled?: boolean;
      clientId?: string;
      clientSecret?: string;
      issuerUrl?: string;
      authorizationUrl?: string;
      tokenUrl?: string;
      jwksUrl?: string;
      userInfoUrl?: string;
      scopes?: string;
    },
  ) {
    return this.advancedAuth.upsertIdentityProvider(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      body,
    );
  }

  @Delete('identity-providers/:idpId')
  deleteIdentityProvider(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Param('idpId') idpId: string,
  ) {
    return this.advancedAuth.deleteIdentityProvider(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      idpId,
    );
  }

  // Email Templates
  @Get('email-templates')
  getEmailTemplates(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
  ) {
    return this.advancedAuth.getEmailTemplates(req.authSession!.user.id, workspaceId, instanceId);
  }

  @Put('email-templates/draft')
  saveEmailTemplatesDraft(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Body() body: unknown,
  ) {
    return this.advancedAuth.saveEmailTemplatesDraft(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      body,
    );
  }

  @Post('email-templates/publish')
  @HttpCode(HttpStatus.OK)
  publishEmailTemplates(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Body() body?: unknown,
  ) {
    return this.advancedAuth.publishEmailTemplates(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      body,
    );
  }

  @Post('email-templates/rollback')
  @HttpCode(HttpStatus.OK)
  rollbackEmailTemplates(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
  ) {
    return this.advancedAuth.rollbackEmailTemplates(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
    );
  }

  @Post('email-templates/restore-defaults')
  @HttpCode(HttpStatus.OK)
  restoreDefaultEmailTemplates(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
  ) {
    return this.advancedAuth.restoreDefaultEmailTemplates(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
    );
  }

  // Security Policies
  @Get('security-policy')
  getSecurityPolicy(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
  ) {
    return this.advancedAuth.getSecurityPolicy(req.authSession!.user.id, workspaceId, instanceId);
  }

  @Put('security-policy')
  updateSecurityPolicy(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Body() body: RealmSecurityPolicyInput,
  ) {
    return this.advancedAuth.updateSecurityPolicy(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      body,
    );
  }

  // Advanced Users, Roles & Sessions
  @Get('users')
  listUsersAdvanced(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Query('search') search?: string,
    @Query('first') first?: string,
    @Query('max') max?: string,
  ) {
    return this.advancedAuth.listUsersAdvanced(req.authSession!.user.id, workspaceId, instanceId, {
      search,
      first: first ? Number(first) : undefined,
      max: max ? Number(max) : undefined,
    });
  }

  @Patch('users/:kcUserId')
  updateUserAdvanced(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Param('kcUserId') kcUserId: string,
    @Body()
    body: {
      enabled?: boolean;
      emailVerified?: boolean;
      firstName?: string;
      lastName?: string;
      requiredActions?: string[];
      attributes?: Record<string, string[]>;
    },
  ) {
    return this.advancedAuth.updateUserAdvanced(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      kcUserId,
      body,
    );
  }

  @Get('roles')
  listRealmRoles(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
  ) {
    return this.advancedAuth.listRealmRoles(req.authSession!.user.id, workspaceId, instanceId);
  }

  @Post('roles')
  createRealmRole(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Body() body: { name?: string; description?: string },
  ) {
    return this.advancedAuth.createRealmRole(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      body,
    );
  }

  @Get('users/:kcUserId/roles')
  getUserRealmRoles(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Param('kcUserId') kcUserId: string,
  ) {
    return this.advancedAuth.getUserRealmRoles(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      kcUserId,
    );
  }

  @Post('users/:kcUserId/roles')
  @HttpCode(HttpStatus.OK)
  setUserRealmRole(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Param('kcUserId') kcUserId: string,
    @Body() body: { roleName?: string; action?: 'assign' | 'remove' },
  ) {
    return this.advancedAuth.setUserRealmRole(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      kcUserId,
      body,
    );
  }

  @Get('users/:kcUserId/sessions')
  listUserSessions(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Param('kcUserId') kcUserId: string,
  ) {
    return this.advancedAuth.listUserSessions(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      kcUserId,
    );
  }

  @Get('sessions')
  listRealmSessions(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
  ) {
    return this.advancedAuth.listRealmSessions(req.authSession!.user.id, workspaceId, instanceId);
  }

  @Delete('sessions/:sessionId')
  revokeSession(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Param('sessionId') sessionId: string,
  ) {
    return this.advancedAuth.revokeSession(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      sessionId,
    );
  }

  @Post('users/:kcUserId/sessions/revoke-all')
  @HttpCode(HttpStatus.OK)
  revokeAllUserSessions(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Param('kcUserId') kcUserId: string,
  ) {
    return this.advancedAuth.revokeAllUserSessions(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      kcUserId,
    );
  }

  // Analytics & Integration
  @Get('analytics')
  getAnalytics(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Query('max') max?: string,
  ) {
    return this.advancedAuth.getAnalyticsAndEvents(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      max ? Number(max) : 50,
    );
  }

  @Get('integration')
  getIntegrationGuide(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
  ) {
    return this.advancedAuth.getIntegrationGuide(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
    );
  }
}
