import assert from 'node:assert/strict';
import test from 'node:test';
import { BadRequestException, ConflictException, ForbiddenException, HttpException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { AdminMfaService, generateTotpCode } from '../admin/admin-mfa.service';
import { PlatformAdminGuard } from '../admin/platform-admin.guard';
import { BetaService } from '../beta/beta.service';

test('BETA-01 & BETA-02: Single-use email-bound beta invitation & permanent fail-closed feature gates', async () => {
  const rawToken = 'dcloud_beta_test_token_123456';
  const tokenHash = createHash('sha256').update(rawToken).digest('hex');
  let usedAt: Date | null = null;

  const fakePrisma = {
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        betaInvitation: {
          findUnique: async ({ where }: { where: { tokenHash: string } }) =>
            where.tokenHash === tokenHash
              ? {
                  id: 'inv_1',
                  email: 'student@example.com',
                  tokenHash,
                  expiresAt: new Date(Date.now() + 60_000),
                  usedAt,
                  revokedAt: null,
                }
              : null,
          updateMany: async () => {
            usedAt = new Date();
            return { count: 1 };
          },
        },
      }),
  };

  const beta = new BetaService({ getVerifiedClient: async () => fakePrisma } as never);
  await assert.rejects(
    () => beta.redeemBetaInvitation(rawToken, 'wrong@example.com'),
    (err: unknown) => err instanceof BadRequestException,
  );
  const ok = await beta.redeemBetaInvitation(rawToken, 'student@example.com');
  assert.equal(ok.redeemed, true);
  await assert.rejects(
    () => beta.redeemBetaInvitation(rawToken, 'student@example.com'),
    (err: unknown) => err instanceof ConflictException,
  );

  const gates = beta.mergeFeatureGates({
    arbitraryBuilds: true,
    directS3Writes: true,
    paidPlans: true,
    paymentCollection: true,
  });
  assert.equal(gates.arbitraryBuilds, false);
  assert.equal(gates.directS3Writes, false);
  assert.equal(gates.paidPlans, false);
  assert.equal(gates.paymentCollection, false);
});

test('MFA-01: Session-bound MFA, TOTP replay prevention, and rate limiting work', async () => {
  process.env.CUSTOMER_CREDENTIAL_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const kv = new Map<string, string>();
  const fakeValkey = {
    get: async (k: string) => kv.get(k) ?? null,
    set: async (k: string, v: string) => { kv.set(k, v); },
    del: async (k: string) => { kv.delete(k); },
    setIfAbsent: async (key: string, value: string) => {
      if (kv.has(key)) return false;
      kv.set(key, value);
      return true;
    },
    increment: async (k: string) => {
      const next = Number(kv.get(k) ?? '0') + 1;
      kv.set(k, String(next));
      return next;
    },
  };

  let storedMember: Record<string, unknown> = { userId: 'adm_1', mfaEnabled: false };
  const fakePrisma = {
    platformAdminMember: {
      updateMany: async ({ data }: { data: Record<string, unknown> }) => {
        storedMember = { ...storedMember, ...data };
        return { count: 1 };
      },
      findUnique: async () => storedMember,
    },
  };

  const mfa = new AdminMfaService(
    { getVerifiedClient: async () => fakePrisma } as never,
    fakeValkey as never,
  );
  const enrolled = await mfa.enrollMfa('adm_1', 'owner@example.com');
  const code = generateTotpCode(enrolled.secretBase32);

  // Verify on session A
  await mfa.verifyAndActivateMfa('adm_1', code, 'sess_A');
  // Replay same TOTP code -> rejected
  await assert.rejects(
    () => mfa.verifyAndActivateMfa('adm_1', code, 'sess_A'),
    (err: unknown) => err instanceof BadRequestException,
  );

  // Session B cannot reuse Session A's MFA verification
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
              userId: 'adm_1',
              role: 'PLATFORM_OWNER',
              isActive: true,
              mfaEnabled: true,
              mfaVerifiedAt: new Date(),
            }),
          },
        }),
      } as never,
      fakeValkey as never,
    );
    await assert.rejects(
      () =>
        guard.canActivate({
          getHandler: () => ({}),
          getClass: () => ({}),
          switchToHttp: () => ({
            getRequest: () => ({
              url: '/api/v1/admin/beta/controls',
              authSession: { principalType: 'SESSION', user: { id: 'adm_1' }, session: { id: 'sess_B' } },
            }),
          }),
        } as never),
      (err: unknown) => err instanceof ForbiddenException,
    );
  } finally {
    process.env.ADMIN_MFA_ENFORCED = prev;
  }

  // Rate limiting after 5 failed attempts
  for (let i = 0; i < 5; i++) {
    await assert.rejects(() => mfa.verifyAndActivateMfa('adm_1', '000000', 'sess_A'));
  }
  await assert.rejects(
    () => mfa.verifyAndActivateMfa('adm_1', '000000', 'sess_A'),
    (err: unknown) => err instanceof HttpException && err.getStatus() === 429,
  );
});
