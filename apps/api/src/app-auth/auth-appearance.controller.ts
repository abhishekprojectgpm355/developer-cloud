import {
  BadRequestException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  Body,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { AuthAppearanceService } from './auth-appearance.service';

interface RawResponseLike {
  setHeader(name: string, value: string): void;
  send(body: Buffer): void;
}

@Controller('workspaces/:workspaceId/app-auth/:instanceId/appearance')
@UseGuards(AuthGuard)
export class AppAuthAppearanceController {
  constructor(private readonly appearanceService: AuthAppearanceService) {}

  @Get()
  getAppearance(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
  ) {
    return this.appearanceService.getAppearance(req.authSession!.user.id, workspaceId, instanceId);
  }

  @Put('draft')
  saveDraft(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Body() body: unknown,
  ) {
    return this.appearanceService.saveDraft(req.authSession!.user.id, workspaceId, instanceId, body);
  }

  @Post('publish')
  @HttpCode(HttpStatus.OK)
  publishAppearance(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Body() body?: unknown,
  ) {
    return this.appearanceService.publishAppearance(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      body,
    );
  }

  @Post('rollback')
  @HttpCode(HttpStatus.OK)
  rollbackAppearance(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
  ) {
    return this.appearanceService.rollbackAppearance(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
    );
  }

  @Post('restore-defaults')
  @HttpCode(HttpStatus.OK)
  restoreDefaults(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
  ) {
    return this.appearanceService.restoreDefaults(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
    );
  }

  @Post('assets')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 512 * 1024 },
    }),
  )
  uploadAsset(
    @Req() req: AuthenticatedRequest,
    @Param('workspaceId') workspaceId: string,
    @Param('instanceId') instanceId: string,
    @Query('kind') kind: string,
    @UploadedFile() file?: { buffer: Buffer; mimetype: string; size: number },
  ) {
    if (!file) {
      throw new BadRequestException('Image file is required.');
    }
    return this.appearanceService.uploadBrandingAsset(
      req.authSession!.user.id,
      workspaceId,
      instanceId,
      kind,
      file,
    );
  }
}

@Controller('public/auth-branding')
export class PublicAuthBrandingController {
  constructor(private readonly appearanceService: AuthAppearanceService) {}

  @Get(':authInstanceId/:assetId')
  async getPublishedAsset(
    @Param('authInstanceId') authInstanceId: string,
    @Param('assetId') assetId: string,
    @Res() res: RawResponseLike,
  ) {
    const asset = await this.appearanceService.getPublishedBrandingAsset(authInstanceId, assetId);
    res.setHeader('Content-Type', asset.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.send(asset.buffer);
  }
}
