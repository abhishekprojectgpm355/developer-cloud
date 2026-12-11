import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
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
import { SecretsService } from './secrets.service';

@Controller('workspaces/:workspaceId/secrets')
@UseGuards(AuthGuard)
export class SecretsController {
  constructor(private readonly secretsService: SecretsService) {}

  @Get()
  listSecrets(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Query('projectId') projectId?: string,
    @Query('environmentId') environmentId?: string,
  ) {
    return this.secretsService.listSecrets(req.authSession!.user.id, workspaceId, {
      projectId,
      environmentId,
    });
  }

  @Post()
  createSecret(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Body()
    body: {
      projectId?: unknown;
      environmentId?: unknown;
      name?: unknown;
      value?: unknown;
      description?: unknown;
      rotationIntervalDays?: unknown;
    },
  ) {
    return this.secretsService.createSecret(req.authSession!.user.id, workspaceId, body);
  }

  @Get(':secretId')
  getSecretDetail(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('secretId') secretId: string,
  ) {
    return this.secretsService.getSecretDetail(req.authSession!.user.id, workspaceId, secretId);
  }

  @Patch(':secretId')
  updateSecret(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('secretId') secretId: string,
    @Body() body: { value?: unknown; description?: unknown; rotationIntervalDays?: unknown },
  ) {
    return this.secretsService.updateSecretValue(
      req.authSession!.user.id,
      workspaceId,
      secretId,
      body,
    );
  }

  @Post(':secretId/retrieve')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  retrieveSecretValue(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('secretId') secretId: string,
    @Body() body: { version?: unknown },
  ) {
    return this.secretsService.retrieveSecretValue(
      req.authSession!.user.id,
      workspaceId,
      secretId,
      body?.version !== undefined ? Number(body.version) : undefined,
    );
  }

  @Post(':secretId/versions/:version/restore')
  @HttpCode(HttpStatus.OK)
  restoreVersion(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('secretId') secretId: string,
    @Param('version') version: string,
  ) {
    return this.secretsService.restoreSecretVersion(
      req.authSession!.user.id,
      workspaceId,
      secretId,
      Number(version),
    );
  }

  @Post(':secretId/bindings')
  bindToTarget(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('secretId') secretId: string,
    @Body() body: { targetType?: unknown; targetId?: unknown; envVarName?: unknown; pinnedVersion?: unknown },
  ) {
    return this.secretsService.bindSecretToTarget(
      req.authSession!.user.id,
      workspaceId,
      secretId,
      body,
    );
  }

  @Delete(':secretId/bindings/:bindingId')
  unbindSecret(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('secretId') secretId: string,
    @Param('bindingId') bindingId: string,
  ) {
    return this.secretsService.unbindSecret(
      req.authSession!.user.id,
      workspaceId,
      secretId,
      bindingId,
    );
  }

  @Post(':secretId/rotate')
  @HttpCode(HttpStatus.OK)
  rotateSecret(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('secretId') secretId: string,
    @Body() body: { value?: unknown },
  ) {
    return this.secretsService.rotateSecret(
      req.authSession!.user.id,
      workspaceId,
      secretId,
      body,
    );
  }

  @Post(':secretId/revoke')
  @HttpCode(HttpStatus.OK)
  revokeSecret(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('secretId') secretId: string,
  ) {
    return this.secretsService.revokeSecret(req.authSession!.user.id, workspaceId, secretId);
  }

  @Delete(':secretId')
  deleteSecret(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('secretId') secretId: string,
    @Body() body: { confirmName?: unknown },
  ) {
    return this.secretsService.deleteSecret(
      req.authSession!.user.id,
      workspaceId,
      secretId,
      body?.confirmName,
    );
  }
}
