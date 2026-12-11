import { keycloakUserSegment } from './keycloak-path';
import { createHash, randomBytes } from 'node:crypto';
import * as net from 'node:net';
import { lookup } from 'node:dns/promises';
import * as tls from 'node:tls';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  assertSafeExternalHttpsUrl,
  decryptCustomerPassword,
  encryptCustomerPassword,
} from '@cloud/provisioning';
import { DatabaseService } from '../database/database.service';
import { ValkeyService } from '../valkey/valkey.service';
import { AuditService } from '../workspaces/audit.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';

export interface SmtpSettingsInput {
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  fromAddress: string;
  username?: string;
  password?: string;
}

export interface EmailSendResult {
  delivered: boolean;
  mode: 'SMTP' | 'LOCAL_CAPTURE';
  attempts: number;
}

function hashToken(raw: string): string {
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}

@Injectable()
export class EmailDeliveryService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authz: WorkspaceAuthzService,
    private readonly audit: AuditService,
    @Optional() private readonly valkeyService?: ValkeyService,
  ) {}

  private async resolveInstance(workspaceId: string, instanceId: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const instance = await prisma.authInstance.findFirst({
      where: {
        workspaceId,
        OR: [{ id: instanceId }, { resourceId: instanceId }],
      },
      include: { resource: { select: { id: true, metadata: true } } },
    });
    if (!instance) throw new NotFoundException('Authentication instance not found');
    return instance;
  }

  private getKeycloakAdminBase(): { baseUrl: string; user: string; pass: string } {
    return {
      baseUrl: (process.env.KEYCLOAK_URL?.trim() || 'http://127.0.0.1:8080').replace(/\/+$/, ''),
      user: process.env.KEYCLOAK_ADMIN?.trim() || 'admin',
      pass: process.env.KEYCLOAK_ADMIN_PASSWORD?.trim() || '',
    };
  }

  private async kcAdminRequest(path: string, init?: RequestInit): Promise<Response> {
    const kc = this.getKeycloakAdminBase();
    const tokenRes = await fetch(`${kc.baseUrl}/realms/master/protocol/openid-connect/token`, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'password',
        client_id: 'admin-cli',
        username: kc.user,
        password: kc.pass,
      }),
    });
    if (!tokenRes.ok) {
      throw new ServiceUnavailableException('Identity provider admin token unavailable');
    }
    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    return fetch(`${kc.baseUrl}${path}`, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: `Bearer ${tokenJson.access_token ?? ''}`,
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
  }

  async getEmailSettings(userId: string, workspaceId: string, instanceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const instance = await this.resolveInstance(workspaceId, instanceId);
    const meta = (instance.resource.metadata && typeof instance.resource.metadata === 'object'
      ? (instance.resource.metadata as Record<string, unknown>)
      : {});
    const smtp = (meta.smtpSettings as Record<string, unknown> | undefined) ?? null;
    const localCaptureEnabled =
      process.env.NODE_ENV !== 'production' && process.env.PLATFORM_RELEASE_MODE !== 'production' && process.env.EMAIL_TEST_ADAPTER === 'local';
    return {
      instanceId: instance.id,
      emailDeliveryAvailable: Boolean(smtp?.enabled && smtp?.host) || process.env.EMAIL_DELIVERY_ENABLED === 'true' || localCaptureEnabled,
      mode: smtp?.enabled && smtp?.host ? 'INSTANCE_SMTP' : process.env.EMAIL_DELIVERY_ENABLED === 'true' ? 'PLATFORM_SMTP' : localCaptureEnabled ? 'LOCAL_CAPTURE' : 'UNAVAILABLE',
      settings: smtp
        ? {
            enabled: Boolean(smtp.enabled),
            host: String(smtp.host ?? ''),
            port: Number(smtp.port ?? 587),
            secure: Boolean(smtp.secure),
            fromAddress: String(smtp.fromAddress ?? ''),
            username: String(smtp.username ?? ''),
            hasPassword: Boolean(smtp.passwordEncrypted),
          }
        : {
            enabled: false,
            host: '',
            port: 587,
            secure: true,
            fromAddress: '',
            username: '',
            hasPassword: false,
          },
    };
  }

  async updateEmailSettings(
    userId: string,
    workspaceId: string,
    instanceId: string,
    body: {
      enabled?: unknown;
      host?: unknown;
      port?: unknown;
      secure?: unknown;
      fromAddress?: unknown;
      username?: unknown;
      password?: unknown;
    },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const instance = await this.resolveInstance(workspaceId, instanceId);
    const enabled = Boolean(body.enabled);
    const host = typeof body.host === 'string' ? body.host.trim() : '';
    const port = body.port !== undefined ? Number(body.port) : 465;
    const secure = body.secure !== undefined ? Boolean(body.secure) : true;
    const fromAddress = typeof body.fromAddress === 'string' ? body.fromAddress.trim() : '';
    const username = typeof body.username === 'string' ? body.username.trim() : '';

    if (enabled) {
      if (!host || !/^[a-zA-Z0-9.-]{1,253}$/.test(host)) {
        throw new BadRequestException('Valid SMTP host is required when email delivery is enabled');
      }
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new BadRequestException('SMTP port must be between 1 and 65535');
      }
      if (!fromAddress || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fromAddress)) {
        throw new BadRequestException('Valid fromAddress email is required');
      }
      await this.resolveTenantSmtp(host, port, secure);
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const prevMeta = (instance.resource.metadata && typeof instance.resource.metadata === 'object'
      ? { ...(instance.resource.metadata as Record<string, unknown>) }
      : {});
    const prevSmtp = (prevMeta.smtpSettings as Record<string, unknown> | undefined) ?? {};
    const passwordEncrypted =
      typeof body.password === 'string' && body.password.length > 0
        ? JSON.stringify(encryptCustomerPassword(body.password))
        : prevSmtp.passwordEncrypted ?? null;

    prevMeta.smtpSettings = {
      enabled,
      host,
      port,
      secure,
      fromAddress,
      username,
      passwordEncrypted,
      updatedAt: new Date().toISOString(),
    };

    await prisma.$transaction(async (tx) => {
      await tx.resource.update({
        where: { id: instance.resourceId },
        data: { metadata: prevMeta as never },
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'app_auth.email_settings_updated',
        targetType: 'auth_instance',
        targetId: instance.id,
        metadata: { enabled, host, port, secure, fromAddress },
      });
    });

    return this.getEmailSettings(userId, workspaceId, instance.id);
  }

  private async checkRateLimit(key: string, max = 5, windowSec = 300): Promise<void> {
    if (!this.valkeyService) return;
    const count = await this.valkeyService.increment(key, windowSec);
    if (count > max) {
      throw new HttpException('Too many email requests. Please try again later.', HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  private async resolveTenantSmtp(host: string, port: number, secure: boolean) {
    const canonical = host.toLowerCase().replace(/\.$/, '');
    const endpoints = (process.env.APP_AUTH_SMTP_ALLOWED_ENDPOINTS ?? '').split(',').map((entry) => entry.trim().toLowerCase());
    if (!secure || !/^[a-z0-9.-]{1,253}$/.test(canonical) || net.isIP(canonical) ||
        !Number.isInteger(port) || !endpoints.includes(`${canonical}:${port}`)) {
      throw new BadRequestException('Tenant SMTP requires an operator-approved hostname and port with TLS enabled.');
    }
    try {
      const addresses = await lookup(canonical, { all: true });
      if (!addresses.length) throw new Error('No SMTP addresses');
      for (const { address, family } of addresses) {
        const literal = family === 6 ? `[${address}]` : address;
        await assertSafeExternalHttpsUrl(`https://${literal}`, 'SMTP address');
      }
      return { host: canonical, address: addresses[0]!.address };
    } catch {
      throw new BadRequestException('SMTP hostname must resolve only to public addresses.');
    }
  }

  private sendViaSmtp(
    cfg: { host: string; address?: string; port: number; secure: boolean; fromAddress: string; username?: string; password?: string },
    to: string,
    subject: string,
    bodyText: string,
  ): Promise<void> {
    const assertNoCrlf = (val: string, field: string) => {
      if (/[\r\n\0]/.test(val)) {
        throw new BadRequestException(`Invalid characters in SMTP ${field}.`);
      }
    };
    assertNoCrlf(cfg.host, 'host');
    assertNoCrlf(cfg.fromAddress, 'fromAddress');
    assertNoCrlf(to, 'recipient');
    assertNoCrlf(subject, 'subject');
    const validMailbox = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+$/i;
    if (!validMailbox.test(cfg.fromAddress) || !validMailbox.test(to)) {
      throw new BadRequestException('Invalid SMTP envelope address.');
    }
    if (cfg.username) assertNoCrlf(cfg.username, 'username');
    if (cfg.password) assertNoCrlf(cfg.password, 'password');

    const localInsecure = process.env.NODE_ENV === 'development' && process.env.PLATFORM_RELEASE_MODE !== 'production';
    if (!cfg.secure && (!localInsecure || process.env.SMTP_ALLOW_PLAINTEXT !== 'true')) {
      throw new ServiceUnavailableException(
        'Refusing SMTP AUTH over unencrypted connection without TLS.',
      );
    }

    return new Promise((resolve, reject) => {
      const sock = cfg.secure
        ? tls.connect({
            host: cfg.address ?? cfg.host,
            port: cfg.port,
            servername: cfg.host,
            rejectUnauthorized: Boolean(cfg.address) || !localInsecure || process.env.SMTP_ALLOW_INSECURE_LOCAL_TLS !== 'true',
            minVersion: 'TLSv1.2',
            timeout: 10_000,
          })
        : net.createConnection({ host: cfg.host, port: cfg.port, timeout: 10_000 });
      let step = 0;
      let totalResponseBytes = 0;
      const MAX_SMTP_RESPONSE_BYTES = 16 * 1024;
      const sanitizedBody = bodyText.split(/\r\n|\r|\n/).map((line) => line.startsWith('.') ? '.' + line : line).join('\r\n');
      const cmds = [
        `EHLO developer-cloud.local\r\n`,
        ...(cfg.username && cfg.password
          ? [
              `AUTH PLAIN ${Buffer.from(`\0${cfg.username}\0${cfg.password}`).toString('base64')}\r\n`,
            ]
          : []),
        `MAIL FROM:<${cfg.fromAddress}>\r\n`,
        `RCPT TO:<${to}>\r\n`,
        `DATA\r\n`,
        `From: <${cfg.fromAddress}>\r\nTo: <${to}>\r\nSubject: ${subject}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${sanitizedBody}\r\n.\r\n`,
        `QUIT\r\n`,
      ];
      const expected = [220, 250, ...(cfg.username && cfg.password ? [235] : []), 250, [250, 251], 354, 250];
      let pending = '';
      sock.on('error', reject);
      sock.on('close', () => reject(new Error('SMTP connection closed before delivery completed')));
      sock.on('timeout', () => { sock.destroy(); reject(new Error('SMTP timeout')); });
      sock.on('data', (chunk) => {
        totalResponseBytes += chunk.length;
        if (totalResponseBytes > MAX_SMTP_RESPONSE_BYTES) {
          sock.destroy();
          reject(new Error('SMTP response exceeded 16 KiB safety limit'));
          return;
        }
        pending += chunk.toString('utf8');
        let end: number;
        while ((end = pending.indexOf('\r\n')) !== -1) {
          const line = pending.slice(0, end);
          pending = pending.slice(end + 2);
          const reply = /^(\d{3})(?:([ -]).*)?$/.exec(line);
          const code = reply && Number(reply[1]);
          const allowed = expected[step];
          if (!code || !(Array.isArray(allowed) ? allowed.includes(code) : allowed === code)) {
            sock.destroy();
            reject(new Error('SMTP relay rejected the message or returned an unexpected response'));
            return;
          }
          if (reply?.[2] === '-') continue;
          if (step === cmds.length - 1) {
            resolve();
            sock.end(cmds[step]);
            return;
          }
          sock.write(cmds[step++]!);
        }
      });
    });
  }

  private async deliverEmail(
    instance: Awaited<ReturnType<EmailDeliveryService['resolveInstance']>>,
    to: string,
    subject: string,
    bodyText: string,
    metaForLocalCapture?: Record<string, unknown>,
  ): Promise<EmailSendResult> {
    const meta = (instance.resource.metadata && typeof instance.resource.metadata === 'object'
      ? (instance.resource.metadata as Record<string, unknown>)
      : {});
    const instSmtp = meta.smtpSettings as Record<string, unknown> | undefined;

    if (instSmtp?.enabled && typeof instSmtp.host === 'string' && instSmtp.host) {
      const port = Number(instSmtp.port ?? 465);
      const pinned = await this.resolveTenantSmtp(instSmtp.host, port, instSmtp.secure === true);
      const password =
        typeof instSmtp.passwordEncrypted === 'string' && instSmtp.passwordEncrypted
          ? decryptCustomerPassword(JSON.parse(instSmtp.passwordEncrypted))
          : undefined;
      let lastErr: unknown;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          await this.sendViaSmtp(
            {
              ...pinned,
              port,
              secure: true,
              fromAddress: String(instSmtp.fromAddress),
              username: typeof instSmtp.username === 'string' ? instSmtp.username : undefined,
              password,
            },
            to,
            subject,
            bodyText,
          );
          return { delivered: true, mode: 'SMTP', attempts: attempt };
        } catch (err) {
          lastErr = err;
        }
      }
      throw new ServiceUnavailableException(
        `SMTP delivery failed after 3 attempts: ${lastErr instanceof Error ? lastErr.message : 'unknown error'}`,
      );
    }

    if (process.env.EMAIL_DELIVERY_ENABLED === 'true' && process.env.SMTP_HOST?.trim() && process.env.SMTP_FROM?.trim()) {
      await this.sendViaSmtp(
        {
          host: process.env.SMTP_HOST.trim(),
          port: Number(process.env.SMTP_PORT ?? 587),
          secure: process.env.SMTP_SECURE !== 'false',
          fromAddress: process.env.SMTP_FROM.trim(),
          username: process.env.SMTP_USER?.trim(),
          password: process.env.SMTP_PASSWORD?.trim(),
        },
        to,
        subject,
        bodyText,
      );
      return { delivered: true, mode: 'SMTP', attempts: 1 };
    }

    if (process.env.NODE_ENV !== 'production' && process.env.PLATFORM_RELEASE_MODE !== 'production' && process.env.EMAIL_TEST_ADAPTER === 'local' && this.valkeyService) {
      await this.valkeyService.set(
        `email:local_capture:${instance.id}:latest`,
        JSON.stringify({ to, subject, bodyText, ...(metaForLocalCapture ?? {}), capturedAt: new Date().toISOString() }),
        600,
      );
      return { delivered: true, mode: 'LOCAL_CAPTURE', attempts: 1 };
    }

    throw new ServiceUnavailableException('EMAIL_DELIVERY_UNAVAILABLE: Configure SMTP settings to send verification or recovery emails.');
  }

  async requestVerificationEmail(userId: string, workspaceId: string, instanceId: string, email: unknown) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    if (typeof email !== 'string' || !email.includes('@')) {
      throw new BadRequestException('Valid email is required');
    }
    const cleanEmail = email.trim().toLowerCase();
    const instance = await this.resolveInstance(workspaceId, instanceId);
    await this.checkRateLimit(`email:ratelimit:verify:${instance.id}:${cleanEmail}`);

    const usersRes = await this.kcAdminRequest(
      `/admin/realms/${instance.realmName}/users?email=${encodeURIComponent(cleanEmail)}&exact=true`,
    );
    const users = usersRes.ok ? ((await usersRes.json()) as Array<{ id: string; emailVerified?: boolean }>) : [];
    const target = users[0];

    if (target && !target.emailVerified && this.valkeyService) {
      const rawToken = randomBytes(24).toString('base64url');
      await this.valkeyService.set(
        `email:verify:${instance.id}:${hashToken(rawToken)}`,
        JSON.stringify({ kcUserId: target.id, email: cleanEmail }),
        24 * 3600,
      );
      await this.deliverEmail(
        instance,
        cleanEmail,
        'Verify your email address',
        `Use verification token: ${rawToken} (expires in 24 hours).`,
        { token: rawToken, kind: 'verification' },
      );
    }

    return { accepted: true, message: 'If an unverified account exists for that email, a verification message was queued.' };
  }

  async confirmEmailVerification(userId: string, workspaceId: string, instanceId: string, token: unknown) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    if (typeof token !== 'string' || token.trim().length < 16 || !this.valkeyService) {
      throw new BadRequestException('Invalid or expired verification token');
    }
    const instance = await this.resolveInstance(workspaceId, instanceId);
    const key = `email:verify:${instance.id}:${hashToken(token.trim())}`;
    const raw = await this.valkeyService.getAndDelete(key);
    if (!raw) {
      throw new BadRequestException('Invalid or expired verification token');
    }
    const parsed = JSON.parse(raw) as { kcUserId: string; email: string };
    const res = await this.kcAdminRequest(`/admin/realms/${instance.realmName}/users/${keycloakUserSegment(parsed.kcUserId)}`, {
      method: 'PUT',
      body: JSON.stringify({ emailVerified: true }),
    });
    if (!res.ok && res.status !== 204) {
      throw new ConflictException(`Failed to mark email verified (${res.status})`);
    }
    return { verified: true, kcUserId: parsed.kcUserId };
  }

  async requestPasswordRecovery(userId: string, workspaceId: string, instanceId: string, email: unknown) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    if (typeof email !== 'string' || !email.includes('@')) {
      throw new BadRequestException('Valid email is required');
    }
    const cleanEmail = email.trim().toLowerCase();
    const instance = await this.resolveInstance(workspaceId, instanceId);
    await this.checkRateLimit(`email:ratelimit:reset:${instance.id}:${cleanEmail}`);

    const usersRes = await this.kcAdminRequest(
      `/admin/realms/${instance.realmName}/users?email=${encodeURIComponent(cleanEmail)}&exact=true`,
    );
    const users = usersRes.ok ? ((await usersRes.json()) as Array<{ id: string }>) : [];
    const target = users[0];

    if (target && this.valkeyService) {
      const rawToken = randomBytes(24).toString('base64url');
      await this.valkeyService.set(
        `email:reset:${instance.id}:${hashToken(rawToken)}`,
        JSON.stringify({ kcUserId: target.id, email: cleanEmail }),
        3600,
      );
      await this.deliverEmail(
        instance,
        cleanEmail,
        'Password recovery request',
        `Use single-use recovery token: ${rawToken} (expires in 1 hour).`,
        { token: rawToken, kind: 'password_reset' },
      );
    }

    return { accepted: true, message: 'If an account exists for that email, a password recovery message was sent.' };
  }

  async completePasswordRecovery(
    userId: string,
    workspaceId: string,
    instanceId: string,
    token: unknown,
    newPassword: unknown,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const instance = await this.resolveInstance(workspaceId, instanceId);
    if (typeof newPassword !== 'string' || newPassword.length < instance.passwordMinLength) {
      throw new BadRequestException(`Password must be at least ${instance.passwordMinLength} characters`);
    }
    if (typeof token !== 'string' || token.trim().length < 16 || !this.valkeyService) {
      throw new BadRequestException('Invalid or expired recovery token');
    }
    const key = `email:reset:${instance.id}:${hashToken(token.trim())}`;
    const raw = await this.valkeyService.getAndDelete(key);
    if (!raw) {
      throw new BadRequestException('Invalid or expired recovery token');
    }
    const parsed = JSON.parse(raw) as { kcUserId: string };
    const res = await this.kcAdminRequest(
      `/admin/realms/${instance.realmName}/users/${keycloakUserSegment(parsed.kcUserId)}/reset-password`,
      {
        method: 'PUT',
        body: JSON.stringify({ type: 'password', value: newPassword, temporary: false }),
      },
    );
    if (!res.ok && res.status !== 204) {
      throw new ConflictException(`Failed to reset password (${res.status})`);
    }
    const logout = await this.kcAdminRequest(
      `/admin/realms/${instance.realmName}/users/${keycloakUserSegment(parsed.kcUserId)}/logout`,
      { method: 'POST' },
    ).catch(() => null);
    if (!logout?.ok) {
      throw new ServiceUnavailableException('Password changed, but existing sessions could not be revoked.');
    }
    return { passwordReset: true, kcUserId: parsed.kcUserId };
  }

  async getLocalCapturedEmail(userId: string, workspaceId: string, instanceId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    if (process.env.NODE_ENV === 'production' || process.env.PLATFORM_RELEASE_MODE === 'production' || process.env.EMAIL_TEST_ADAPTER !== 'local') {
      throw new NotFoundException('Local email capture adapter is disabled');
    }
    const instance = await this.resolveInstance(workspaceId, instanceId);
    const raw = this.valkeyService ? await this.valkeyService.get(`email:local_capture:${instance.id}:latest`) : null;
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
  }
}
