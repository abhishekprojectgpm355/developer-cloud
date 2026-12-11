import { BadRequestException, Body, Controller, Delete, Get, Header, NotFoundException, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { fromNodeHeaders } from 'better-auth/node';
import { DatabaseService } from '../database/database.service';
import { ValkeyService } from '../valkey/valkey.service';
import { AuthGuard, type AuthenticatedRequest } from './auth.guard';
import { AuthService } from './auth.service';
import { validateAndNormalizeName } from './name-validation';

@Controller('users')
@UseGuards(AuthGuard)
export class UsersController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly valkeyService: ValkeyService,
    private readonly authService: AuthService,
  ) {}

  @Get('me')
  @Header('Cache-Control', 'no-store')
  getMe(@Req() req: AuthenticatedRequest) {
    const { user, session } = req.authSession!;
    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        emailVerified: user.emailVerified,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
      session: {
        id: session.id,
        expiresAt: session.expiresAt,
      },
    };
  }

  @Get('me/dev-verification')
  @Header('Cache-Control', 'no-store')
  async getDevVerification(@Req() req: AuthenticatedRequest) {
    if (process.env.NODE_ENV !== 'development') {
      throw new NotFoundException('Not found.');
    }
    const { user } = req.authSession!;
    if (user.emailVerified) {
      return { emailVerified: true, verificationUrl: null };
    }
    const verificationUrl = await this.valkeyService.get(`dev:verify:${user.id}`);
    return { emailVerified: false, verificationUrl };
  }

  @Post('me/request-verification')
  @Header('Cache-Control', 'no-store')
  async requestVerification(@Req() req: AuthenticatedRequest) {
    if (process.env.NODE_ENV !== 'development') {
      throw new NotFoundException('Not found.');
    }
    const { user } = req.authSession!;
    if (user.emailVerified) {
      return { emailVerified: true, verificationUrl: null };
    }
    const auth = await this.authService.getAuth();
    await auth.api.sendVerificationEmail({
      headers: fromNodeHeaders(req.headers),
      body: { email: user.email },
    });
    const verificationUrl = await this.valkeyService.get(`dev:verify:${user.id}`);
    return { emailVerified: false, verificationUrl };
  }

  @Patch('me')
  @Header('Cache-Control', 'no-store')
  async updateMe(@Req() req: AuthenticatedRequest, @Body() body: { name?: unknown }) {
    const check = validateAndNormalizeName(body?.name);
    if (!check.ok) {
      throw new BadRequestException(check.message);
    }

    const auth = await this.authService.getAuth();
    const { internalAdapter } = await auth.$context;
    const { id, name, email, emailVerified, createdAt, updatedAt } =
      await internalAdapter.updateUser(req.authSession!.user.id, { name: check.value });

    return { user: { id, name, email, emailVerified, createdAt, updatedAt } };
  }

  @Get('me/sessions')
  @Header('Cache-Control', 'no-store')
  async listMySessions(@Req() req: AuthenticatedRequest) {
    const auth = await this.authService.getAuth();
    const sessions = await auth.api.listSessions({ headers: fromNodeHeaders(req.headers) });
    const currentId = req.authSession!.session.id;
    return {
      sessions: sessions
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .map(({ id, ipAddress, userAgent, createdAt, updatedAt, expiresAt }) => ({
          id, ipAddress, userAgent, createdAt, updatedAt, expiresAt,
          isCurrent: id === currentId,
        })),
    };
  }

  @Delete('me/sessions/:sessionId')
  @Header('Cache-Control', 'no-store')
  async revokeMySession(
    @Req() req: AuthenticatedRequest,
    @Param('sessionId') sessionId: string,
  ) {
    const auth = await this.authService.getAuth();
    const headers = fromNodeHeaders(req.headers);
    const sessions = await auth.api.listSessions({ headers });
    const target = sessions.find(({ id }) => id === sessionId);
    if (!target) {
      throw new NotFoundException('Session not found.');
    }
    await auth.api.revokeSession({ headers, body: { token: target.token } });
    return { revoked: true, id: target.id };
  }

  @Get('me/security')
  @Header('Cache-Control', 'no-store')
  async getMySecurity(@Req() req: AuthenticatedRequest) {
    const prisma = await this.databaseService.getVerifiedClient();
    const userId = req.authSession!.user.id;
    const [activeSessions, auditEvents, userControl] = await Promise.all([
      prisma.session.count({ where: { userId, expiresAt: { gt: new Date() } } }),
      prisma.auditEvent.findMany({
        where: { actorUserId: userId },
        orderBy: { createdAt: 'desc' },
        take: 25,
        select: {
          id: true,
          workspaceId: true,
          action: true,
          targetType: true,
          targetId: true,
          createdAt: true,
        },
      }),
      prisma.userAccountControl?.findUnique({
        where: { userId },
        select: { status: true },
      }),
    ]);

    return {
      emailVerified: req.authSession!.user.emailVerified,
      mfaSupported: false,
      mfaStatus: 'ADMIN_ONLY_TOTP',
      accountStatus: userControl?.status ?? 'ACTIVE',
      activeSessions,
      recentSecurityActivity: auditEvents,
    };
  }
}
