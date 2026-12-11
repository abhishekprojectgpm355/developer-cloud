import { createHash, timingSafeEqual } from 'node:crypto';
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { IncomingMessage } from 'node:http';
import { resolveApiKeyRoutePolicy } from '../api-keys/api-key-scopes';
import { DatabaseService } from '../database/database.service';
import { ValkeyService } from '../valkey/valkey.service';
import { AuthService } from './auth.service';

export interface AuthenticatedSession {
  readonly principalType?: 'SESSION' | 'API_KEY';
  readonly apiKey?: {
    readonly id: string;
    readonly keyId: string;
    readonly name: string;
    readonly workspaceId: string;
    readonly projectId: string | null;
    readonly environmentId: string | null;
    readonly scopes: string[];
  };
  readonly user: {
    readonly id: string;
    readonly name: string;
    readonly email: string;
    readonly emailVerified: boolean;
    readonly image?: string | null;
    readonly createdAt: Date;
    readonly updatedAt: Date;
  };
  readonly session: {
    readonly id: string;
    readonly expiresAt: Date;
    readonly userId: string;
  };
}

export interface AuthenticatedRequest extends IncomingMessage {
  authSession?: AuthenticatedSession;
  url?: string;
  method?: string;
}

const API_KEY_TOKEN_RE = /^dcloud_live_([a-f0-9]{12})_([A-Za-z0-9_-]{32,128})$/;

