import { keycloakUserSegment } from './keycloak-path';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  KeycloakAdminClient,
  assertSafeExternalHttpsUrl,
  buildKeycloakEmailRealmAttributes,
  decryptCustomerPassword,
  defaultAuthEmailTemplates,
  encryptCustomerPassword,
  validateAuthEmailTemplatesConfig,
  validateSecurityPolicyInput,
  type AuthEmailTemplatesConfig,
  type RealmSecurityPolicyInput,
} from '@cloud/provisioning';
import { DatabaseService } from '../database/database.service';
import { AuditService } from '../workspaces/audit.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';

const PROTECTED_ATTR_KEYS = new Set([
  'sub',
  'email',
  'email_verified',
  'preferred_username',
  'role',
  'roles',
  'groups',
  'scope',
  'aud',
  'iss',
  'azp',
  'workspaceid',
  'isadmin',
  'platformrole',
]);

function parsePasswordPolicy(policyStr: string | undefined): {
  passwordMinLength: number;
  passwordRequireUpper: boolean;
  passwordRequireLower: boolean;
  passwordRequireDigit: boolean;
  passwordRequireSpecial: boolean;
  passwordHistoryCount: number;
} {
  const s = policyStr ?? '';
  const lenMatch = s.match(/length\((\d+)\)/);
  const upperMatch = s.match(/upperCase\((\d+)\)/);
  const lowerMatch = s.match(/lowerCase\((\d+)\)/);
  const digitMatch = s.match(/digits\((\d+)\)/);
  const specialMatch = s.match(/specialChars\((\d+)\)/);
  const histMatch = s.match(/passwordHistory\((\d+)\)/);
  return {
    passwordMinLength: lenMatch ? Number(lenMatch[1]) : 12,
    passwordRequireUpper: upperMatch ? Number(upperMatch[1]) > 0 : false,
    passwordRequireLower: lowerMatch ? Number(lowerMatch[1]) > 0 : false,
    passwordRequireDigit: digitMatch ? Number(digitMatch[1]) > 0 : false,
    passwordRequireSpecial: specialMatch ? Number(specialMatch[1]) > 0 : false,
    passwordHistoryCount: histMatch ? Number(histMatch[1]) : 0,
  };
}

function buildKeycloakPasswordPolicyString(p: {
  passwordMinLength: number;
  passwordRequireUpper: boolean;
  passwordRequireLower: boolean;
  passwordRequireDigit: boolean;
  passwordRequireSpecial: boolean;
  passwordHistoryCount: number;
}): string {
  const parts = [`length(${p.passwordMinLength})`];
  if (p.passwordRequireUpper) parts.push('upperCase(1)');
  if (p.passwordRequireLower) parts.push('lowerCase(1)');
  if (p.passwordRequireDigit) parts.push('digits(1)');
  if (p.passwordRequireSpecial) parts.push('specialChars(1)');
  if (p.passwordHistoryCount > 0) parts.push(`passwordHistory(${p.passwordHistoryCount})`);
  return parts.join(' and ');
}

function sanitizeUserAttributes(raw: unknown): Record<string, string[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = k.trim();
    if (!/^[A-Za-z0-9_.-]{1,48}$/.test(key)) {
      throw new BadRequestException(`Invalid attribute key: ${key}`);
    }
    if (PROTECTED_ATTR_KEYS.has(key.toLowerCase())) {
      throw new BadRequestException(`Attribute key "${key}" is protected and cannot be overridden`);
    }
    const vals = Array.isArray(v) ? v : [v];
    clean[key] = vals
      .slice(0, 5)
      .map((item) => String(item ?? '').trim().slice(0, 200))
      .filter((item) => item.length > 0 && !/[\x00-\x1f\x7f]/.test(item));
  }
  return clean;
}

