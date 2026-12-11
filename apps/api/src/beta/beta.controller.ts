import {
  Body,
  Controller,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Get,
  Param,
  Post,
  Put,
  Req,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { createAuthClientAddressResolver } from '../auth/forwarded-client';
import { ValkeyService } from '../valkey/valkey.service';
import {
  PlatformAdminGuard,
  PlatformRoles,
  type PlatformAdminRequest,
} from '../admin/platform-admin.guard';
import { BetaService, type ProductionFeatureGates } from './beta.service';

@Controller('beta')
export class BetaPublicController {
  private readonly clientAddress = createAuthClientAddressResolver(process.env.AUTH_TRUSTED_PROXY_CIDRS ?? '');

  constructor(
    private readonly betaService: BetaService,
    private readonly valkey: ValkeyService,
  ) {}

  @Get('status')
  getStatus() {
    return this.betaService.getPublicStatus();
  }

  @Post('invitations/redeem')
  @UseGuards(AuthGuard)
  redeemInvitation(@Req() req: AuthenticatedRequest, @Body() body: { token?: string }) {
    const { user } = req.authSession!;
    if (!user.emailVerified) throw new ForbiddenException('Verify your email before redeeming an invitation.');
    return this.betaService.redeemBetaInvitation(body.token ?? '', user.email, user.id);
  }

  @Post('abuse-reports')
  async submitAbuseReport(
    @Req() req: IncomingMessage,
    @Body()
    body: {
      reporterEmail?: string;
      targetType?: string;
      targetValue?: string;
      reason?: string;
    },
  ) {
    const address = this.clientAddress(req.socket.remoteAddress, req.headers['x-forwarded-for']) ?? 'unknown';
    const key = createHash('sha256').update(address).digest('hex');
    try {
      const perClient = await this.valkey.increment(`limits:abuse-report:client:${key}`, 600);
      if (perClient > 5 || await this.valkey.increment('limits:abuse-report:platform', 600) > 100) {
        throw new HttpException('Too many reports. Try again later.', HttpStatus.TOO_MANY_REQUESTS);
      }
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Report submission is temporarily unavailable.');
    }

    const report = await this.betaService.submitAbuseReport({
      reporterEmail: body?.reporterEmail,
      targetType: body?.targetType ?? '',
      targetValue: body?.targetValue ?? '',
      reason: body?.reason ?? '',
    });
    return { accepted: true, id: report.id };
  }
}

@Controller('admin/beta')
@UseGuards(AuthGuard, PlatformAdminGuard)
export class AdminBetaController {
  constructor(private readonly betaService: BetaService) {}

  @Get('overview')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_OPERATOR', 'PLATFORM_AUDITOR')
  getOverview() {
    return this.betaService.getAdminBetaOverview();
  }

  @Put('controls')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN')
  updateControls(
    @Req() req: PlatformAdminRequest,
    @Body()
    body: {
      inviteOnlyRegistration?: boolean;
      requireVerifiedEmail?: boolean;
      maxBetaUsers?: number;
      maxWorkspacesPerUser?: number;
      emergencyAdmissionFrozen?: boolean;
      featureGates?: Partial<ProductionFeatureGates>;
      reason: string;
    },
  ) {
    return this.betaService.updateBetaControls(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      body,
    );
  }

  @Post('invitations')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN')
  createInvitation(
    @Req() req: PlatformAdminRequest,
    @Body() body: { email: string; expiresInDays?: number; note?: string; reason: string },
  ) {
    return this.betaService.createBetaInvitation(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      body,
    );
  }

  @Post('invitations/:invitationId/revoke')
  @PlatformRoles('PLATFORM_OWNER', 'PLATFORM_ADMIN')
  revokeInvitation(
    @Req() req: PlatformAdminRequest,
    @Param('invitationId') invitationId: string,
    @Body() body: { reason: string },
  ) {
    return this.betaService.revokeBetaInvitation(
      req.authSession!.user.id,
      req.platformAdmin!.role,
      invitationId,
      body.reason,
    );
  }
}
