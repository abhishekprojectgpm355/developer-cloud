import test from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import {
  defaultAuthAppearance,
  validateAuthAppearanceConfig,
  validateBrandingImageBuffer,
} from '@cloud/provisioning';
import { AuthAppearanceService } from '../app-auth/auth-appearance.service';

test('APP-13-01: Appearance validation rejects XSS, invalid HEX colors, and unsafe URLs', () => {
  const base = defaultAuthAppearance('StudentHub');
  assert.equal(validateAuthAppearanceConfig(base, 'StudentHub').appName, 'StudentHub');

  assert.throws(
    () => validateAuthAppearanceConfig({ ...base, appName: '<script>alert(1)</script>' }),
    /HTML tags/,
  );
  assert.throws(
    () => validateAuthAppearanceConfig({ ...base, primaryColor: 'red' }),
    /#RRGGBB/,
  );
  assert.throws(
    () => validateAuthAppearanceConfig({ ...base, privacyPolicyUrl: 'javascript:alert(1)' }),
    /invalid|script/i,
  );
  assert.throws(
    () => validateAuthAppearanceConfig({ ...base, termsOfServiceUrl: 'http://evil.example.com/tos' }),
    /https:\/\//,
  );
});

test('APP-13-02: Branding asset validation accepts valid PNG and rejects SVG/HTML/oversized files', () => {
  // Minimal valid 24-byte PNG header with 32x32 IHDR
  const png = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png, 0);
  png.writeUInt32BE(32, 16);
  png.writeUInt32BE(32, 20);
  const parsed = validateBrandingImageBuffer(png, 'image/png');
  assert.equal(parsed.mimeType, 'image/png');
  assert.equal(parsed.width, 32);

  assert.throws(
    () => validateBrandingImageBuffer(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'image/svg+xml'),
    /SVG and HTML/,
  );
  assert.throws(
    () => validateBrandingImageBuffer(Buffer.from('<html><body>hi</body></html>'), 'text/html'),
    /SVG and HTML/,
  );
  assert.throws(
    () => validateBrandingImageBuffer(Buffer.alloc(600 * 1024), 'image/png'),
    /512 KiB/,
  );
});

test('APP-13-03: AuthAppearanceService enforces RBAC, cross-tenant isolation, atomic publish, and published-only asset access', async () => {
  let dbUpdated = false;
  const fakePrisma = {
    authInstance: {
      findFirst: async ({ where }: { where: { workspaceId: string } }) =>
        where.workspaceId === 'ws_a'
          ? {
              id: 'inst_a',
              workspaceId: 'ws_a',
              realmName: 'dc-realm-a',
              displayName: 'App A',
              issuerUrl: 'http://127.0.0.1:8080/realms/dc-realm-a',
              draftAppearanceJson: null,
              publishedAppearanceJson: null,
              previousAppearanceJson: null,
              appearanceVersion: 0,
              appearanceUpdatedAt: null,
              resource: { status: 'READY', isSimulation: false, deletedAt: null },
            }
          : null,
      findUnique: async () => ({
        id: 'inst_a',
        publishedAppearanceJson: { logoAssetId: 'ast_pub_1', faviconAssetId: null },
      }),
      update: async () => {
        dbUpdated = true;
        return { appearanceVersion: 1, appearanceUpdatedAt: new Date() };
      },
    },
    authBrandingAsset: {
      findMany: async () => [],
      findFirst: async () => null,
    },
  };

  const svc = new AuthAppearanceService(
    { getVerifiedClient: async () => fakePrisma } as never,
    {
      requireMembership: async (_u: string, _w: string, roles?: string[]) => {
        if (roles && !roles.includes('VIEWER')) {
          throw new ForbiddenException('Insufficient role');
        }
        return { role: 'VIEWER' };
      },
    } as never,
    { record: async () => {} } as never,
  );

  // VIEWER can read, cannot save/publish
  const got = await svc.getAppearance('u_viewer', 'ws_a', 'inst_a');
  assert.equal(got.instanceId, 'inst_a');
  await assert.rejects(() => svc.saveDraft('u_viewer', 'ws_a', 'inst_a', {}), ForbiddenException);
  await assert.rejects(() => svc.publishAppearance('u_viewer', 'ws_a', 'inst_a'), ForbiddenException);

  // OWNER in ws_b cannot access ws_a instance
  const ownerSvc = new AuthAppearanceService(
    { getVerifiedClient: async () => fakePrisma } as never,
    { requireMembership: async () => ({ role: 'OWNER' }) } as never,
    { record: async () => {} } as never,
  );
  await assert.rejects(() => ownerSvc.getAppearance('u_b', 'ws_b', 'inst_a'), NotFoundException);

  // Publish must NOT update DB if Keycloak fails
  ownerSvc.setAdminClientFactoryForTesting(
    () =>
      ({
        request: async () => ({ status: 503, data: 'Keycloak down' }),
      }) as never,
  );
  await assert.rejects(() => ownerSvc.publishAppearance('u_a', 'ws_a', 'inst_a'), ConflictException);
  assert.equal(dbUpdated, false);

  // Unpublished asset is blocked from public endpoint
  await assert.rejects(
    () => ownerSvc.getPublishedBrandingAsset('inst_a', 'ast_draft_only'),
    NotFoundException,
  );

  // Cross-instance asset reference in draft is rejected
  await assert.rejects(
    () =>
      ownerSvc.saveDraft('u_a', 'ws_a', 'inst_a', {
        ...defaultAuthAppearance('App A'),
        logoAssetId: 'ast_other_workspace',
      }),
    BadRequestException,
  );
});