@Injectable()
export class AdvancedAuthService {
  private readonly adminFactory = () => new KeycloakAdminClient();

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authz: WorkspaceAuthzService,
    private readonly auditService: AuditService,
  ) {}

  private async resolveReadyInstance(workspaceId: string, instanceId: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const instance = await prisma.authInstance.findFirst({
      where: { workspaceId, OR: [{ id: instanceId }, { resourceId: instanceId }] },
      include: { resource: true, clients: true, brandingAssets: true },
    });
    if (!instance || !instance.resource) {
      throw new NotFoundException('Auth instance not found');
    }
    if (instance.resource.status !== 'READY') {
      throw new ConflictException(`Auth instance is not ready (status: ${instance.resource.status})`);
    }
    return instance;
  }

  private getKeycloakBaseUrl(): string {
    return (process.env.KEYCLOAK_PUBLIC_URL ?? process.env.KEYCLOAK_BASE_URL ?? 'http://127.0.0.1:8080').replace(
      /\/+$/,
      '',
    );
  }

  // ==================== Identity Providers ====================

  async listIdentityProviders(userId: string, workspaceId: string, instanceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const instance = await this.resolveReadyInstance(workspaceId, instanceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const rows = await prisma.authIdentityProvider.findMany({
      where: { workspaceId, authInstanceId: instance.id },
      orderBy: { createdAt: 'asc' },
    });
    const kcBase = this.getKeycloakBaseUrl();
    return rows.map((r) => ({
      id: r.id,
      providerType: r.providerType,
      alias: r.alias,
      displayName: r.displayName,
      enabled: r.enabled,
      clientId: r.clientId,
      hasSecret: Boolean(r.encryptedClientSecret),
      issuerUrl: r.issuerUrl,
      authorizationUrl: r.authorizationUrl,
      tokenUrl: r.tokenUrl,
      jwksUrl: r.jwksUrl,
      userInfoUrl: r.userInfoUrl,
      scopes: r.scopes,
      callbackUrl: `${kcBase}/realms/${instance.realmName}/broker/${r.alias}/endpoint`,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }));
  }

  async upsertIdentityProvider(
    userId: string,
    workspaceId: string,
    instanceId: string,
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
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const instance = await this.resolveReadyInstance(workspaceId, instanceId);

    const providerType = body.providerType;
    if (!providerType || !['GOOGLE', 'GITHUB', 'OIDC'].includes(providerType)) {
      throw new BadRequestException('providerType must be GOOGLE, GITHUB, or OIDC');
    }
    const alias = (body.alias ?? providerType.toLowerCase()).trim().toLowerCase();
    if (!/^[a-z0-9-]{2,32}$/.test(alias)) {
      throw new BadRequestException('alias must be 2–32 lowercase alphanumeric/hyphen characters');
    }
    const displayName = (body.displayName ?? providerType).trim().slice(0, 64);
    const clientId = (body.clientId ?? '').trim();
    if (!clientId || clientId.length > 256) {
      throw new BadRequestException('clientId is required');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const existing = await prisma.authIdentityProvider.findUnique({
      where: { authInstanceId_alias: { authInstanceId: instance.id, alias } },
    });

    const rawSecret = body.clientSecret?.trim() || '';
    if (!existing && !rawSecret) {
      throw new BadRequestException('clientSecret is required when configuring a new provider');
    }
    const encryptedClientSecret = rawSecret
      ? encryptCustomerPassword(rawSecret)
      : existing!.encryptedClientSecret;
    const plainSecretForKc = rawSecret || decryptCustomerPassword(existing!.encryptedClientSecret);

    let issuerUrl: string | null = null;
    let authorizationUrl: string | null = null;
    let tokenUrl: string | null = null;
    let jwksUrl: string | null = null;
    let userInfoUrl: string | null = null;

    if (providerType === 'OIDC') {
      if (!body.authorizationUrl || !body.tokenUrl || !body.jwksUrl) {
        throw new BadRequestException(
          'Generic OIDC requires authorizationUrl, tokenUrl, and jwksUrl',
        );
      }
      const approvedOrigins = new Set(
        (process.env.APP_AUTH_CUSTOM_OIDC_ALLOWED_ORIGINS ?? '').split(',').map((origin) => origin.trim()).filter(Boolean),
      );
      if (!approvedOrigins.size) {
        throw new BadRequestException('Custom OIDC providers require an operator-approved HTTPS origin.');
      }
      const validateEndpoint = (value: string, label: string) => {
        if (!URL.canParse(value) || !approvedOrigins.has(new URL(value).origin)) {
          throw new Error(`${label} must use an operator-approved identity provider origin`);
        }
        return assertSafeExternalHttpsUrl(value, label);
      };
      try {
        authorizationUrl = await validateEndpoint(body.authorizationUrl, 'authorizationUrl');
        tokenUrl = await validateEndpoint(body.tokenUrl, 'tokenUrl');
        jwksUrl = await validateEndpoint(body.jwksUrl, 'jwksUrl');
        if (body.issuerUrl?.trim()) issuerUrl = await validateEndpoint(body.issuerUrl, 'issuerUrl');
        if (body.userInfoUrl?.trim()) userInfoUrl = await validateEndpoint(body.userInfoUrl, 'userInfoUrl');
      } catch (error) {
        throw new BadRequestException(error instanceof Error ? error.message : 'Invalid identity provider URL.');
      }
    }

    const scopes = (body.scopes ?? (providerType === 'GITHUB' ? 'user:email read:user' : 'openid email profile'))
      .trim()
      .slice(0, 200);
    const enabled = Boolean(body.enabled);

    const providerId = providerType === 'GOOGLE' ? 'google' : providerType === 'GITHUB' ? 'github' : 'oidc';
    const kcPayload: Record<string, unknown> = {
      alias,
      displayName,
      providerId,
      enabled,
      trustEmail: false,
      storeToken: false,
      linkOnly: false,
      firstBrokerLoginFlowAlias: 'first broker login',
      config: {
        clientId,
        clientSecret: plainSecretForKc,
        defaultScope: scopes,
        ...(providerType === 'OIDC'
          ? {
              authorizationUrl,
              tokenUrl,
              jwksUrl,
              useJwksUrl: 'true',
              validateSignature: 'true',
              pkceEnabled: 'true',
              pkceMethod: 'S256',
              ...(issuerUrl ? { issuer: issuerUrl } : {}),
              ...(userInfoUrl ? { userInfoUrl } : {}),
            }
          : {}),
      },
    };

    const admin = this.adminFactory();
    const check = await admin.request(
      `/admin/realms/${encodeURIComponent(instance.realmName)}/identity-provider/instances/${encodeURIComponent(alias)}`,
    );
    if (check.status === 200) {
      const upd = await admin.request(
        `/admin/realms/${encodeURIComponent(instance.realmName)}/identity-provider/instances/${encodeURIComponent(alias)}`,
        { method: 'PUT', body: JSON.stringify(kcPayload) },
      );
      if (upd.status >= 400) {
        throw new ConflictException(`Authentication provider failed to update identity provider (${upd.status})`);
      }
    } else {
      const crt = await admin.request(
        `/admin/realms/${encodeURIComponent(instance.realmName)}/identity-provider/instances`,
        { method: 'POST', body: JSON.stringify(kcPayload) },
      );
      if (crt.status >= 400) {
        throw new ConflictException(`Authentication provider failed to create identity provider (${crt.status})`);
      }
    }

    const saved = await prisma.authIdentityProvider.upsert({
      where: { authInstanceId_alias: { authInstanceId: instance.id, alias } },
      create: {
        workspaceId,
        authInstanceId: instance.id,
        providerType,
        alias,
        displayName,
        enabled,
        clientId,
        encryptedClientSecret,
        issuerUrl,
        authorizationUrl,
        tokenUrl,
        jwksUrl,
        userInfoUrl,
        scopes,
      },
      update: {
        providerType,
        displayName,
        enabled,
        clientId,
        encryptedClientSecret,
        issuerUrl,
        authorizationUrl,
        tokenUrl,
        jwksUrl,
        userInfoUrl,
        scopes,
      },
    });

    await this.auditService.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'auth.identity_provider_updated',
      targetType: 'auth_identity_provider',
      targetId: saved.id,
      metadata: { authInstanceId: instance.id, providerType, alias, enabled },
    });

    const kcBase = this.getKeycloakBaseUrl();
    return {
      id: saved.id,
      providerType: saved.providerType,
      alias: saved.alias,
      displayName: saved.displayName,
      enabled: saved.enabled,
      clientId: saved.clientId,
      hasSecret: true,
      issuerUrl: saved.issuerUrl,
      authorizationUrl: saved.authorizationUrl,
      tokenUrl: saved.tokenUrl,
      jwksUrl: saved.jwksUrl,
      userInfoUrl: saved.userInfoUrl,
      scopes: saved.scopes,
      callbackUrl: `${kcBase}/realms/${instance.realmName}/broker/${saved.alias}/endpoint`,
      updatedAt: saved.updatedAt,
    };
  }

  async deleteIdentityProvider(
    userId: string,
    workspaceId: string,
    instanceId: string,
    idpId: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const instance = await this.resolveReadyInstance(workspaceId, instanceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const existing = await prisma.authIdentityProvider.findFirst({
      where: { id: idpId, workspaceId, authInstanceId: instance.id },
    });
    if (!existing) throw new NotFoundException('Identity provider not found');

    const admin = this.adminFactory();
    await admin
      .request(
        `/admin/realms/${encodeURIComponent(instance.realmName)}/identity-provider/instances/${encodeURIComponent(existing.alias)}`,
        { method: 'DELETE' },
      )
      .catch(() => undefined);

    await prisma.authIdentityProvider.delete({ where: { id: existing.id } });
    await this.auditService.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'auth.identity_provider_deleted',
      targetType: 'auth_identity_provider',
      targetId: existing.id,
      metadata: { authInstanceId: instance.id, alias: existing.alias },
    });

    return { deleted: true };
  }

  // ==================== Email Template Studio ====================

  async getEmailTemplates(userId: string, workspaceId: string, instanceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const instance = await this.resolveReadyInstance(workspaceId, instanceId);
    const defaults = defaultAuthEmailTemplates(instance.displayName);
    const published = instance.publishedEmailTemplatesJson
      ? validateAuthEmailTemplatesConfig(instance.publishedEmailTemplatesJson, instance.displayName)
      : null;
    const draft = instance.draftEmailTemplatesJson
      ? validateAuthEmailTemplatesConfig(instance.draftEmailTemplatesJson, instance.displayName)
      : (published ?? defaults);

    const smtpConfigured = Boolean(process.env.KEYCLOAK_SMTP_HOST?.trim());
    return {
      instanceId: instance.id,
      displayName: instance.displayName,
      draft,
      published,
      hasPreviousVersion: Boolean(instance.previousEmailTemplatesJson),
      version: instance.emailTemplateVersion,
      updatedAt: instance.emailTemplateUpdatedAt,
      defaults,
      smtpConfigured,
      smtpStatusNote: smtpConfigured
        ? 'Platform-managed SMTP relay is configured.'
        : 'Preview-only mode: no external SMTP relay is configured in local development. Templates publish to your authentication instance and can be previewed here without sending unsolicited emails.',
    };
  }

  async saveEmailTemplatesDraft(
    userId: string,
    workspaceId: string,
    instanceId: string,
    rawConfig: unknown,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const instance = await this.resolveReadyInstance(workspaceId, instanceId);
    let validated: AuthEmailTemplatesConfig;
    try {
      validated = validateAuthEmailTemplatesConfig(rawConfig, instance.displayName);
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : 'Invalid email template config');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    await prisma.authInstance.update({
      where: { id: instance.id },
      data: {
        draftEmailTemplatesJson: validated as unknown as object,
        emailTemplateUpdatedAt: new Date(),
      },
    });
    return this.getEmailTemplates(userId, workspaceId, instance.id);
  }

  private async syncEmailThemeToKeycloak(
    realmName: string,
    config: AuthEmailTemplatesConfig,
    logoUrl?: string | null,
  ) {
    const admin = this.adminFactory();
    const realmRes = await admin.request<Record<string, unknown>>(
      `/admin/realms/${encodeURIComponent(realmName)}`,
    );
    if (realmRes.status >= 400 || !realmRes.data) {
      throw new ConflictException('Failed to read authentication instance configuration');
    }
    const existingAttrs =
      (realmRes.data.attributes as Record<string, string> | undefined) ?? {};
    const emailAttrs = buildKeycloakEmailRealmAttributes(config, logoUrl);
    const mergedRealm = {
      ...realmRes.data,
      emailTheme: 'devcloud-login',
      attributes: {
        ...existingAttrs,
        ...emailAttrs,
      },
    };
    const upd = await admin.request(`/admin/realms/${encodeURIComponent(realmName)}`, {
      method: 'PUT',
      body: JSON.stringify(mergedRealm),
    });
    if (upd.status >= 400) {
      throw new ConflictException(`Failed to publish email template settings (${upd.status})`);
    }
  }

  async publishEmailTemplates(
    userId: string,
    workspaceId: string,
    instanceId: string,
    rawConfig?: unknown,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const instance = await this.resolveReadyInstance(workspaceId, instanceId);

    let validated: AuthEmailTemplatesConfig;
    try {
      const source = rawConfig ?? instance.draftEmailTemplatesJson ?? defaultAuthEmailTemplates(instance.displayName);
      validated = validateAuthEmailTemplatesConfig(source, instance.displayName);
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : 'Invalid email template config');
    }

    const logoAsset = instance.brandingAssets.find((a) => a.kind === 'logo');
    const apiBase = (process.env.PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000').replace(/\/+$/, '');
    const logoUrl = logoAsset
      ? `${apiBase}/api/v1/auth-branding/${instance.id}/${logoAsset.id}?v=${instance.appearanceVersion || 1}`
      : null;

    await this.syncEmailThemeToKeycloak(instance.realmName, validated, logoUrl);

    const prisma = await this.databaseService.getVerifiedClient();
    await prisma.authInstance.update({
      where: { id: instance.id },
      data: {
        previousEmailTemplatesJson: instance.publishedEmailTemplatesJson ?? undefined,
        publishedEmailTemplatesJson: validated as unknown as object,
        draftEmailTemplatesJson: validated as unknown as object,
        emailTemplateVersion: { increment: 1 },
        emailTemplateUpdatedAt: new Date(),
      },
    });

    await this.auditService.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'auth.email_templates_published',
      targetType: 'auth_instance',
      targetId: instance.id,
      metadata: { version: instance.emailTemplateVersion + 1 },
    });

    return this.getEmailTemplates(userId, workspaceId, instance.id);
  }

  async rollbackEmailTemplates(userId: string, workspaceId: string, instanceId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const instance = await this.resolveReadyInstance(workspaceId, instanceId);
    if (!instance.previousEmailTemplatesJson) {
      throw new ConflictException('No previous published email template version to roll back to');
    }
    const prev = validateAuthEmailTemplatesConfig(
      instance.previousEmailTemplatesJson,
      instance.displayName,
    );
    await this.syncEmailThemeToKeycloak(instance.realmName, prev, null);

    const prisma = await this.databaseService.getVerifiedClient();
    await prisma.authInstance.update({
      where: { id: instance.id },
      data: {
        publishedEmailTemplatesJson: prev as unknown as object,
        draftEmailTemplatesJson: prev as unknown as object,
        emailTemplateVersion: { increment: 1 },
        emailTemplateUpdatedAt: new Date(),
      },
    });

    await this.auditService.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'auth.email_templates_rolled_back',
      targetType: 'auth_instance',
      targetId: instance.id,
      metadata: { version: instance.emailTemplateVersion + 1 },
    });

    return this.getEmailTemplates(userId, workspaceId, instance.id);
  }

  async restoreDefaultEmailTemplates(userId: string, workspaceId: string, instanceId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const instance = await this.resolveReadyInstance(workspaceId, instanceId);
    const defaults = defaultAuthEmailTemplates(instance.displayName);
    await this.syncEmailThemeToKeycloak(instance.realmName, defaults, null);

    const prisma = await this.databaseService.getVerifiedClient();
    await prisma.authInstance.update({
      where: { id: instance.id },
      data: {
        previousEmailTemplatesJson: instance.publishedEmailTemplatesJson ?? undefined,
        publishedEmailTemplatesJson: defaults as unknown as object,
        draftEmailTemplatesJson: defaults as unknown as object,
        emailTemplateVersion: { increment: 1 },
        emailTemplateUpdatedAt: new Date(),
      },
    });
    return this.getEmailTemplates(userId, workspaceId, instance.id);
  }

  // ==================== Security Policies ====================

  async getSecurityPolicy(userId: string, workspaceId: string, instanceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const instance = await this.resolveReadyInstance(workspaceId, instanceId);
    const admin = this.adminFactory();
    const realmRes = await admin.request<Record<string, unknown>>(
      `/admin/realms/${encodeURIComponent(instance.realmName)}`,
    );
    if (realmRes.status >= 400 || !realmRes.data) {
      throw new ConflictException('Failed to read authentication security policy');
    }
    const r = realmRes.data;
    const pwd = parsePasswordPolicy(typeof r.passwordPolicy === 'string' ? r.passwordPolicy : '');

    const totpActionRes = await admin.request<{ enabled?: boolean; defaultAction?: boolean }>(
      `/admin/realms/${encodeURIComponent(instance.realmName)}/authentication/required-actions/CONFIGURE_TOTP`,
    );
    const totpEnabled = Boolean(
      totpActionRes.status === 200 && totpActionRes.data?.enabled && totpActionRes.data?.defaultAction,
    );

    return {
      instanceId: instance.id,
      realmName: instance.realmName,
      ...pwd,
      verifyEmail: Boolean(r.verifyEmail),
      registrationAllowed: Boolean(r.registrationAllowed),
      bruteForceProtected: Boolean(r.bruteForceProtected),
      failureFactor: Number(r.failureFactor ?? 10),
      maxDeltaTimeSeconds: Number(r.maxDeltaTimeSeconds ?? 900),
      waitIncrementSeconds: Number(r.waitIncrementSeconds ?? 60),
      totpEnabled,
      ssoSessionIdleTimeoutSec: Number(r.ssoSessionIdleTimeout ?? instance.ssoSessionIdleSec),
      ssoSessionMaxLifespanSec: Number(r.ssoSessionMaxLifespan ?? instance.ssoSessionMaxSec),
      accessTokenLifespanSec: Number(r.accessTokenLifespan ?? instance.accessTokenLifespanSec),
    };
  }

  async updateSecurityPolicy(
    userId: string,
    workspaceId: string,
    instanceId: string,
    body: RealmSecurityPolicyInput,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const instance = await this.resolveReadyInstance(workspaceId, instanceId);

    let validated;
    try {
      validated = validateSecurityPolicyInput(body);
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : 'Invalid security policy');
    }

    if ((validated.verifyEmail || validated.totpEnabled) && !body.confirmLockoutRisk) {
      throw new BadRequestException(
        'Enabling email verification or mandatory TOTP MFA requires explicit confirmation (confirmLockoutRisk: true)',
      );
    }

    const admin = this.adminFactory();
    const realmRes = await admin.request<Record<string, unknown>>(
      `/admin/realms/${encodeURIComponent(instance.realmName)}`,
    );
    if (realmRes.status >= 400 || !realmRes.data) {
      throw new ConflictException('Failed to read authentication instance');
    }

    const passwordPolicy = buildKeycloakPasswordPolicyString(validated);
    const mergedRealm = {
      ...realmRes.data,
      passwordPolicy,
      verifyEmail: validated.verifyEmail,
      registrationAllowed: validated.registrationAllowed,
      bruteForceProtected: validated.bruteForceProtected,
      failureFactor: validated.failureFactor,
      maxDeltaTimeSeconds: validated.maxDeltaTimeSeconds,
      waitIncrementSeconds: validated.waitIncrementSeconds,
      ssoSessionIdleTimeout: validated.ssoSessionIdleTimeoutSec,
      ssoSessionMaxLifespan: validated.ssoSessionMaxLifespanSec,
      accessTokenLifespan: validated.accessTokenLifespanSec,
    };

    const upd = await admin.request(`/admin/realms/${encodeURIComponent(instance.realmName)}`, {
      method: 'PUT',
      body: JSON.stringify(mergedRealm),
    });
    if (upd.status >= 400) {
      throw new ConflictException(`Authentication provider failed to update security policy (${upd.status})`);
    }

    const totpActionRes = await admin.request<Record<string, unknown>>(
      `/admin/realms/${encodeURIComponent(instance.realmName)}/authentication/required-actions/CONFIGURE_TOTP`,
    );
    if (totpActionRes.status === 200 && totpActionRes.data) {
      await admin.request(
        `/admin/realms/${encodeURIComponent(instance.realmName)}/authentication/required-actions/CONFIGURE_TOTP`,
        {
          method: 'PUT',
          body: JSON.stringify({
            ...totpActionRes.data,
            enabled: true,
            defaultAction: validated.totpEnabled,
          }),
        },
      );
    }

    const prisma = await this.databaseService.getVerifiedClient();
    await prisma.authInstance.update({
      where: { id: instance.id },
      data: {
        passwordMinLength: validated.passwordMinLength,
        registrationAllowed: validated.registrationAllowed,
        ssoSessionIdleSec: validated.ssoSessionIdleTimeoutSec,
        ssoSessionMaxSec: validated.ssoSessionMaxLifespanSec,
        accessTokenLifespanSec: validated.accessTokenLifespanSec,
      },
    });

    await this.auditService.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'auth.security_policy_updated',
      targetType: 'auth_instance',
      targetId: instance.id,
      metadata: {
        passwordMinLength: validated.passwordMinLength,
        bruteForceProtected: validated.bruteForceProtected,
        totpEnabled: validated.totpEnabled,
        verifyEmail: validated.verifyEmail,
      },
    });

    return this.getSecurityPolicy(userId, workspaceId, instance.id);
  }

  // ==================== Advanced Users, Roles & Sessions ====================

  async listUsersAdvanced(
    userId: string,
    workspaceId: string,
    instanceId: string,
    opts?: { search?: string; first?: number; max?: number },
  ) {
    await this.authz.requireMembership(userId, workspaceId);
    const instance = await this.resolveReadyInstance(workspaceId, instanceId);
    const first = Math.max(0, Math.floor(opts?.first ?? 0));
    const max = Math.min(50, Math.max(1, Math.floor(opts?.max ?? 25)));
    const qs = new URLSearchParams({ first: String(first), max: String(max) });
    if (opts?.search?.trim()) qs.set('search', opts.search.trim());

    const admin = this.adminFactory();
    const res = await admin.request<Array<Record<string, unknown>>>(
      `/admin/realms/${encodeURIComponent(instance.realmName)}/users?${qs.toString()}`,
    );
    const users = Array.isArray(res.data) ? res.data : [];

    return users.map((u) => {
      const rawAttrs = (u.attributes as Record<string, unknown> | undefined) ?? {};
      const safeAttrs: Record<string, string[]> = {};
      for (const [k, v] of Object.entries(rawAttrs)) {
        if (!/secret|hash|mfa|totp|recovery|token/i.test(k)) {
          safeAttrs[k] = Array.isArray(v) ? v.map(String) : [String(v)];
        }
      }
      return {
        id: String(u.id),
        username: String(u.username ?? ''),
        email: u.email ? String(u.email) : null,
        firstName: u.firstName ? String(u.firstName) : null,
        lastName: u.lastName ? String(u.lastName) : null,
        enabled: Boolean(u.enabled),
        emailVerified: Boolean(u.emailVerified),
        createdTimestamp: typeof u.createdTimestamp === 'number' ? u.createdTimestamp : null,
        requiredActions: Array.isArray(u.requiredActions) ? u.requiredActions.map(String) : [],
        attributes: safeAttrs,
      };
    });
  }

  async updateUserAdvanced(
    userId: string,
    workspaceId: string,
    instanceId: string,
    kcUserId: string,
    body: {
      enabled?: boolean;
      emailVerified?: boolean;
      firstName?: string;
      lastName?: string;
      requiredActions?: string[];
      attributes?: Record<string, string[]>;
    },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const instance = await this.resolveReadyInstance(workspaceId, instanceId);
    const admin = this.adminFactory();
    const cur = await admin.request<Record<string, unknown>>(
      `/admin/realms/${encodeURIComponent(instance.realmName)}/users/${keycloakUserSegment(kcUserId)}`,
    );
    if (cur.status === 404 || !cur.data) throw new NotFoundException('User not found');

    const safeAttrs = body.attributes ? sanitizeUserAttributes(body.attributes) : cur.data.attributes;
    const allowedActions = new Set(['VERIFY_EMAIL', 'UPDATE_PASSWORD', 'CONFIGURE_TOTP', 'UPDATE_PROFILE']);
    const reqActions = Array.isArray(body.requiredActions)
      ? body.requiredActions.filter((a) => allowedActions.has(a))
      : cur.data.requiredActions;

    const payload = {
      ...cur.data,
      ...(typeof body.enabled === 'boolean' ? { enabled: body.enabled } : {}),
      ...(typeof body.emailVerified === 'boolean' ? { emailVerified: body.emailVerified } : {}),
      ...(typeof body.firstName === 'string' ? { firstName: body.firstName.trim().slice(0, 64) } : {}),
      ...(typeof body.lastName === 'string' ? { lastName: body.lastName.trim().slice(0, 64) } : {}),
      requiredActions: reqActions,
      attributes: safeAttrs,
    };

    const upd = await admin.request(
      `/admin/realms/${encodeURIComponent(instance.realmName)}/users/${keycloakUserSegment(kcUserId)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
    );
    if (upd.status >= 400) {
      throw new ConflictException(`Failed to update user (${upd.status})`);
    }

    const prisma = await this.databaseService.getVerifiedClient();
    await this.auditService.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'auth.user_updated',
      targetType: 'auth_user',
      targetId: kcUserId,
      metadata: { authInstanceId: instance.id },
    });

    return { updated: true };
  }

  async listRealmRoles(userId: string, workspaceId: string, instanceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const instance = await this.resolveReadyInstance(workspaceId, instanceId);
    const admin = this.adminFactory();
    const res = await admin.request<Array<{ id: string; name: string; description?: string }>>(
      `/admin/realms/${encodeURIComponent(instance.realmName)}/roles`,
    );
    const roles = Array.isArray(res.data) ? res.data : [];
    return roles.filter(
      (r) =>
        !r.name.startsWith('default-roles-') &&
        r.name !== 'uma_authorization' &&
        r.name !== 'offline_access',
    );
  }

  async createRealmRole(
    userId: string,
    workspaceId: string,
    instanceId: string,
    body: { name?: string; description?: string },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const instance = await this.resolveReadyInstance(workspaceId, instanceId);
    const name = (body.name ?? '').trim();
    if (!/^[A-Za-z0-9_.-]{2,48}$/.test(name)) {
      throw new BadRequestException('Role name must be 2–48 alphanumeric, underscore, dot, or hyphen chars');
    }
    const admin = this.adminFactory();
    const res = await admin.request(
      `/admin/realms/${encodeURIComponent(instance.realmName)}/roles`,
      {
        method: 'POST',
        body: JSON.stringify({ name, description: body.description?.trim().slice(0, 160) || '' }),
      },
    );
    if (res.status >= 400 && res.status !== 409) {
      throw new ConflictException(`Failed to create realm role (${res.status})`);
    }
    return { name };
  }

  async getUserRealmRoles(userId: string, workspaceId: string, instanceId: string, kcUserId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const instance = await this.resolveReadyInstance(workspaceId, instanceId);
    const admin = this.adminFactory();
    const res = await admin.request<Array<{ id: string; name: string }>>(
      `/admin/realms/${encodeURIComponent(instance.realmName)}/users/${keycloakUserSegment(kcUserId)}/role-mappings/realm`,
    );
    return Array.isArray(res.data) ? res.data : [];
  }

  async setUserRealmRole(
    userId: string,
    workspaceId: string,
    instanceId: string,
    kcUserId: string,
    body: { roleName?: string; action?: 'assign' | 'remove' },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const instance = await this.resolveReadyInstance(workspaceId, instanceId);
    const roleName = (body.roleName ?? '').trim();
    if (!roleName) throw new BadRequestException('roleName is required');

    const admin = this.adminFactory();
    const roleRes = await admin.request<{ id: string; name: string }>(
      `/admin/realms/${encodeURIComponent(instance.realmName)}/roles/${encodeURIComponent(roleName)}`,
    );
    if (roleRes.status !== 200 || !roleRes.data) {
      throw new NotFoundException(`Realm role "${roleName}" not found`);
    }

    const method = body.action === 'remove' ? 'DELETE' : 'POST';
    const upd = await admin.request(
      `/admin/realms/${encodeURIComponent(instance.realmName)}/users/${keycloakUserSegment(kcUserId)}/role-mappings/realm`,
      { method, body: JSON.stringify([{ id: roleRes.data.id, name: roleRes.data.name }]) },
    );
    if (upd.status >= 400) {
      throw new ConflictException(`Failed to ${body.action ?? 'assign'} role (${upd.status})`);
    }
    return { ok: true };
  }

  async listUserSessions(userId: string, workspaceId: string, instanceId: string, kcUserId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const instance = await this.resolveReadyInstance(workspaceId, instanceId);
    const admin = this.adminFactory();
    const res = await admin.request<Array<Record<string, unknown>>>(
      `/admin/realms/${encodeURIComponent(instance.realmName)}/users/${keycloakUserSegment(kcUserId)}/sessions`,
    );
    const list = Array.isArray(res.data) ? res.data : [];
    return list.map((s) => ({
      id: String(s.id),
      username: String(s.username ?? ''),
      userId: String(s.userId ?? kcUserId),
      ipAddress: s.ipAddress ? String(s.ipAddress) : null,
      start: typeof s.start === 'number' ? s.start : null,
      lastAccess: typeof s.lastAccess === 'number' ? s.lastAccess : null,
      clients: s.clients && typeof s.clients === 'object' ? Object.values(s.clients as Record<string, string>) : [],
    }));
  }

  async listRealmSessions(userId: string, workspaceId: string, instanceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const instance = await this.resolveReadyInstance(workspaceId, instanceId);
    const admin = this.adminFactory();
    const users = await this.listUsersAdvanced(userId, workspaceId, instanceId, { first: 0, max: 30 });
    const allSessions: Array<{
      id: string;
      username: string;
      userId: string;
      ipAddress: string | null;
      start: number | null;
      lastAccess: number | null;
      clients: string[];
    }> = [];
    for (const u of users) {
      const res = await admin.request<Array<Record<string, unknown>>>(
        `/admin/realms/${encodeURIComponent(instance.realmName)}/users/${encodeURIComponent(u.id)}/sessions`,
      );
      if (Array.isArray(res.data)) {
        for (const s of res.data) {
          allSessions.push({
            id: String(s.id),
            username: String(s.username ?? u.username),
            userId: u.id,
            ipAddress: s.ipAddress ? String(s.ipAddress) : null,
            start: typeof s.start === 'number' ? s.start : null,
            lastAccess: typeof s.lastAccess === 'number' ? s.lastAccess : null,
            clients: s.clients && typeof s.clients === 'object' ? Object.values(s.clients as Record<string, string>) : [],
          });
        }
      }
    }
    return allSessions;
  }

  async revokeSession(userId: string, workspaceId: string, instanceId: string, sessionId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const instance = await this.resolveReadyInstance(workspaceId, instanceId);
    const admin = this.adminFactory();
    const res = await admin.request(
      `/admin/realms/${encodeURIComponent(instance.realmName)}/sessions/${encodeURIComponent(sessionId)}`,
      { method: 'DELETE' },
    );
    if (res.status >= 400 && res.status !== 404) {
      throw new ConflictException(`Failed to revoke session (${res.status})`);
    }
    const prisma = await this.databaseService.getVerifiedClient();
    await this.auditService.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'auth.session_revoked',
      targetType: 'auth_session',
      targetId: sessionId,
      metadata: { authInstanceId: instance.id },
    });
    return { revoked: true };
  }

  async revokeAllUserSessions(
    userId: string,
    workspaceId: string,
    instanceId: string,
    kcUserId: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const instance = await this.resolveReadyInstance(workspaceId, instanceId);
    const admin = this.adminFactory();
    const res = await admin.request(
      `/admin/realms/${encodeURIComponent(instance.realmName)}/users/${keycloakUserSegment(kcUserId)}/logout`,
      { method: 'POST' },
    );
    if (res.status >= 400) {
      throw new ConflictException(`Failed to revoke user sessions (${res.status})`);
    }
    const prisma = await this.databaseService.getVerifiedClient();
    await this.auditService.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'auth.user_sessions_revoked_all',
      targetType: 'auth_user',
      targetId: kcUserId,
      metadata: { authInstanceId: instance.id },
    });
    return { revokedAll: true };
  }

  // ==================== Analytics & Events ====================

  async getAnalyticsAndEvents(
    userId: string,
    workspaceId: string,
    instanceId: string,
    maxEvents = 50,
  ) {
    await this.authz.requireMembership(userId, workspaceId);
    const instance = await this.resolveReadyInstance(workspaceId, instanceId);
    const admin = this.adminFactory();

    const users = await this.listUsersAdvanced(userId, workspaceId, instanceId, { first: 0, max: 50 });
    const sessions = await this.listRealmSessions(userId, workspaceId, instanceId);

    const realmRes = await admin.request<{ eventsEnabled?: boolean; eventsExpiration?: number }>(
      `/admin/realms/${encodeURIComponent(instance.realmName)}`,
    );
    const eventsEnabled = Boolean(realmRes.data?.eventsEnabled);

    const limit = Math.min(100, Math.max(10, Math.floor(maxEvents)));
    const eventsRes = await admin.request<Array<Record<string, unknown>>>(
      `/admin/realms/${encodeURIComponent(instance.realmName)}/events?max=${limit}`,
    );
    const rawEvents = Array.isArray(eventsRes.data) ? eventsRes.data : [];

    const events = rawEvents.map((ev) => ({
      time: typeof ev.time === 'number' ? ev.time : null,
      type: String(ev.type ?? 'UNKNOWN'),
      clientId: ev.clientId ? String(ev.clientId) : null,
      userId: ev.userId ? String(ev.userId) : null,
      error: ev.error ? String(ev.error) : null,
    }));

    const countByType = (t: string) => events.filter((e) => e.type === t).length;

    return {
      instanceId: instance.id,
      realmName: instance.realmName,
      users: {
        total: instance.observedUserCount || users.length,
        enabled: users.filter((u) => u.enabled).length,
        disabled: users.filter((u) => !u.enabled).length,
        verifiedEmail: users.filter((u) => u.emailVerified).length,
      },
      activeSessionsCount: sessions.length,
      eventsEnabled,
      eventsAvailable: eventsRes.status === 200,
      eventCounts: eventsEnabled
        ? {
            logins: countByType('LOGIN'),
            loginErrors: countByType('LOGIN_ERROR'),
            registrations: countByType('REGISTER'),
            passwordResets: countByType('RESET_PASSWORD') + countByType('SEND_RESET_PASSWORD'),
            mfaEvents: countByType('UPDATE_TOTP') + countByType('VERIFY_TOTP'),
          }
        : null,
      eventsNote: eventsEnabled
        ? null
        : 'User event logging is currently disabled on this authentication instance; user counts and active sessions are live.',
      recentEvents: events,
    };
  }

  // ==================== Integration Guide ====================

  async getIntegrationGuide(userId: string, workspaceId: string, instanceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const instance = await this.resolveReadyInstance(workspaceId, instanceId);
    const kcBase = this.getKeycloakBaseUrl();
    const realmBase = `${kcBase}/realms/${instance.realmName}`;

    return {
      instanceId: instance.id,
      displayName: instance.displayName,
      realmName: instance.realmName,
      issuerUrl: instance.issuerUrl,
      discoveryUrl: instance.discoveryUrl,
      authorizationEndpoint: `${realmBase}/protocol/openid-connect/auth`,
      tokenEndpoint: `${realmBase}/protocol/openid-connect/token`,
      jwksEndpoint: instance.jwksUrl,
      logoutEndpoint: `${realmBase}/protocol/openid-connect/logout`,
      userInfoEndpoint: `${realmBase}/protocol/openid-connect/userinfo`,
      clients: instance.clients.map((c) => ({
        id: c.id,
        name: c.name,
        clientId: c.clientId,
        clientType: c.clientType,
        redirectUris: c.redirectUris,
        webOrigins: c.webOrigins,
      })),
    };
  }
}
