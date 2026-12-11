import assert from 'node:assert/strict';
import test from 'node:test';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { resolveApiKeyRoutePolicy } from '../api-keys/api-key-scopes';
import { AuthGuard, hashApiKeySecret } from '../auth/auth.guard';
import { BillingService } from '../billing/billing.service';

test('BIL-01: FREE workspace billing estimate totals 0 and DEVELOPER_PLUS is non-purchasable', async () => {
  const fakePrisma = {
    platformPlan: {
      updateMany: async () => ({ count: 1 }),
      findUnique: async () => null,
      findMany: async () => [
        {
          id: 'p_free',
          code: 'FREE',
          name: 'Free',
          description: 'Default',
          status: 'ACTIVE',
          versions: [{ id: 'pv_free_1', versionNumber: 1, quotasJson: {} }],
        },
        {
          id: 'p_plus',
          code: 'DEVELOPER_PLUS',
          name: 'Developer Plus',
          description: 'Draft',
          status: 'DRAFT',
          versions: [{ id: 'pv_plus_1', versionNumber: 1, quotasJson: {} }],
        },
      ],
    },
    infraCostConfig: { upsert: async () => ({}) },
    workspacePlanAssignment: {
      findUnique: async () => ({
        id: 'wpa_1',
        workspaceId: 'ws_1',
        planId: 'p_free',
        planVersionId: 'pv_free_1',
        subscriptionStatus: 'FREE',
        billingCycleStart: new Date('2026-12-01T00:00:00Z'),
        billingCycleEnd: new Date('2027-01-01T00:00:00Z'),
        cancelAtPeriodEnd: false,
        plan: { id: 'p_free', code: 'FREE', name: 'Free', status: 'ACTIVE' },
        planVersion: { id: 'pv_free_1', versionNumber: 1, quotasJson: {}, pricingVersions: [] },
      }),
    },
    usageAggregate: { findMany: async () => [] },
    billingAdjustment: { findMany: async () => [] },
    billingStatement: { findMany: async () => [] },
    workspaceBudgetConfig: { findUnique: async () => null },
    workspaceUsageAlert: { findMany: async () => [] },
    workspacePlanHistory: { findMany: async () => [] },
  };
  const service = new BillingService(
    { getVerifiedClient: async () => fakePrisma } as never,
    { requireMembership: async () => ({ role: 'OWNER' }) } as never,
  );

  const summary = await service.getBillingSummary('ws_1', 'user_1', '2026-12');
  assert.equal(summary.estimate.totalAmountMinor, 0);
  assert.equal(summary.estimate.formattedTotal, 'INR 0.00');
  assert.equal(summary.estimate.isFree, true);
  assert.equal(summary.planCatalog.every((p: { purchasable: boolean }) => p.purchasable === false), true);
});

test('BIL-02: Synthetic paid calculation uses exact BigInt math and skips UNAVAILABLE metrics', async () => {
  const fakePrisma = {
    platformPlan: { updateMany: async () => ({ count: 1 }), findMany: async () => [] },
    infraCostConfig: { upsert: async () => ({}) },
    workspacePlanAssignment: {
      findUnique: async () => ({
        id: 'wpa_2',
        workspaceId: 'ws_2',
        planId: 'p_plus',
        planVersionId: 'pv_plus_1',
        subscriptionStatus: 'ACTIVE',
        billingCycleStart: new Date('2026-12-01T00:00:00Z'),
        billingCycleEnd: new Date('2027-01-01T00:00:00Z'),
        cancelAtPeriodEnd: false,
        plan: { id: 'p_plus', code: 'DEVELOPER_PLUS', name: 'Developer Plus', status: 'DRAFT' },
        planVersion: {
          id: 'pv_plus_1',
          versionNumber: 1,
          quotasJson: {},
          pricingVersions: [
            {
              id: 'pr_syn_1',
              code: 'SYNTHETIC_LOCAL_V1',
              currency: 'INR',
              monthlyBaseMinor: 49900,
              isSyntheticFixture: true,
              rates: [
                {
                  metricId: 'storage.reserved_mib',
                  serviceType: 'OBJECT_STORAGE',
                  unit: 'MiB',
                  includedQuantity: 1024n,
                  unitPriceMinorNum: 150n,
                  unitPriceMinorDen: 1n,
                  billingUnitStep: 1n,
                  isBillable: true,
                },
                {
                  metricId: 'static.traffic_bytes',
                  serviceType: 'STATIC_SITE',
                  unit: 'bytes',
                  includedQuantity: 0n,
                  unitPriceMinorNum: 100n,
                  unitPriceMinorDen: 1n,
                  billingUnitStep: 1024n,
                  isBillable: true,
                },
              ],
            },
          ],
        },
      }),
    },
    usageAggregate: {
      findMany: async () => [
        { metricId: 'storage.reserved_mib', observedTotal: 1124n, unit: 'MiB', quality: 'OBSERVED', missingCount: 0 },
        { metricId: 'static.traffic_bytes', observedTotal: 0n, unit: 'bytes', quality: 'UNAVAILABLE', missingCount: 1 },
      ],
    },
    billingAdjustment: { findMany: async () => [{ amountMinor: -5000 }] },
    billingStatement: { findMany: async () => [] },
    workspaceBudgetConfig: { findUnique: async () => null },
    workspaceUsageAlert: { findMany: async () => [] },
    workspacePlanHistory: { findMany: async () => [] },
  };
  const service = new BillingService(
    { getVerifiedClient: async () => fakePrisma } as never,
    { requireMembership: async () => ({ role: 'OWNER' }) } as never,
  );

  const summary = await service.getBillingSummary('ws_2', 'user_1', '2026-12');
  // Base 49900 + (1124 - 1024 = 100 MiB * 150 paise = 15000) - 5000 adjustment = 59900 paise (INR 599.00)
  assert.equal(summary.estimate.baseAmountMinor, 49900);
  assert.equal(summary.estimate.usageAmountMinor, 15000);
  assert.equal(summary.estimate.adjustmentAmountMinor, -5000);
  assert.equal(summary.estimate.totalAmountMinor, 59900);
  assert.equal(summary.estimate.incompleteDataWarning, true);
  assert.equal(
    summary.estimate.lineItems.some((li: { metricId: string | null }) => li.metricId === 'static.traffic_bytes'),
    false,
  );
});

