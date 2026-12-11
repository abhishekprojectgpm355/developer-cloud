import { Injectable, Logger } from '@nestjs/common';
import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { fromNodeHeaders, toNodeHandler } from 'better-auth/node';
import type { IncomingHttpHeaders } from 'node:http';
import { DatabaseService } from '../database/database.service';
import { ValkeyService } from '../valkey/valkey.service';
import { AUTH_CLIENT_IP_HEADER } from './forwarded-client';
import { validateAndNormalizeName } from './name-validation';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private authPromise: ReturnType<AuthService['createAuthInstance']> | null = null;
  private nodeHandlerPromise: Promise<ReturnType<typeof toNodeHandler>> | null = null;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly valkeyService: ValkeyService,
  ) {}

  getAuth() {
    if (!this.authPromise) {
      this.authPromise = this.createAuthInstance();
    }
    return this.authPromise;
  }

  async getNodeHandler(): Promise<ReturnType<typeof toNodeHandler>> {
    if (!this.nodeHandlerPromise) {
      this.nodeHandlerPromise = this.getAuth().then((auth) => toNodeHandler(auth));
    }
    return this.nodeHandlerPromise;
  }

  async getSessionFromHeaders(headers: IncomingHttpHeaders) {
    const auth = await this.getAuth();
    return auth.api.getSession({
      headers: fromNodeHeaders(headers),
    });
  }

  private async createAuthInstance() {
    const secret = process.env.BETTER_AUTH_SECRET;
    if (!secret || secret.trim().length < 32) {
      throw new Error('BETTER_AUTH_SECRET must be configured with at least 32 characters.');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const baseURL = process.env.BETTER_AUTH_URL ?? 'http://127.0.0.1:3000';

    const production = process.env.NODE_ENV === 'production' || process.env.PLATFORM_RELEASE_MODE === 'production';
    const configuredOrigins = (process.env.ALLOWED_ORIGINS ?? '').split(',').map((origin) => origin.trim()).filter(Boolean);

    return betterAuth({
      appName: 'Developer Cloud',
      secret,
      baseURL,
      basePath: '/api/v1/auth',
      advanced: { ipAddress: { ipAddressHeaders: [AUTH_CLIENT_IP_HEADER] } },
      trustedOrigins: production ? configuredOrigins : ['http://127.0.0.1:3000', 'http://localhost:3000', ...configuredOrigins],
      database: prismaAdapter(prisma, {
        provider: 'postgresql',
      }),
      emailAndPassword: {
        enabled: true,
        minPasswordLength: 8,
        maxPasswordLength: 128,
        autoSignIn: true,
        revokeSessionsOnPasswordReset: true,
        sendResetPassword: async ({ user, url }) => {
          if (
            process.env.PLATFORM_RELEASE_MODE !== 'production' &&
            (process.env.NODE_ENV === 'development' || process.env.EMAIL_TEST_ADAPTER === 'local')
          ) {
            await this.valkeyService.set(`dev:reset:${user.id}`, url, 900);
          }
        },
      },
      hooks: {
        before: createAuthMiddleware(async (ctx) => {
          if (ctx.path === '/sign-up/email') {
            const admission = await prisma.platformBetaControl.findUnique({
              where: { key: 'global' },
              select: { inviteOnlyRegistration: true, emergencyAdmissionFrozen: true, featureGatesJson: true },
            });
            const gates = admission?.featureGatesJson;
            const openInProduction = gates && typeof gates === 'object' && !Array.isArray(gates) && gates.publicRegistration === true;
            if (process.env.INVITE_ONLY_REGISTRATION === 'true' || admission?.inviteOnlyRegistration ||
                admission?.emergencyAdmissionFrozen || (production && !openInProduction)) {
              throw new APIError('FORBIDDEN', { message: 'Self-service registration is closed.' });
            }
            const body = (ctx.body ?? {}) as Record<string, unknown>;
            const check = validateAndNormalizeName(body.name);
            if (!check.ok) {
              throw new APIError('BAD_REQUEST', {
                message: check.message,
                code: 'VALIDATION_ERROR',
              });
            }
            ctx.body = { ...body, name: check.value };
          }
        }),
      },
      databaseHooks: {
        session: {
          create: {
            before: async (session) => {
              const control = await prisma.userAccountControl.findUnique({
                where: { userId: session.userId },
                select: { status: true },
              });
              if (control?.status === 'SUSPENDED') {
                throw new APIError('FORBIDDEN', { message: 'Account is suspended.' });
              }
            },
          },
        },
        user: {
          create: {
            before: async (user) => {
              const check = validateAndNormalizeName(user.name);
              if (!check.ok) {
                throw new APIError('BAD_REQUEST', {
                  message: check.message,
                  code: 'VALIDATION_ERROR',
                });
              }
              return { data: { ...user, name: check.value } };
            },
          },
          update: {
            before: async (user) => {
              if (user.name !== undefined) {
                const check = validateAndNormalizeName(user.name);
                if (!check.ok) {
                  throw new APIError('BAD_REQUEST', {
                    message: check.message,
                    code: 'VALIDATION_ERROR',
                  });
                }
                return { data: { ...user, name: check.value } };
              }
              return { data: user };
            },
          },
        },
      },
      emailVerification: {
        sendOnSignUp: true,
        autoSignInAfterVerification: true,
        sendVerificationEmail: async ({ user, url }) => {
          if (
            process.env.PLATFORM_RELEASE_MODE !== 'production' &&
            (process.env.NODE_ENV === 'development' || process.env.EMAIL_TEST_ADAPTER === 'local')
          ) {
            await this.valkeyService.set(`dev:verify:${user.id}`, url, 900);
          }
        },
      },
      session: {
        expiresIn: 60 * 60 * 24 * 7,
        updateAge: 60 * 60 * 24,
      },
      rateLimit: {
        enabled: true,
        window: 60,
        max: 20,
        // Keep sessions in PostgreSQL, where administrative revocation deletes them.
        customStorage: {
          consume: async (key, rule) => {
            try {
              const count = await this.valkeyService.increment(`ba:${key}`, rule.window);
              return count <= rule.max
                ? { allowed: true, retryAfter: null }
                : { allowed: false, retryAfter: rule.window };
            } catch {
              this.logger.error('Authentication rate-limit storage unavailable.');
              throw new APIError('SERVICE_UNAVAILABLE', { message: 'Authentication is temporarily unavailable.' });
            }
          },
        },
      },
    });
  }
}