export function hashApiKeySecret(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('hex');
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly authService: AuthService,
    @Optional() private readonly databaseService?: DatabaseService,
    @Optional() private readonly valkeyService?: ValkeyService,
  ) {}

  private async checkUserSuspension(userId: string) {
    if (!this.databaseService) return;
    try {
      const prisma = await this.databaseService.getVerifiedClient();
      const control = await prisma.userAccountControl?.findUnique({
        where: { userId },
        select: { status: true },
      });
      if (control?.status === 'SUSPENDED') {
        throw new ForbiddenException('Account is suspended by platform administration.');
      }
    } catch (err) {
      if (err instanceof ForbiddenException) throw err;
      throw new ServiceUnavailableException('Unable to verify account access.');
    }
  }

  private async checkWorkspaceSuspension(workspaceId: string, method: string) {
    if (!this.databaseService) return;
    if (['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())) return;
    try {
      const prisma = await this.databaseService.getVerifiedClient();
      const control = await prisma.workspaceAdminControl?.findUnique({
        where: { workspaceId },
        select: { status: true },
      });
      if (control?.status === 'SUSPENDED') {
        throw new ForbiddenException('Workspace is suspended by platform administration.');
      }
    } catch (err) {
      if (err instanceof ForbiddenException) throw err;
      throw new ServiceUnavailableException('Unable to verify workspace access.');
    }
  }

  private recordApiRequestMetric(workspaceId: string | null, kind: 'auth' | 'failed' | 'ratelimited') {
    if (!this.valkeyService || !workspaceId) return;
    this.valkeyService.increment(`meter:api:${workspaceId}:${kind}`, 3600).catch(() => undefined);
  }

  private async authenticateApiKey(
    req: AuthenticatedRequest,
    rawToken: string,
  ): Promise<boolean> {
    const match = API_KEY_TOKEN_RE.exec(rawToken.trim());
    if (!match || !this.databaseService) {
      throw new UnauthorizedException('Invalid API key format.');
    }
    const keyId = match[1]!;
    const secret = match[2]!;

    // Bounded Valkey rate limit (120 requests/min per key)
    if (this.valkeyService) {
      try {
        const count = await this.valkeyService.increment(`ratelimit:apikey:${keyId}`, 60);
        if (count > 120) {
          this.recordApiRequestMetric(keyId, 'ratelimited');
          throw new HttpException('API key rate limit exceeded', HttpStatus.TOO_MANY_REQUESTS);
        }
      } catch (err) {
        if (err instanceof HttpException) throw err;
        throw new ServiceUnavailableException('Unable to enforce API key rate limits.');
      }
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const record = await prisma.developerApiKey.findUnique({
      where: { keyId },
      include: {
        creator: {
          select: {
            id: true,
            name: true,
            email: true,
            emailVerified: true,
            image: true,
            createdAt: true,
            updatedAt: true,
          },
        },
      },
    });

    if (!record) {
      throw new UnauthorizedException('Invalid API key.');
    }

    const providedHash = Buffer.from(hashApiKeySecret(secret), 'hex');
    const storedHash = Buffer.from(record.secretHash, 'hex');
    if (
      providedHash.length !== storedHash.length ||
      !timingSafeEqual(providedHash, storedHash)
    ) {
      throw new UnauthorizedException('Invalid API key.');
    }

    if (record.revokedAt) {
      throw new UnauthorizedException('API key has been revoked.');
    }
    if (record.expiresAt <= new Date()) {
      throw new UnauthorizedException('API key has expired.');
    }

    await this.checkUserSuspension(record.creatorUserId);

    const path = (req.url ?? '/').split('?')[0]!.replace(/\/$/, '') || '/';
    const method = req.method ?? 'GET';
    const policy = resolveApiKeyRoutePolicy(method, path);
    if (policy.sessionOnly) {
      throw new ForbiddenException(policy.reason ?? 'Endpoint requires a browser session.');
    }
    if (policy.requiredScope && !record.scopes.includes(policy.requiredScope)) {
      throw new ForbiddenException(
        `API key lacks required scope: ${policy.requiredScope}`,
      );
    }

    // Enforce workspace isolation
    const wsMatch = path.match(/^\/api\/v1\/workspaces\/([^/]+)/i);
    if (wsMatch && wsMatch[1] !== record.workspaceId) {
      throw new ForbiddenException('API key is not authorized for this workspace.');
    }

    await this.checkWorkspaceSuspension(record.workspaceId, method);

    // Only routes with the scope in their route parameters can safely use a restricted key.
    const discovery = /^\/api\/v1\/(?:whoami|workspaces)$/i.test(path);
    if (!discovery) {
      const scopedPath = path.match(/^\/api\/v1\/workspaces\/[^/]+\/projects\/([^/]+)(?:\/environments\/([^/]+))?(?=\/|$)/i);
      if (record.projectId && scopedPath?.[1] !== record.projectId) {
        throw new ForbiddenException('API key is restricted to a different project.');
      }
      if (record.environmentId && scopedPath?.[2] !== record.environmentId) {
        throw new ForbiddenException('API key is restricted to a different environment.');
      }
    }

    // Bounded lastUsedAt observation (update at most once every 60s)
    const sixtySecondsAgo = new Date(Date.now() - 60_000);
    if (!record.lastUsedAt || record.lastUsedAt < sixtySecondsAgo) {
      prisma.developerApiKey
        .update({
          where: { id: record.id },
          data: { lastUsedAt: new Date() },
        })
        .catch(() => undefined);
    }
    this.recordApiRequestMetric(record.workspaceId, 'auth');

    req.authSession = {
      principalType: 'API_KEY',
      apiKey: {
        id: record.id,
        keyId: record.keyId,
        name: record.name,
        workspaceId: record.workspaceId,
        projectId: record.projectId,
        environmentId: record.environmentId,
        scopes: record.scopes,
      },
      user: record.creator,
      session: {
        id: `apikey:${record.id}`,
        expiresAt: record.expiresAt,
        userId: record.creatorUserId,
      },
    };
    return true;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
      return this.authenticateApiKey(req, authHeader.slice(7));
    }

    const session = await this.authService.getSessionFromHeaders(req.headers);
    if (!session || !session.user) {
      throw new UnauthorizedException('Authentication required.');
    }

    if (!['GET', 'HEAD', 'OPTIONS'].includes((req.method ?? 'GET').toUpperCase())) {
      const origin = req.headers.origin;
      const production = process.env.NODE_ENV === 'production' || process.env.PLATFORM_RELEASE_MODE === 'production';
      const trustedOrigins = new Set((process.env.ALLOWED_ORIGINS ?? '').split(',').map((entry) => entry.trim()));
      const consoleUrl = process.env.BETTER_AUTH_URL ?? 'http://127.0.0.1:3000';
      if (URL.canParse(consoleUrl)) trustedOrigins.add(new URL(consoleUrl).origin);
      if (!production) {
        trustedOrigins.add('http://localhost:3000');
        trustedOrigins.add('http://127.0.0.1:3000');
      }
      trustedOrigins.delete('');
      const fetchSite = req.headers['sec-fetch-site'];
      if (origin ? !trustedOrigins.has(origin) : fetchSite && fetchSite !== 'same-origin') {
        throw new ForbiddenException('Request origin is not authorized for session writes.');
      }
    }
    await this.checkUserSuspension(session.user.id);
    const params = (req as { params?: Record<string, string> }).params;
    if (params?.workspaceId) await this.checkWorkspaceSuspension(params.workspaceId, req.method ?? 'GET');
    req.authSession = {
      ...(session as unknown as AuthenticatedSession),
      principalType: 'SESSION',
    };
    return true;
  }
}
