import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { ApiKeysService } from './api-keys.service';

@Controller()
@UseGuards(AuthGuard)
export class ApiKeysController {
  constructor(private readonly apiKeysService: ApiKeysService) {}

  @Get('whoami')
  @Header('Cache-Control', 'no-store')
  whoami(@Req() req: AuthenticatedRequest) {
    const email = req.authSession!.user.email;
    const isServiceAccount = email.endsWith('@service-account.devcloud.internal');
    return {
      principalType: isServiceAccount
        ? 'SERVICE_ACCOUNT'
        : (req.authSession?.principalType ?? 'SESSION'),
      user: {
        id: req.authSession!.user.id,
        name: req.authSession!.user.name,
        email,
        emailVerified: req.authSession!.user.emailVerified,
      },
      apiKey: req.authSession?.apiKey ?? null,
    };
  }

  @Get('workspaces/:workspaceId/api-keys/scopes')
  listScopes() {
    return this.apiKeysService.listAvailableScopes();
  }

  @Get('workspaces/:workspaceId/api-keys')
  @Header('Cache-Control', 'no-store')
  listKeys(@Req() req: AuthenticatedRequest, @Param('workspaceId') workspaceId: string) {
    return this.apiKeysService.listKeys(req.authSession!.user.id, workspaceId);
  }

  @Post('workspaces/:workspaceId/api-keys')
  @Header('Cache-Control', 'no-store')
  createKey(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Body()
    body: {
      name?: unknown;
      description?: unknown;
      projectId?: unknown;
      environmentId?: unknown;
      scopes?: unknown;
      expiresInDays?: unknown;
    },
  ) {
    return this.apiKeysService.createKey(req.authSession!.user.id, workspaceId, body);
  }

  @Patch('workspaces/:workspaceId/api-keys/:keyId')
  @Header('Cache-Control', 'no-store')
  updateKey(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('keyId') keyId: string,
    @Body() body: { name?: unknown; description?: unknown; scopes?: unknown },
  ) {
    return this.apiKeysService.updateKey(req.authSession!.user.id, workspaceId, keyId, body);
  }

  @Post('workspaces/:workspaceId/api-keys/:keyId/rotate')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  rotateKey(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('keyId') keyId: string,
  ) {
    return this.apiKeysService.rotateKey(req.authSession!.user.id, workspaceId, keyId);
  }

  @Post('workspaces/:workspaceId/api-keys/:keyId/revoke')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  revokeKey(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('keyId') keyId: string,
  ) {
    return this.apiKeysService.revokeKey(req.authSession!.user.id, workspaceId, keyId);
  }

  @Get('workspaces/:workspaceId/service-accounts')
  @Header('Cache-Control', 'no-store')
  listServiceAccounts(@Req() req: AuthenticatedRequest, @Param('workspaceId') workspaceId: string) {
    return this.apiKeysService.listServiceAccounts(req.authSession!.user.id, workspaceId);
  }

  @Post('workspaces/:workspaceId/service-accounts')
  @Header('Cache-Control', 'no-store')
  createServiceAccount(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Body()
    body: {
      name?: unknown;
      role?: unknown;
      projectId?: unknown;
      environmentId?: unknown;
      scopes?: unknown;
      expiresInDays?: unknown;
    },
  ) {
    return this.apiKeysService.createServiceAccount(req.authSession!.user.id, workspaceId, body);
  }

  @Post('workspaces/:workspaceId/service-accounts/:serviceAccountId/revoke')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  revokeServiceAccount(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('serviceAccountId') serviceAccountId: string,
  ) {
    return this.apiKeysService.revokeServiceAccount(
      req.authSession!.user.id,
      workspaceId,
      serviceAccountId,
    );
  }
}
