import test from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
  assertSafeExternalHttpsUrl,
  buildKeycloakEmailRealmAttributes,
  defaultAuthEmailTemplates,
  validateAuthEmailTemplatesConfig,
  validateSecurityPolicyInput,
} from '@cloud/provisioning';
import { AdvancedAuthService } from '../app-auth/advanced-auth.service';

test('AUTH-16-01: Email template validation blocks HTML/FreeMarker injection and invalid HEX colors', () => {
  const base = defaultAuthEmailTemplates('StudentHub');
  const valid = validateAuthEmailTemplatesConfig(base, 'StudentHub');
  assert.equal(valid.appName, 'StudentHub');

  assert.throws(
    () =>
      validateAuthEmailTemplatesConfig({
        ...base,
        verifyEmail: { ...base.verifyEmail, heading: '<script>alert(1)</script>' },
      }),
    /HTML tags/,
  );
  assert.throws(
    () =>
      validateAuthEmailTemplatesConfig({
        ...base,
        passwordReset: { ...base.passwordReset, body: 'Hello ${user.secret}' },
      }),
    /template expressions/,
  );
  assert.throws(
    () => validateAuthEmailTemplatesConfig({ ...base, primaryColor: 'blue' }),
    /#RRGGBB/,
  );

  const attrs = buildKeycloakEmailRealmAttributes(valid, null);
  assert.equal(attrs.dcEmailAppName, 'StudentHub');
  assert.equal(attrs.dcEmailVerifyButton, 'Verify Email');
});

test('AUTH-16-02: SSRF protection blocks http://, localhost, and cloud metadata IPs for generic OIDC', async () => {
  await assert.rejects(
    () => assertSafeExternalHttpsUrl('http://idp.example.com/auth', 'authorizationUrl'),
    /https:\/\//,
  );
  await assert.rejects(
    () => assertSafeExternalHttpsUrl('https://localhost:8443/auth', 'authorizationUrl'),
    /internal or loopback/,
  );
  await assert.rejects(
    () => assertSafeExternalHttpsUrl('https://169.254.169.254/latest/meta-data', 'tokenUrl'),
    /private or metadata/,
  );
  await assert.rejects(
    () => assertSafeExternalHttpsUrl('https://127.0.0.1/jwks', 'jwksUrl'),
    /private or metadata/,
  );
});

test('AUTH-16-03: Security policy validation enforces bounds and lockout-risk confirmation', () => {
  const valid = validateSecurityPolicyInput({
    passwordMinLength: 14,
    ssoSessionIdleTimeoutSec: 900,
    ssoSessionMaxLifespanSec: 3600,
  });
  assert.equal(valid.passwordMinLength, 14);

  assert.throws(() => validateSecurityPolicyInput({ passwordMinLength: 4 }), /between 8 and 64/);
  assert.throws(
    () =>
      validateSecurityPolicyInput({
        ssoSessionIdleTimeoutSec: 7200,
        ssoSessionMaxLifespanSec: 3600,
      }),
    /cannot exceed/,
  );
});

test('AUTH-16-04: RBAC blocks VIEWER from security-sensitive mutations and IdP secrets are never returned', async () => {
  const viewerAuthz = {
    requireMembership: async (_u: string, _w: string, allowedRoles?: string[]) => {
      if (allowedRoles && !allowedRoles.includes('VIEWER')) {
        throw new ForbiddenException('Insufficient workspace role');
      }
      return { role: 'VIEWER' };
    },
  };
  const fakeDb = {
    getVerifiedClient: async () => ({
      authInstance: {
        findFirst: async () => ({
          id: 'ai1',
          realmName: 'dc-realm-test',
          resource: { status: 'READY' },
          clients: [],
          brandingAssets: [],
        }),
      },
      authIdentityProvider: {
        findMany: async () => [
          {
            id: 'idp1',
            providerType: 'GOOGLE',
            alias: 'google',
            displayName: 'Google',
            enabled: false,
            clientId: 'cid-123',
            encryptedClientSecret: 'super-encrypted-blob',
            issuerUrl: null,
            authorizationUrl: null,
            tokenUrl: null,
            jwksUrl: null,
            userInfoUrl: null,
            scopes: 'openid email profile',
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ],
      },
    }),
  };

  const svc = new AdvancedAuthService(fakeDb as never, viewerAuthz as never, {} as never);
  const idps = await svc.listIdentityProviders('u1', 'w1', 'ai1');
  assert.equal(idps.length, 1);
  assert.equal('encryptedClientSecret' in idps[0]!, false);
  assert.equal(idps[0]!.hasSecret, true);

  await assert.rejects(
    () => svc.upsertIdentityProvider('u1', 'w1', 'ai1', { providerType: 'GOOGLE' }),
    ForbiddenException,
  );
  await assert.rejects(
    () => svc.publishEmailTemplates('u1', 'w1', 'ai1'),
    ForbiddenException,
  );
  await assert.rejects(
    () => svc.updateSecurityPolicy('u1', 'w1', 'ai1', { passwordMinLength: 12 }),
    ForbiddenException,
  );
  await assert.rejects(
    () => svc.revokeSession('u1', 'w1', 'ai1', 'sess-1'),
    ForbiddenException,
  );

  // Also check lockout confirmation requirement for OWNER
  const ownerAuthz = { requireMembership: async () => ({ role: 'OWNER' }) };
  const ownerSvc = new AdvancedAuthService(fakeDb as never, ownerAuthz as never, {} as never);
  await assert.rejects(
    () => ownerSvc.updateSecurityPolicy('u1', 'w1', 'ai1', { verifyEmail: true }),
    BadRequestException,
  );
});