test('BIL-03: Duplicate statement finalization for same period is rejected with ConflictException', async () => {
  const fakeTx = {
    billingStatement: {
      findUnique: async () => ({
        id: 'stmt_1',
        workspaceId: 'ws_1',
        planVersionId: 'pv_1',
        periodStart: new Date('2026-12-01T00:00:00Z'),
        periodEnd: new Date('2027-01-01T00:00:00Z'),
        status: 'DRAFT',
      }),
      findFirst: async () => ({ id: 'stmt_already_final' }),
    },
  };
  const fakePrisma = {
    $transaction: async (fn: (tx: typeof fakeTx) => Promise<unknown>) => fn(fakeTx),
  };
  const service = new BillingService(
    { getVerifiedClient: async () => fakePrisma } as never,
    {} as never,
  );

  await assert.rejects(
    () => service.finalizeStatement('admin_1', 'PLATFORM_OWNER', 'stmt_1', 'Monthly close'),
    (err: unknown) => err instanceof ConflictException,
  );
});

test('BIL-04 & BIL-05: API key scope deny-by-default for billing/admin & suspended workspace block', async () => {
  assert.equal(
    resolveApiKeyRoutePolicy('GET', '/api/v1/workspaces/ws_1/billing/summary').requiredScope,
    'billing:read',
  );
  assert.equal(
    resolveApiKeyRoutePolicy('PUT', '/api/v1/workspaces/ws_1/billing/budget').sessionOnly,
    true,
  );
  assert.equal(
    resolveApiKeyRoutePolicy('POST', '/api/v1/admin/billing/pricing').sessionOnly,
    true,
  );

  const secret = 'secret_token_value_1234567890abcdef';
  const fakePrisma = {
    developerApiKey: {
      findUnique: async () => ({
        id: 'k1',
        keyId: 'abcdef123456',
        secretHash: hashApiKeySecret(secret),
        workspaceId: 'ws_1',
        projectId: null,
        environmentId: null,
        creatorUserId: 'u_1',
        scopes: ['storage:write'],
        expiresAt: new Date(Date.now() + 60_000),
        revokedAt: null,
        lastUsedAt: new Date(),
        creator: { id: 'u_1', name: 'U', email: 'u@example.com', emailVerified: true, createdAt: new Date(), updatedAt: new Date() },
      }),
      update: async () => ({}),
    },
    userAccountControl: { findUnique: async () => null },
    workspaceAdminControl: { findUnique: async () => ({ status: 'SUSPENDED', suspensionReason: 'Policy hold' }) },
  };
  const guard = new AuthGuard(
    {} as never,
    { getVerifiedClient: async () => fakePrisma } as never,
  );
  const ctx = {
    switchToHttp: () => ({
      getRequest: () => ({
        url: '/api/v1/workspaces/ws_1/storage/buckets',
        method: 'POST',
        headers: { authorization: `Bearer dcloud_live_abcdef123456_${secret}` },
      }),
    }),
  };
  await assert.rejects(
    () => guard.canActivate(ctx as never),
    (err: unknown) => err instanceof ForbiddenException,
  );
});
