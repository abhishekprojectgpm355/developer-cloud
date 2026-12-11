import { VerifiedPrismaClient } from '@cloud/database';
import { getUtcBillingPeriod } from '@cloud/provisioning';
import type IORedis from 'ioredis';
import { randomUUID } from 'node:crypto';

export interface RenewalSweepSummary {
  status: 'SUCCEEDED' | 'SKIPPED_LOCKED';
  checkedCount: number;
  renewedCount: number;
  revertedToFreeCount: number;
  expiredGraceCount: number;
}

function getNextUtcPeriod(periodStart: Date): { periodStart: Date; periodEnd: Date } {
  const nextStart = new Date(
    Date.UTC(periodStart.getUTCFullYear(), periodStart.getUTCMonth() + 1, 1, 0, 0, 0, 0),
  );
  const nextEnd = new Date(
    Date.UTC(nextStart.getUTCFullYear(), nextStart.getUTCMonth() + 1, 1, 0, 0, 0, 0),
  );
  return { periodStart: nextStart, periodEnd: nextEnd };
}

export class SubscriptionRenewalWorker {
  constructor(
    private readonly db: VerifiedPrismaClient,
    private readonly redis?: IORedis,
  ) {}

  async runSweep(now: Date = new Date()): Promise<RenewalSweepSummary> {
    if (this.redis) {
      const lockKey = 'worker:subscription-renewal:lock';
      const acquired = await this.redis.set(lockKey, now.toISOString(), 'EX', 55, 'NX');
      if (!acquired) {
        return {
          status: 'SKIPPED_LOCKED',
          checkedCount: 0,
          renewedCount: 0,
          revertedToFreeCount: 0,
          expiredGraceCount: 0,
        };
      }
    }

    const dueAssignments = await this.db.workspacePlanAssignment.findMany({
      where: {
        subscriptionStatus: { in: ['ACTIVE', 'CANCEL_AT_PERIOD_END', 'PAST_DUE'] },
      },
      include: {
        plan: true,
        planVersion: { include: { pricingVersions: { orderBy: { createdAt: 'desc' }, take: 1 } } },
      },
    });

    const freePlan = await this.db.platformPlan.findUnique({
      where: { code: 'FREE' },
      include: { versions: { orderBy: { versionNumber: 'asc' }, take: 1 } },
    });

    let renewedCount = 0;
    let revertedToFreeCount = 0;
    let expiredGraceCount = 0;

    for (const assignment of dueAssignments) {
      // 1. Period-boundary cancellation
      if (
        assignment.subscriptionStatus === 'CANCEL_AT_PERIOD_END' &&
        assignment.billingCycleEnd &&
        now >= assignment.billingCycleEnd &&
        freePlan?.versions[0]
      ) {
        const nextPeriod = getUtcBillingPeriod(now);
        const reverted = await this.db.$transaction(async (tx) => {
          const update = await tx.workspacePlanAssignment.updateMany({
            where: { id: assignment.id, subscriptionStatus: 'CANCEL_AT_PERIOD_END', updatedAt: assignment.updatedAt },
            data: {
              planId: freePlan.id,
              planVersionId: freePlan.versions[0]!.id,
              pendingPlanVersionId: null,
              subscriptionStatus: 'FREE',
              cancelAtPeriodEnd: false,
              gracePeriodEndsAt: null,
              billingCycleStart: nextPeriod.periodStart,
              billingCycleEnd: nextPeriod.periodEnd,
              lastRenewalAttemptAt: now,
              reason: 'Subscription reverted to FREE at period boundary.',
            },
          });
          if (update.count !== 1) return false;
          await tx.workspacePlanHistory.create({
            data: {
              workspaceId: assignment.workspaceId,
              planId: freePlan.id,
              planVersionId: freePlan.versions[0]!.id,
              subscriptionStatus: 'FREE',
              reason: 'Period-end cancellation completed by renewal worker',
            },
          });
          return true;
        });
        if (reverted) revertedToFreeCount++;
        continue;
      }

      // 2. Grace period expiry -> non-destructive revert to FREE (never deletes resources)
      if (
        assignment.subscriptionStatus === 'PAST_DUE' &&
        assignment.gracePeriodEndsAt &&
        now >= assignment.gracePeriodEndsAt &&
        freePlan?.versions[0]
      ) {
        const nextPeriod = getUtcBillingPeriod(now);
        const reverted = await this.db.$transaction(async (tx) => {
          const update = await tx.workspacePlanAssignment.updateMany({
            where: {
              id: assignment.id,
              subscriptionStatus: 'PAST_DUE',
              gracePeriodEndsAt: assignment.gracePeriodEndsAt,
            },
            data: {
              planId: freePlan.id,
              planVersionId: freePlan.versions[0]!.id,
              pendingPlanVersionId: null,
              subscriptionStatus: 'FREE',
              gracePeriodEndsAt: null,
              billingCycleStart: nextPeriod.periodStart,
              billingCycleEnd: nextPeriod.periodEnd,
              lastRenewalAttemptAt: now,
              reason: 'Grace period expired; workspace reverted to FREE without deleting resources.',
            },
          });
          if (update.count !== 1) return false;
          await tx.workspacePlanHistory.create({
            data: {
              workspaceId: assignment.workspaceId,
              planId: freePlan.id,
              planVersionId: freePlan.versions[0]!.id,
              subscriptionStatus: 'FREE',
              reason: 'Past-due grace period expired',
            },
          });
          return true;
        });
        if (reverted) expiredGraceCount++;
        continue;
      }

      // 3. Active paid subscription due for renewal
      if (
        assignment.subscriptionStatus === 'ACTIVE' &&
        assignment.billingCycleEnd &&
        now >= assignment.billingCycleEnd
      ) {
        const nextPeriod = getNextUtcPeriod(assignment.billingCycleStart);
        const idemKey = `inv:${assignment.workspaceId}:${nextPeriod.periodStart.toISOString()}:${nextPeriod.periodEnd.toISOString()}`;
        const renewed = await this.db.$transaction(async (tx) => {
          const existingInv = await tx.invoice.findFirst({
            where: {
              OR: [
                { idempotencyKey: idemKey },
                {
                  workspaceId: assignment.workspaceId,
                  planVersionId: assignment.planVersionId,
                  periodStart: nextPeriod.periodStart,
                  periodEnd: nextPeriod.periodEnd,
                },
              ],
            },
            orderBy: { createdAt: 'asc' },
          });
          if (existingInv && (existingInv.workspaceId !== assignment.workspaceId ||
            existingInv.planVersionId !== assignment.planVersionId ||
            existingInv.periodStart.getTime() !== nextPeriod.periodStart.getTime() ||
            existingInv.periodEnd.getTime() !== nextPeriod.periodEnd.getTime() ||
            (existingInv.status !== 'OPEN' && existingInv.status !== 'PAID'))) return false;

          const claim = await tx.workspacePlanAssignment.updateMany({
            where: { id: assignment.id, subscriptionStatus: 'ACTIVE', updatedAt: assignment.updatedAt },
            data: {
              billingCycleStart: nextPeriod.periodStart,
              billingCycleEnd: nextPeriod.periodEnd,
              lastBilledPeriodStart: nextPeriod.periodStart,
              lastRenewalAttemptAt: now,
            },
          });
          if (claim.count !== 1) return false;
          if (existingInv) return true;

          const pricing = assignment.planVersion.pricingVersions[0] ?? null;
          const baseAmountMinor = Math.trunc(pricing?.monthlyBaseMinor ?? 0);
          const isSandbox = process.env.PLATFORM_RELEASE_MODE !== 'production';
          const yyyymm = `${nextPeriod.periodStart.getUTCFullYear()}${String(nextPeriod.periodStart.getUTCMonth() + 1).padStart(2, '0')}`;
          const invoiceNumber = `INV-${yyyymm}-${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;

          const inv = await tx.invoice.create({
            data: {
              invoiceNumber,
              workspaceId: assignment.workspaceId,
              planVersionId: assignment.planVersionId,
              pricingVersionId: pricing?.id ?? null,
              periodStart: nextPeriod.periodStart,
              periodEnd: nextPeriod.periodEnd,
              currency: pricing?.currency ?? 'INR',
              subtotalMinor: baseAmountMinor,
              adjustmentMinor: 0,
              totalAmountMinor: baseAmountMinor,
              status: baseAmountMinor === 0 ? 'PAID' : 'OPEN',
              isSandbox,
              taxDisclaimer: isSandbox ? 'TEST — NOT A TAX INVOICE' : 'TAX INVOICE',
              lineItemsSnapshot: [
                {
                  description: `${assignment.plan.name} renewal (${assignment.plan.code} v${assignment.planVersion.versionNumber})`,
                  quantity: 1,
                  unit: 'month',
                  unitAmountMinor: baseAmountMinor,
                  amountMinor: baseAmountMinor,
                },
              ] as never,
              issuedAt: now,
              dueAt: new Date(now.getTime() + 7 * 86_400_000),
              paidAt: baseAmountMinor === 0 ? now : null,
              idempotencyKey: idemKey,
            },
          });
          await tx.billingLedgerEntry.create({
            data: {
              workspaceId: assignment.workspaceId,
              invoiceId: inv.id,
              entryType: 'CHARGE',
              amountMinor: baseAmountMinor,
              currency: inv.currency,
              description: `Renewal invoice ${inv.invoiceNumber} issued`,
              idempotencyKey: `ledger:charge:${inv.id}`,
            },
          });
          return true;
        });
        if (renewed) renewedCount++;
      }
    }

    return {
      status: 'SUCCEEDED',
      checkedCount: dueAssignments.length,
      renewedCount,
      revertedToFreeCount,
      expiredGraceCount,
    };
  }
}
