import assert from 'node:assert/strict';
import test from 'node:test';
import { ForbiddenException } from '@nestjs/common';
import {
  AdminMfaService,
  generateTotpCode,
  verifyTotpCode,
} from '../admin/admin-mfa.service';
import { PlatformAdminGuard } from '../admin/platform-admin.guard';
import { assertProductionReleaseConfig } from '../config/production-guard';
import { getPublicPlatformEndpoints } from '../config/platform-urls';

test('E3-01: TOTP MFA enrollment, code verification, and one-time recovery code work', async () => {
  process.env.CUSTOMER_CREDENTIAL_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  let storedMember: Record<string, unknown> = { userId: 'adm_1' };

  const fakePrisma = {
    platformAdminMember: {
      updateMany: async ({ data }: { data: Record<string, unknown> }) => {
        storedMember = { ...storedMember, ...data };
        return { count: 1 };
      },
      findUnique: async () => storedMember,
    },
  };

  const mfa = new AdminMfaService({ getVerifiedClient: async () => fakePrisma } as never);
  const enrolled = await mfa.enrollMfa('adm_1', 'owner@example.com');
  assert.ok(enrolled.otpauthUri.startsWith('otpauth://totp/DeveloperCloud:'));
  assert.equal(enrolled.recoveryCodes.length, 8);

  const code = generateTotpCode(enrolled.secretBase32);
  assert.equal(verifyTotpCode(enrolled.secretBase32, code), true);

  const verified = await mfa.verifyAndActivateMfa('adm_1', code);
  assert.equal(verified.mfaEnabled, true);
  assert.equal(verified.method, 'TOTP');

  // One-time recovery code works once and is consumed
  const recCode = enrolled.recoveryCodes[0]!;
  const recRes = await mfa.verifyAndActivateMfa('adm_1', recCode);
  assert.equal(recRes.method, 'RECOVERY_CODE');
  assert.equal(recRes.remainingRecoveryCodes, 7);
});

test('E3-02: PlatformAdminGuard blocks unverified MFA when ADMIN_MFA_ENFORCED=true', async () => {
  const prev = process.env.ADMIN_MFA_ENFORCED;
  process.env.ADMIN_MFA_ENFORCED = 'true';
  try {
    const guard = new PlatformAdminGuard(
      { getAllAndOverride: (key: string) => key === 'platform_admin_roles' ? ['PLATFORM_OWNER'] : undefined } as never,
      {
        getVerifiedClient: async () => ({
          platformAdminMember: {
            findUnique: async () => ({
              id: 'm1',
              userId: 'u1',
              role: 'PLATFORM_OWNER',
              isActive: true,
              mfaEnabled: false,
              mfaVerifiedAt: null,
            }),
          },
        }),
      } as never,
    );
    const ctx = {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({
          url: '/api/v1/admin/billing/pricing',
          authSession: { principalType: 'SESSION', user: { id: 'u1' } },
        }),
      }),
    };
    await assert.rejects(
      () => guard.canActivate(ctx as never),
      (err: unknown) => err instanceof ForbiddenException,
    );
  } finally {
    process.env.ADMIN_MFA_ENFORCED = prev;
  }
});

test('E6-01: assertProductionReleaseConfig fails closed on missing secrets or .test domains', () => {
  assert.throws(() =>
    assertProductionReleaseConfig({
      PLATFORM_RELEASE_MODE: 'production',
      BETTER_AUTH_SECRET: 'short',
      CONSOLE_DOMAIN: 'console.devcloud.test',
    }),
  );

  assert.doesNotThrow(() =>
    assertProductionReleaseConfig({
      PLATFORM_RELEASE_MODE: 'production',
      DATABASE_URL: 'postgresql://cloud:strong-pg-secret@postgres:5432/cloud',
      CUSTOMER_DATABASE_URL: 'postgresql://tenant:strong-tenant-secret@customer-postgres:5432/cloud',
      SECRETS_MANAGER_ENCRYPTION_KEY: 'f'.repeat(64),
      CONTAINER_ENV_ENCRYPTION_KEY: 'a1'.repeat(32),
      SERVICE_GATEWAY_TOKEN: 'b2'.repeat(32),
      APP_BASE_URL: 'https://console.devcloud-release.net',
      BETTER_AUTH_URL: 'https://console.devcloud-release.net',
      WEB_BASE_URL: 'https://console.devcloud-release.net',
      API_PUBLIC_URL: 'https://api.devcloud-release.net/api/v1',
      ALLOWED_ORIGINS: 'https://console.devcloud-release.net',
      TRUSTED_PROXY_HOPS: '1',
      RUNTIME_AGENT_URL: 'http://runtime-agent:4010',
      PLATFORM_BACKUP_DIR: '/var/lib/devcloud/backups',
      BACKUP_DESTINATION_URI: 's3:https://backups.devcloud-release.net/cloud',
      BETTER_AUTH_SECRET: 'a'.repeat(48),
      CUSTOMER_CREDENTIAL_ENCRYPTION_KEY: 'b'.repeat(64),
      STORAGE_PRESIGN_SECRET: 'c'.repeat(48),
      BUILD_AGENT_TOKEN: 'd'.repeat(48),
      RUNTIME_AGENT_TOKEN: 'e'.repeat(48),
      SIMULATED_PAYMENTS_ENABLED: 'false',
      UNTRUSTED_BUILDS_ENABLED: 'false',
      ADMIN_MFA_ENFORCED: 'true',
      REQUIRE_GVISOR: 'true',
      BUILD_AGENT_URL: 'http://build-agent:4020',
      CONSOLE_DOMAIN: 'console.devcloud-release.net',
      API_DOMAIN: 'api.devcloud-release.net',
      STATIC_APPS_DOMAIN: 'sites.devcloud-release.net',
      CONTAINER_APPS_DOMAIN: 'apps.devcloud-release.net',
    }),
  );
});

test('Public endpoint discovery omits internal services in production', () => {
  const endpoints = getPublicPlatformEndpoints({
    PLATFORM_RELEASE_MODE: 'production',
    WEB_BASE_URL: 'https://console.devcloud-release.net',
    API_PUBLIC_URL: 'https://api.devcloud-release.net/api/v1',
    KEYCLOAK_URL: 'http://keycloak:8080',
    REGISTRY_PUBLIC_URL: 'https://registry.devcloud-release.net',
    S3_ENDPOINT: 'http://storage:8333',
  });

  assert.equal(endpoints.apiOrigin, 'https://api.devcloud-release.net/api/v1');
  assert.equal(endpoints.authIssuerBase, null);
  assert.equal(endpoints.storagePublicOrigin, null);
  assert.equal(endpoints.registryOrigin, 'https://registry.devcloud-release.net');
});
