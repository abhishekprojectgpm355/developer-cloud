import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { getUtcBillingPeriod } from '@cloud/provisioning';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseService } from '../database/database.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';
import type { PlatformAdminRoleType } from '../admin/platform-admin.guard';
import {
  resolvePaymentProviderAdapter,
} from './payment-provider.boundary';

export interface DowngradeBlocker {
  resourceType: string;
  currentValue: number;
  targetLimit: number;
  message: string;
}

function scopeBillingRequestKey(workspaceId: string, key: string | undefined): string | undefined {
  if (key === undefined || key === '') return undefined;
  if (typeof key !== 'string' || key.length > 256) {
    throw new BadRequestException('Idempotency key must be a string of at most 256 characters.');
  }
  return `billing:v1:${createHash('sha256').update(JSON.stringify([workspaceId, key])).digest('hex')}`;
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

@Injectable()
export class BillingCommercialService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly workspaceAuthz: WorkspaceAuthzService,
  ) {}

  async ensureCommercialCatalogBaseline() {
    const prisma = await this.databaseService.getVerifiedClient();
    const draftPlans = [
      {
        code: 'DEVELOPER',
        name: 'Developer',
        description: 'Draft paid tier for solo commercial workloads (not yet published for purchase).',
        monthlyBaseMinor: 29900, // INR 299.00
        maxTotalResources: 25,
        quotasJson: {
          STORAGE_BUCKET: { maxCount: 10, maxStorageMb: 10240 },
          POSTGRES_DATABASE: { maxCount: 5, maxStorageMb: 4096 },
          AUTH_INSTANCE: { maxCount: 5 },
          STATIC_SITE: { maxCount: 10, maxStorageMb: 2048 },
          CONTAINER_APP: { maxCount: 10, maxMemoryMb: 2048, maxCpuMillicores: 2000 },
        },
      },
      {
        code: 'PRO',
        name: 'Pro',
        description: 'Draft paid tier for production teams (not yet published for purchase).',
        monthlyBaseMinor: 79900, // INR 799.00
        maxTotalResources: 75,
        quotasJson: {
          STORAGE_BUCKET: { maxCount: 25, maxStorageMb: 51200 },
          POSTGRES_DATABASE: { maxCount: 15, maxStorageMb: 16384 },
          AUTH_INSTANCE: { maxCount: 15 },
          STATIC_SITE: { maxCount: 25, maxStorageMb: 10240 },
          CONTAINER_APP: { maxCount: 25, maxMemoryMb: 4096, maxCpuMillicores: 4000 },
        },
      },
    ];

    for (const def of draftPlans) {
      let plan = await prisma.platformPlan.findUnique({
        where: { code: def.code },
        include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } },
      });
      if (!plan) {
        plan = await prisma.platformPlan.create({
          data: {
            code: def.code,
            name: def.name,
            description: def.description,
            status: 'DRAFT',
            isActive: false,
            versions: {
              create: {
                versionNumber: 1,
                status: 'DRAFT',
                maxTotalResources: def.maxTotalResources,
                quotasJson: def.quotasJson as never,
                isDefault: false,
                isImmutable: false,
              },
            },
          },
          include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } },
        });
      }
      const ver = plan.versions[0];
      if (ver) {
        const pricingCode = `${def.code}_INR_V1`;
        const existingPricing = await prisma.pricingVersion.findUnique({ where: { code: pricingCode } });
        if (!existingPricing) {
          await prisma.pricingVersion.create({
            data: {
              code: pricingCode,
              planVersionId: ver.id,
              currency: 'INR',
              monthlyBaseMinor: def.monthlyBaseMinor,
              status: 'DRAFT',
              isSyntheticFixture: false,
            },
          });
        }
      }
    }
  }

  async listCatalogPlans(workspaceId: string, userId: string) {
    await this.workspaceAuthz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER', 'VIEWER']);
    await this.ensureCommercialCatalogBaseline();
    const prisma = await this.databaseService.getVerifiedClient();

    const plans = await prisma.platformPlan.findMany({
      where: { status: { in: ['ACTIVE', 'DRAFT'] } },
      orderBy: [{ createdAt: 'asc' }],
      include: {
        versions: {
          orderBy: { versionNumber: 'desc' },
          take: 1,
          include: {
            pricingVersions: {
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
          },
        },
      },
    });

    const assignment = await prisma.workspacePlanAssignment.findUnique({
      where: { workspaceId },
      include: { plan: true, planVersion: true },
    });

    return {
      workspaceId,
      currentPlanCode: assignment?.plan.code ?? 'FREE',
      currentSubscriptionStatus: assignment?.subscriptionStatus ?? 'FREE',
      plans: plans.map((p) => {
        const v = p.versions[0] ?? null;
        const pricing = v?.pricingVersions[0] ?? null;
        const isDraft = p.status !== 'ACTIVE' || !p.isActive;
        const monthlyBaseMinor = pricing?.monthlyBaseMinor ?? 0;
        const isPurchasable = !isDraft && (p.code === 'FREE' || process.env.PLATFORM_PAID_PLANS_APPROVED === 'true');
        return {
          id: p.id,
          code: p.code,
          name: p.name,
          description: p.description,
          status: p.status,
          isActive: p.isActive,
          isDraft,
          isPurchasable,
          availabilityNotice: isDraft
            ? 'Draft plan — unavailable for self-service purchase.'
            : isPurchasable
              ? 'Available'
              : 'Paid plan activation requires owner commercial approval.',
          latestVersionId: v?.id ?? null,
          versionNumber: v?.versionNumber ?? 1,
          maxTotalResources: v?.maxTotalResources ?? 10,
          quotasJson: v?.quotasJson ?? {},
          currency: pricing?.currency ?? 'INR',
          monthlyBaseMinor,
        };
      }),
    };
  }

  async getBillingProfile(workspaceId: string, userId: string) {
    await this.workspaceAuthz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const prisma = await this.databaseService.getVerifiedClient();
    const profile = await prisma.billingProfile.findUnique({ where: { workspaceId } });
    return {
      workspaceId,
      profile,
      dataMinimizationNotice: 'Only minimal billing contact and tax invoice display fields are stored; card/payment secrets are never stored.',
    };
  }

  async upsertBillingProfile(
    workspaceId: string,
    userId: string,
    input: {
      legalName: string;
      contactEmail: string;
      billingAddressLine1?: string;
      city?: string;
      state?: string;
      postalCode?: string;
      countryCode?: string;
      taxIdOptional?: string;
    },
  ) {
    await this.workspaceAuthz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const legalName = input.legalName?.trim();
    const contactEmail = input.contactEmail?.trim();
    if (!legalName || legalName.length < 2 || legalName.length > 120) {
      throw new BadRequestException('legalName must be between 2 and 120 characters.');
    }
    if (!contactEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
      throw new BadRequestException('A valid contactEmail is required.');
    }
    const countryCode = (input.countryCode?.trim() || 'IN').toUpperCase();
    if (!/^[A-Z]{2}$/.test(countryCode)) {
      throw new BadRequestException('countryCode must be a 2-letter ISO code.');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const saved = await prisma.billingProfile.upsert({
      where: { workspaceId },
      create: {
        workspaceId,
        legalName,
        contactEmail,
        billingAddressLine1: input.billingAddressLine1?.trim() || null,
        city: input.city?.trim() || null,
        state: input.state?.trim() || null,
        postalCode: input.postalCode?.trim() || null,
        countryCode,
        taxIdOptional: input.taxIdOptional?.trim() || null,
        updatedByUserId: userId,
      },
      update: {
        legalName,
        contactEmail,
        billingAddressLine1: input.billingAddressLine1?.trim() || null,
        city: input.city?.trim() || null,
        state: input.state?.trim() || null,
        postalCode: input.postalCode?.trim() || null,
        countryCode,
        taxIdOptional: input.taxIdOptional?.trim() || null,
        updatedByUserId: userId,
      },
    });
    return { workspaceId, profile: saved };
  }

  async checkDowngradeEligibility(
    workspaceId: string,
    targetPlanVersion: { id: string; maxTotalResources: number; quotasJson: unknown },
  ): Promise<{ eligible: boolean; blockers: DowngradeBlocker[] }> {
    const prisma = await this.databaseService.getVerifiedClient();
    const activeResources = await prisma.resource.findMany({
      where: { workspaceId, status: { not: 'DELETED' } },
      select: { id: true, type: true },
    });

    const blockers: DowngradeBlocker[] = [];
    if (activeResources.length > targetPlanVersion.maxTotalResources) {
      blockers.push({
        resourceType: 'TOTAL_RESOURCES',
        currentValue: activeResources.length,
        targetLimit: targetPlanVersion.maxTotalResources,
        message: `Workspace has ${activeResources.length} active resources, exceeding target plan limit of ${targetPlanVersion.maxTotalResources}.`,
      });
    }

    const quotas = (targetPlanVersion.quotasJson && typeof targetPlanVersion.quotasJson === 'object'
      ? targetPlanVersion.quotasJson
      : {}) as Record<string, { maxCount?: number }>;

    const countsByType = new Map<string, number>();
    for (const r of activeResources) {
      countsByType.set(r.type, (countsByType.get(r.type) ?? 0) + 1);
    }
    for (const [rtype, count] of countsByType.entries()) {
      const limit = quotas[rtype]?.maxCount;
      if (typeof limit === 'number' && count > limit) {
        blockers.push({
          resourceType: rtype,
          currentValue: count,
          targetLimit: limit,
          message: `Active ${rtype} count (${count}) exceeds target plan limit (${limit}).`,
        });
      }
    }

    return { eligible: blockers.length === 0, blockers };
  }

  async previewPlanChange(workspaceId: string, userId: string, targetPlanCode: string) {
    await this.workspaceAuthz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    await this.ensureCommercialCatalogBaseline();
    const prisma = await this.databaseService.getVerifiedClient();

    const targetPlan = await prisma.platformPlan.findUnique({
      where: { code: targetPlanCode.trim().toUpperCase() },
      include: {
        versions: {
          orderBy: { versionNumber: 'desc' },
          take: 1,
          include: { pricingVersions: { orderBy: { createdAt: 'desc' }, take: 1 } },
        },
      },
    });
    if (!targetPlan || !targetPlan.versions[0]) {
      throw new NotFoundException(`Target plan "${targetPlanCode}" not found.`);
    }

    const targetVersion = targetPlan.versions[0];
    const pricing = targetVersion.pricingVersions[0] ?? null;
    const eligibility = await this.checkDowngradeEligibility(workspaceId, targetVersion);
    const isDraft = targetPlan.status !== 'ACTIVE' || !targetPlan.isActive;

    return {
      workspaceId,
      targetPlan: {
        code: targetPlan.code,
        name: targetPlan.name,
        status: targetPlan.status,
        isDraft,
        versionId: targetVersion.id,
        versionNumber: targetVersion.versionNumber,
        currency: pricing?.currency ?? 'INR',
        monthlyBaseMinor: pricing?.monthlyBaseMinor ?? 0,
      },
      eligible: eligibility.eligible,
      purchasable: !isDraft && (targetPlan.code === 'FREE' || process.env.PLATFORM_PAID_PLANS_APPROVED === 'true'),
      blockers: eligibility.blockers,
    };
  }

  async requestPlanChange(
    workspaceId: string,
    userId: string,
    input: {
      targetPlanCode: string;
      idempotencyKey?: string;
      reason?: string;
      allowSandboxTestPlan?: boolean;
    },
  ) {
    await this.workspaceAuthz.requireMembership(userId, workspaceId, ['OWNER']);
    await this.ensureCommercialCatalogBaseline();
    const prisma = await this.databaseService.getVerifiedClient();

    const targetCode = input.targetPlanCode.trim().toUpperCase();
    const targetPlan = await prisma.platformPlan.findUnique({
      where: { code: targetCode },
      include: {
        versions: {
          orderBy: { versionNumber: 'desc' },
          take: 1,
          include: { pricingVersions: { orderBy: { createdAt: 'desc' }, take: 1 } },
        },
      },
    });
    if (!targetPlan || !targetPlan.versions[0]) {
      throw new NotFoundException(`Plan "${targetCode}" not found.`);
    }
    const targetVersion = targetPlan.versions[0];
    const pricing = targetVersion.pricingVersions[0] ?? null;

    // Never allow self-service purchase of DRAFT / unpublished plans in customer flows
    if (targetPlan.status !== 'ACTIVE' || !targetPlan.isActive) {
      throw new BadRequestException(
        `Plan "${targetPlan.code}" is in ${targetPlan.status} status and is not available for purchase.`,
      );
    }
    if ((pricing?.monthlyBaseMinor ?? 0) > 0 && process.env.PLATFORM_RELEASE_MODE === 'production' && process.env.PLATFORM_PAID_PLANS_APPROVED !== 'true') {
      throw new ForbiddenException('Paid plans require explicit owner commercial release approval in production.');
    }

    const requestKey = scopeBillingRequestKey(workspaceId, input.idempotencyKey);
    if (requestKey) {
      const existingByKey = await prisma.workspacePlanAssignment.findFirst({
        where: { workspaceId, OR: [{ idempotencyKey: requestKey }, { idempotencyKey: input.idempotencyKey }] },
      });
      if (existingByKey && existingByKey.workspaceId === workspaceId) {
        return { idempotentReplay: true, assignment: existingByKey };
      }
    }

    const eligibility = await this.checkDowngradeEligibility(workspaceId, targetVersion);
    if (!eligibility.eligible) {
      throw new ConflictException({
        message: 'Workspace usage exceeds target plan limits. Non-destructive downgrade blocked.',
        blockers: eligibility.blockers,
      });
    }

    const current = await prisma.workspacePlanAssignment.findUnique({ where: { workspaceId } });
    if (!current) {
      throw new NotFoundException('Workspace plan assignment not found.');
    }

    const now = new Date();
    const { periodStart, periodEnd } = getUtcBillingPeriod(now);
    const isPaidTarget = (pricing?.monthlyBaseMinor ?? 0) > 0;

    const updated = await prisma.$transaction(async (tx) => {
      if (isPaidTarget) {
        const res = await tx.workspacePlanAssignment.update({
          where: { workspaceId },
          data: {
            pendingPlanVersionId: targetVersion.id,
            subscriptionStatus: current.subscriptionStatus === 'FREE' ? 'PENDING_ACTIVATION' : 'PENDING_CHANGE',
            idempotencyKey: requestKey ?? null,
            reason: input.reason?.trim() || `Requested transition to ${targetPlan.code}`,
          },
        });
        await tx.auditEvent.create({
          data: {
            workspaceId,
            actorUserId: userId,
            action: 'subscription.change_requested',
            targetType: 'workspace_plan_assignment',
            targetId: res.id,
            metadata: { targetPlanCode: targetPlan.code, targetVersionId: targetVersion.id, status: res.subscriptionStatus },
          },
        });
        return res;
      }

      const res = await tx.workspacePlanAssignment.update({
        where: { workspaceId },
        data: {
          planId: targetPlan.id,
          planVersionId: targetVersion.id,
          pendingPlanVersionId: null,
          subscriptionStatus: 'FREE',
          cancelAtPeriodEnd: false,
          canceledAt: null,
          gracePeriodEndsAt: null,
          billingCycleStart: periodStart,
          billingCycleEnd: periodEnd,
          idempotencyKey: requestKey ?? null,
          reason: input.reason?.trim() || `Switched to ${targetPlan.code}`,
        },
      });
      await tx.workspacePlanHistory.create({
        data: {
          workspaceId,
          planId: targetPlan.id,
          planVersionId: targetVersion.id,
          subscriptionStatus: 'FREE',
          reason: res.reason ?? 'Plan switch',
          actorUserId: userId,
        },
      });
      return res;
    });

    return { idempotentReplay: false, assignment: updated };
  }

  async listInvoices(workspaceId: string, userId: string) {
    await this.workspaceAuthz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const prisma = await this.databaseService.getVerifiedClient();
    const invoices = await prisma.invoice.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return { workspaceId, invoices };
  }

  async getInvoice(workspaceId: string, userId: string, invoiceId: string) {
    await this.workspaceAuthz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const prisma = await this.databaseService.getVerifiedClient();
    const invoice = await prisma.invoice.findFirst({
      where: { id: invoiceId, workspaceId },
      include: { ledgerEntries: { orderBy: { createdAt: 'asc' } } },
    });
    if (!invoice) throw new NotFoundException('Invoice not found.');
    return invoice;
  }

  async issueInvoiceForPeriod(
    workspaceId: string,
    userId: string,
    input: { periodStart?: Date; periodEnd?: Date; idempotencyKey?: string; now?: Date },
  ) {
    await this.workspaceAuthz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    return this.issueInvoiceInternal(workspaceId, { ...input, includePendingPlan: true });
  }

  async issueInvoiceInternal(
    workspaceId: string,
    input: { periodStart?: Date; periodEnd?: Date; idempotencyKey?: string; now?: Date; includePendingPlan?: boolean },
  ) {
    const prisma = await this.databaseService.getVerifiedClient();
    const now = input.now ?? new Date();
    const period = input.periodStart && input.periodEnd
      ? { periodStart: input.periodStart, periodEnd: input.periodEnd }
      : getUtcBillingPeriod(now);

    const assignment = await prisma.workspacePlanAssignment.findUnique({
      where: { workspaceId },
      include: {
        plan: true,
        planVersion: { include: { pricingVersions: { orderBy: { createdAt: 'desc' }, take: 1 } } },
      },
    });
    if (!assignment) {
      throw new NotFoundException('Workspace plan assignment not found.');
    }

    const pendingVersionId = input.includePendingPlan ? assignment.pendingPlanVersionId : null;
    const billableVersion = pendingVersionId
      ? await prisma.platformPlanVersion.findUnique({
        where: { id: pendingVersionId, status: 'ACTIVE' },
        include: { plan: true, pricingVersions: { orderBy: { createdAt: 'desc' }, take: 1 } },
      }) : { ...assignment.planVersion, plan: assignment.plan };
    if (!billableVersion) throw new ConflictException('Pending plan version is unavailable.');

    const requestKey = scopeBillingRequestKey(workspaceId, input.idempotencyKey);
    const idemKey = `inv:${workspaceId}:${period.periodStart.toISOString()}:${period.periodEnd.toISOString()}${pendingVersionId ? `:${pendingVersionId}` : ''}`;
    const existing = await prisma.invoice.findFirst({
      where: {
        workspaceId,
        OR: [
          { idempotencyKey: idemKey },
          { planVersionId: billableVersion.id, periodStart: period.periodStart, periodEnd: period.periodEnd },
          ...(requestKey ? [{ idempotencyKey: { in: [requestKey, input.idempotencyKey!] } }] : []),
        ],
      },
      orderBy: { createdAt: 'asc' },
    });
    if (existing) {
      if (existing.planVersionId !== billableVersion.id ||
          existing.periodStart.getTime() !== period.periodStart.getTime() ||
          existing.periodEnd.getTime() !== period.periodEnd.getTime()) {
        throw new ConflictException('Invoice request conflicts with an existing billing record.');
      }
      return { idempotentReplay: true, invoice: existing };
    }

    const activePricing = billableVersion.pricingVersions[0] ?? null;
    const baseAmountMinor = Math.trunc(activePricing?.monthlyBaseMinor ?? 0);
    if (pendingVersionId && baseAmountMinor <= 0) throw new ConflictException('Pending plan pricing is unavailable.');

    const adjustments = pendingVersionId ? [] : await prisma.billingAdjustment.findMany({
      where: {
        workspaceId,
        periodStart: period.periodStart,
        periodEnd: period.periodEnd,
      },
    });
    const adjustmentMinor = adjustments.reduce((acc, a) => acc + Math.trunc(a.amountMinor), 0);
    const totalAmountMinor = Math.max(0, baseAmountMinor + adjustmentMinor);
    const isSandbox = process.env.PLATFORM_RELEASE_MODE !== 'production';
    const profile = await prisma.billingProfile.findUnique({ where: { workspaceId } });

    const lineItemsSnapshot = [
      {
        description: `${billableVersion.plan.name} plan (${billableVersion.plan.code} v${billableVersion.versionNumber})`,
        quantity: 1,
        unit: 'month',
        unitAmountMinor: baseAmountMinor,
        amountMinor: baseAmountMinor,
      },
      ...adjustments.map((a) => ({
        description: `Adjustment: ${a.reason}`,
        quantity: 1,
        unit: 'adjustment',
        unitAmountMinor: a.amountMinor,
        amountMinor: a.amountMinor,
      })),
    ];

    const yyyymm = `${period.periodStart.getUTCFullYear()}${String(period.periodStart.getUTCMonth() + 1).padStart(2, '0')}`;
    const invoiceNumber = `INV-${yyyymm}-${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;

    const created = await prisma.$transaction(async (tx) => {
      const inv = await tx.invoice.create({
        data: {
          invoiceNumber,
          workspaceId,
          planVersionId: billableVersion.id,
          pricingVersionId: activePricing?.id ?? null,
          periodStart: period.periodStart,
          periodEnd: period.periodEnd,
          currency: activePricing?.currency ?? 'INR',
          subtotalMinor: baseAmountMinor,
          adjustmentMinor,
          totalAmountMinor,
          status: totalAmountMinor === 0 ? 'PAID' : 'OPEN',
          isSandbox,
          taxDisclaimer: isSandbox ? 'TEST — NOT A TAX INVOICE' : 'TAX INVOICE',
          lineItemsSnapshot: lineItemsSnapshot as never,
          billingProfileSnapshot: (profile
            ? {
                legalName: profile.legalName,
                contactEmail: profile.contactEmail,
                countryCode: profile.countryCode,
                taxIdOptional: profile.taxIdOptional,
              }
            : {}) as never,
          issuedAt: now,
          dueAt: new Date(now.getTime() + 7 * 86_400_000),
          paidAt: totalAmountMinor === 0 ? now : null,
          idempotencyKey: idemKey,
        },
      });

      await tx.billingLedgerEntry.create({
        data: {
          workspaceId,
          invoiceId: inv.id,
          entryType: 'CHARGE',
          amountMinor: totalAmountMinor,
          currency: inv.currency,
          description: `Invoice ${inv.invoiceNumber} issued`,
          idempotencyKey: `ledger:charge:${inv.id}`,
          metadata: { planCode: billableVersion.plan.code, isSandbox },
        },
      });

      if (!pendingVersionId) await tx.workspacePlanAssignment.update({
        where: { workspaceId },
        data: { lastBilledPeriodStart: period.periodStart },
      });

      return inv;
    }).catch(async (err: unknown) => {
      if ((err as { code?: string })?.code !== 'P2002') throw err;
      const invoice = await prisma.invoice.findUnique({ where: { idempotencyKey: idemKey } });
      if (!invoice || invoice.workspaceId !== workspaceId || invoice.planVersionId !== billableVersion.id) throw err;
      return { concurrentInvoice: invoice };
    });

    if ('concurrentInvoice' in created) return { idempotentReplay: true, invoice: created.concurrentInvoice };
    return { idempotentReplay: false, invoice: created };
  }

  async listLedgerEntries(workspaceId: string, userId: string) {
    await this.workspaceAuthz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const prisma = await this.databaseService.getVerifiedClient();
    const entries = await prisma.billingLedgerEntry.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const balanceMinor = entries.reduce((sum, e) => {
      if (e.entryType === 'PAYMENT' || e.entryType === 'CREDIT_ADJUSTMENT' || e.entryType === 'VOID_REVERSAL') {
        return sum - e.amountMinor;
      }
      return sum + e.amountMinor;
    }, 0);
    return { workspaceId, balanceMinor, entries };
  }

  async createSandboxCheckoutSession(
    workspaceId: string,
    userId: string,
    input: { invoiceId?: string; idempotencyKey?: string },
  ) {
    await this.workspaceAuthz.requireMembership(userId, workspaceId, ['OWNER']);
    const adapter = resolvePaymentProviderAdapter();
    if (adapter.providerName === 'NONE') throw new ServiceUnavailableException('Sandbox payments are disabled.');

    const prisma = await this.databaseService.getVerifiedClient();
    const requestKey = scopeBillingRequestKey(workspaceId, input.idempotencyKey);
    if (requestKey) {
      const existing = await prisma.paymentSession.findFirst({
        where: { workspaceId, OR: [{ idempotencyKey: requestKey }, { idempotencyKey: input.idempotencyKey }] },
      });
      if (existing && existing.workspaceId === workspaceId) {
        if (existing.invoiceId !== input.invoiceId) {
          throw new ConflictException('This checkout request key is already in use for another invoice.');
        }
        return { idempotentReplay: true, session: existing };
      }
    }

    const invoiceId = input.invoiceId;
    if (!invoiceId) {
      throw new BadRequestException('invoiceId is required to initiate sandbox payment checkout.');
    }

    return prisma.$transaction(async (tx) => {
      // Serialize checkout creation per invoice, including requests without a client key.
      await tx.$queryRaw`SELECT id FROM billing_invoice WHERE id = ${invoiceId} AND "workspaceId" = ${workspaceId} FOR UPDATE`;
      const inv = await tx.invoice.findFirst({ where: { id: invoiceId, workspaceId } });
      if (!inv) throw new NotFoundException('Invoice not found.');
      const replay = requestKey ? await tx.paymentSession.findUnique({ where: { idempotencyKey: requestKey } }) : null;
      if (replay) {
        if (replay.workspaceId !== workspaceId || replay.invoiceId !== invoiceId) {
          throw new ConflictException('This checkout request key is already in use for another invoice.');
        }
        return { idempotentReplay: true, session: replay };
      }
      if (inv.status !== 'OPEN') {
        throw new ConflictException(`Invoice is in ${inv.status} status and cannot be paid.`);
      }
      const now = new Date();
      const activeCheckout = await tx.paymentSession.findFirst({
        where: {
          workspaceId,
          invoiceId,
          provider: adapter.providerName,
          status: { in: ['PENDING', 'SIMULATED'] },
          amountMinor: inv.totalAmountMinor,
          currency: inv.currency,
          expiresAt: { gt: now },
        },
        orderBy: { createdAt: 'desc' },
      });
      if (activeCheckout) return { idempotentReplay: true, session: activeCheckout };

      const checkout = await adapter.createCheckoutSession({
        workspaceId,
        invoiceId,
        currency: inv.currency,
        amountMinor: inv.totalAmountMinor,
        idempotencyKey: requestKey,
      });
      if (checkout.status === 'UNAVAILABLE') throw new ServiceUnavailableException(checkout.message);

      const session = await tx.paymentSession.create({
        data: {
          workspaceId,
          invoiceId,
          provider: checkout.provider,
          providerSessionId: checkout.providerSessionId,
          status: checkout.status,
          amountMinor: inv.totalAmountMinor,
          currency: inv.currency,
          checkoutUrl: checkout.checkoutUrl ?? null,
          idempotencyKey: requestKey ?? null,
          expiresAt: new Date(now.getTime() + 30 * 60_000),
        },
      });
      return { idempotentReplay: false, session, message: checkout.message };
    }, { isolationLevel: 'ReadCommitted' }).catch(async (err: unknown) => {
      if (!requestKey || (err as { code?: string })?.code !== 'P2002') throw err;
      const session = await prisma.paymentSession.findUnique({ where: { idempotencyKey: requestKey } });
      if (!session) throw err;
      if (session.workspaceId !== workspaceId || session.invoiceId !== invoiceId) {
        throw new ConflictException('This checkout request key is already in use for another invoice.');
      }
      return { idempotentReplay: true, session };
    });
  }

  async handlePaymentWebhook(
    provider: string,
    rawBody: string,
    headers: Record<string, string | string[] | undefined>,
    now: Date = new Date(),
  ) {
    const adapter = resolvePaymentProviderAdapter();
    if (provider.toUpperCase() !== adapter.providerName || adapter.providerName === 'NONE') {
      throw new NotFoundException('Payment webhook provider is not enabled.');
    }

    const verified = adapter.verifyAndParseWebhook(rawBody, headers, now);
    const payloadHash = createHash('sha256').update(rawBody).digest('hex');
    const prisma = await this.databaseService.getVerifiedClient();
    const eventKey = { provider: verified.provider, eventId: verified.eventId };
    const duplicateResult = { duplicate: true, status: 'IGNORED_DUPLICATE', eventId: verified.eventId };

    try {
      await prisma.paymentWebhookEvent.create({
        data: {
          provider: verified.provider,
          eventId: verified.eventId,
          eventType: verified.eventType,
          signatureValid: true,
          payloadHash,
          status: 'RECEIVED',
        },
      });
    } catch (err) {
      if ((err as { code?: string })?.code !== 'P2002') throw err;
      const existing = await prisma.paymentWebhookEvent.findUnique({
        where: { provider_eventId: eventKey },
        select: { payloadHash: true, status: true },
      });
      if (!existing) throw err;
      if (existing.payloadHash !== payloadHash) {
        throw new ConflictException('Payment event ID was previously used for another payload.');
      }
      if (existing.status !== 'RECEIVED') return duplicateResult;
    }

    const session = await prisma.paymentSession.findUnique({
      where: { providerSessionId: verified.providerSessionId },
    });
    if (!session) {
      throw new NotFoundException('Payment session not found.');
    }
    if (session.provider !== verified.provider ||
        (verified.workspaceId !== undefined && session.workspaceId !== verified.workspaceId) ||
        (verified.invoiceId !== undefined && session.invoiceId !== verified.invoiceId) ||
        (verified.eventType === 'payment.succeeded' &&
         (session.amountMinor !== verified.amountMinor || session.currency !== verified.currency))) {
      await prisma.paymentWebhookEvent.updateMany({
        where: { ...eventKey, status: 'RECEIVED' },
        data: { status: 'FAILED', errorSummary: 'Payment details do not match session', processedAt: now },
      });
      throw new BadRequestException('Payment details do not match the checkout session.');
    }

    const earliestEventTime = Math.floor(session.createdAt.getTime() / 1_000) * 1_000;
    if (!session.expiresAt || verified.occurredAt.getTime() < earliestEventTime || verified.occurredAt >= session.expiresAt) {
      await prisma.paymentWebhookEvent.updateMany({
        where: { ...eventKey, status: 'RECEIVED' },
        data: { status: 'FAILED', errorSummary: 'Payment event timestamp outside checkout lifetime', processedAt: now },
      });
      throw new ConflictException('Payment event falls outside the checkout lifetime.');
    }

    const processed = await prisma.$transaction(async (tx) => {
      // This claim and settlement commit together. A rollback restores RECEIVED.
      const claim = await tx.paymentWebhookEvent.updateMany({
        where: { ...eventKey, payloadHash, status: 'RECEIVED' },
        data: { status: 'PROCESSING' },
      });
      if (claim.count !== 1) return false;

      if (verified.eventType === 'payment.succeeded') {
        const settled = await tx.paymentSession.updateMany({
          where: { id: session.id, status: { in: ['PENDING', 'SIMULATED', 'FAILED'] } },
          data: { status: 'SUCCEEDED', completedAt: now },
        });
        if (settled.count !== 1) {
          await tx.paymentWebhookEvent.update({
            where: { provider_eventId: { provider: verified.provider, eventId: verified.eventId } },
            data: { status: 'IGNORED_DUPLICATE', processedAt: now },
          });
          return false;
        }
        let paidPlanVersionId: string | undefined;
        if (session.invoiceId) {
          const [paidInvoice] = await tx.invoice.updateManyAndReturn({
            where: {
              id: session.invoiceId,
              workspaceId: session.workspaceId,
              status: 'OPEN',
              totalAmountMinor: session.amountMinor,
              currency: session.currency,
            },
            data: { status: 'PAID', paidAt: now },
            select: { planVersionId: true },
          });
          if (!paidInvoice) {
            throw new ConflictException('Payment requires reconciliation because its invoice could not be settled.');
          }
          paidPlanVersionId = paidInvoice.planVersionId;
          await tx.billingLedgerEntry.create({
            data: {
              workspaceId: session.workspaceId,
              invoiceId: session.invoiceId,
              paymentSessionId: session.id,
              entryType: 'PAYMENT',
              amountMinor: session.amountMinor,
              currency: session.currency,
              description: `Verified ${verified.provider} invoice payment`,
              idempotencyKey: `ledger:pay:${verified.provider}:${verified.eventId}`,
            },
          });
        }

        const assignment = await tx.workspacePlanAssignment.findUnique({
          where: { workspaceId: session.workspaceId },
        });
        if (
          assignment &&
          (assignment.subscriptionStatus === 'PENDING_ACTIVATION' ||
            assignment.subscriptionStatus === 'PAST_DUE' ||
            assignment.subscriptionStatus === 'PENDING_CHANGE')
        ) {
          const targetVerId = assignment.pendingPlanVersionId ?? assignment.planVersionId;
          if (paidPlanVersionId === targetVerId) {
            const targetVer = await tx.platformPlanVersion.findUnique({ where: { id: targetVerId, status: 'ACTIVE' } });
            if (targetVer) await tx.workspacePlanAssignment.updateMany({
              where: {
                workspaceId: session.workspaceId,
                planVersionId: assignment.planVersionId,
                pendingPlanVersionId: assignment.pendingPlanVersionId,
                subscriptionStatus: assignment.subscriptionStatus,
              },
              data: {
                planId: targetVer.planId,
                planVersionId: targetVerId,
                pendingPlanVersionId: null,
                subscriptionStatus: 'ACTIVE',
                gracePeriodEndsAt: null,
              },
            });
          }
        }
      } else if (verified.eventType === 'payment.failed') {
        const failed = await tx.paymentSession.updateMany({
          where: { id: session.id, status: { in: ['PENDING', 'SIMULATED'] } },
          data: { status: 'FAILED' },
        });
        if (failed.count === 1 && session.invoiceId) {
          const invoice = await tx.invoice.findFirst({
            where: { id: session.invoiceId, workspaceId: session.workspaceId, status: 'OPEN' },
            select: { planVersionId: true, periodStart: true, periodEnd: true },
          });
          if (invoice) await tx.workspacePlanAssignment.updateMany({
            where: {
              workspaceId: session.workspaceId,
              subscriptionStatus: 'ACTIVE',
              pendingPlanVersionId: null,
              planVersionId: invoice.planVersionId,
              billingCycleStart: invoice.periodStart,
              billingCycleEnd: invoice.periodEnd,
            },
            data: {
              subscriptionStatus: 'PAST_DUE',
              gracePeriodEndsAt: new Date(now.getTime() + 7 * 86_400_000),
            },
          });
        }
      }

      await tx.paymentWebhookEvent.update({
        where: { provider_eventId: { provider: verified.provider, eventId: verified.eventId } },
        data: { status: 'PROCESSED', processedAt: now },
      });
      return true;
    }, { isolationLevel: 'Serializable' });

    return processed ? { duplicate: false, status: 'PROCESSED', eventId: verified.eventId } : duplicateResult;
  }

  async processRenewalForWorkspace(workspaceId: string, now: Date = new Date()) {
    const prisma = await this.databaseService.getVerifiedClient();
    const assignment = await prisma.workspacePlanAssignment.findUnique({
      where: { workspaceId },
      include: { plan: true },
    });
    if (!assignment) return { action: 'NO_ASSIGNMENT' };

    if (
      assignment.subscriptionStatus === 'CANCEL_AT_PERIOD_END' &&
      assignment.billingCycleEnd &&
      now >= assignment.billingCycleEnd
    ) {
      const freePlan = await prisma.platformPlan.findUnique({
        where: { code: 'FREE' },
        include: { versions: { orderBy: { versionNumber: 'asc' }, take: 1 } },
      });
      if (freePlan?.versions[0]) {
        const nextPeriod = getUtcBillingPeriod(now);
        const reverted = await prisma.$transaction(async (tx) => {
          const update = await tx.workspacePlanAssignment.updateMany({
            where: { workspaceId, subscriptionStatus: 'CANCEL_AT_PERIOD_END', updatedAt: assignment.updatedAt },
            data: {
              planId: freePlan.id,
              planVersionId: freePlan.versions[0]!.id,
              pendingPlanVersionId: null,
              subscriptionStatus: 'FREE',
              cancelAtPeriodEnd: false,
              billingCycleStart: nextPeriod.periodStart,
              billingCycleEnd: nextPeriod.periodEnd,
              lastRenewalAttemptAt: now,
              reason: 'Subscription reverted to FREE at period boundary after scheduled cancellation.',
            },
          });
          if (update.count !== 1) return false;
          await tx.workspacePlanHistory.create({
            data: {
              workspaceId,
              planId: freePlan.id,
              planVersionId: freePlan.versions[0]!.id,
              subscriptionStatus: 'FREE',
              reason: 'Period-end cancellation completed',
            },
          });
          return true;
        });
        return { action: reverted ? 'REVERTED_TO_FREE_AT_PERIOD_END' : 'SUBSCRIPTION_CHANGED' };
      }
    }

    if (
      assignment.subscriptionStatus === 'ACTIVE' &&
      assignment.billingCycleEnd &&
      now >= assignment.billingCycleEnd
    ) {
      const nextPeriod = getNextUtcPeriod(assignment.billingCycleStart);
      const result = await this.issueInvoiceInternal(workspaceId, {
        periodStart: nextPeriod.periodStart,
        periodEnd: nextPeriod.periodEnd,
        now,
      });
      await prisma.workspacePlanAssignment.update({
        where: { workspaceId },
        data: {
          billingCycleStart: nextPeriod.periodStart,
          billingCycleEnd: nextPeriod.periodEnd,
          lastRenewalAttemptAt: now,
        },
      });
      return { action: 'RENEWED', invoiceId: result.invoice.id, idempotentReplay: result.idempotentReplay };
    }

    return { action: 'NO_DUE_RENEWAL', status: assignment.subscriptionStatus };
  }

  // ==================== ADMIN COMMERCIAL OPERATIONS ====================

  async createPlanVersion(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    input: {
      planCode: string;
      maxTotalResources: number;
      quotasJson: Record<string, unknown>;
      monthlyBaseMinor: number;
      currency?: string;
      reason: string;
    },
  ) {
    if (!input.reason || input.reason.trim().length < 5) {
      throw new BadRequestException('Reason is required to create a plan version.');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const plan = await prisma.platformPlan.findUnique({
      where: { code: input.planCode.trim().toUpperCase() },
      include: { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } },
    });
    if (!plan) throw new NotFoundException(`Plan "${input.planCode}" not found.`);

    const nextVerNum = (plan.versions[0]?.versionNumber ?? 0) + 1;
    const currency = (input.currency?.trim() || 'INR').toUpperCase();
    const baseMinor = Math.max(0, Math.trunc(input.monthlyBaseMinor));

    const created = await prisma.$transaction(async (tx) => {
      const ver = await tx.platformPlanVersion.create({
        data: {
          planId: plan.id,
          versionNumber: nextVerNum,
          status: plan.status,
          maxTotalResources: Math.max(1, Math.trunc(input.maxTotalResources)),
          quotasJson: input.quotasJson as never,
          isDefault: false,
          isImmutable: true,
        },
      });
      const pricing = await tx.pricingVersion.create({
        data: {
          code: `${plan.code}_${currency}_V${nextVerNum}_${Date.now()}`,
          planVersionId: ver.id,
          currency,
          monthlyBaseMinor: baseMinor,
          status: plan.status,
          createdByUserId: actorUserId,
        },
      });
      await tx.platformAdminAuditEvent.create({
        data: {
          actorUserId,
          actorRole,
          action: 'admin.billing.create_plan_version',
          targetType: 'platform_plan_version',
          targetId: ver.id,
          reason: input.reason.trim(),
          correlationId: randomUUID(),
          outcome: 'SUCCEEDED',
          metadata: { planCode: plan.code, versionNumber: nextVerNum, monthlyBaseMinor: baseMinor },
        },
      });
      return { version: ver, pricing };
    });

    return created;
  }

  async updatePlanStatus(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    planId: string,
    status: 'DRAFT' | 'ACTIVE' | 'RETIRED',
    reason: string,
  ) {
    if (!reason || reason.trim().length < 5) {
      throw new BadRequestException('Reason is required.');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const plan = await prisma.platformPlan.findUnique({ where: { id: planId } });
    if (!plan) throw new NotFoundException('Plan not found.');
    if (plan.code === 'FREE' && status !== 'ACTIVE') {
      throw new BadRequestException('FREE plan must remain ACTIVE.');
    }
    if (
      status === 'ACTIVE' &&
      plan.code !== 'FREE' &&
      process.env.PLATFORM_PAID_PLANS_APPROVED !== 'true'
    ) {
      throw new ForbiddenException(
        'Publishing paid plans (DEVELOPER / PRO) requires explicit owner release approval (PLATFORM_PAID_PLANS_APPROVED=true).',
      );
    }

    const updated = await prisma.platformPlan.update({
      where: { id: planId },
      data: { status, isActive: status === 'ACTIVE' },
    });
    await prisma.platformAdminAuditEvent.create({
      data: {
        actorUserId,
        actorRole,
        action: 'admin.billing.update_plan_status',
        targetType: 'platform_plan',
        targetId: planId,
        reason: reason.trim(),
        correlationId: randomUUID(),
        outcome: 'SUCCEEDED',
        metadata: { code: plan.code, status },
      },
    });
    return updated;
  }

  async voidInvoice(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    invoiceId: string,
    reason: string,
  ) {
    if (typeof reason !== 'string' || reason.trim().length < 5) {
      throw new BadRequestException('Reason is required to void an invoice.');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    return prisma.$transaction(async (tx) => {
      const [inv] = await tx.invoice.updateManyAndReturn({
        where: { id: invoiceId, status: { notIn: ['PAID', 'VOID'] } },
        data: { status: 'VOID', voidedAt: new Date() },
      });
      if (!inv) {
        const existing = await tx.invoice.findUnique({ where: { id: invoiceId } });
        if (!existing) throw new NotFoundException('Invoice not found.');
        if (existing.status === 'VOID') return existing;
        throw new ConflictException('Paid invoices cannot be voided directly; issue a credit adjustment instead.');
      }
      await tx.billingLedgerEntry.create({
        data: {
          workspaceId: inv.workspaceId,
          invoiceId: inv.id,
          entryType: 'VOID_REVERSAL',
          amountMinor: inv.totalAmountMinor,
          currency: inv.currency,
          description: `Invoice ${inv.invoiceNumber} voided: ${reason.trim()}`,
          idempotencyKey: `ledger:void:${inv.id}`,
          createdByUserId: actorUserId,
        },
      });
      await tx.platformAdminAuditEvent.create({
        data: {
          actorUserId,
          actorRole,
          action: 'admin.billing.void_invoice',
          targetType: 'billing_invoice',
          targetId: invoiceId,
          reason: reason.trim(),
          correlationId: randomUUID(),
          outcome: 'SUCCEEDED',
          metadata: { invoiceNumber: inv.invoiceNumber },
        },
      });
      return inv;
    });
  }

  async createLedgerAdjustment(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    input: {
      workspaceId: string;
      invoiceId?: string;
      entryType: 'CREDIT_ADJUSTMENT' | 'DEBIT_ADJUSTMENT';
      amountMinor: number;
      reason: string;
    },
  ) {
    if (typeof input.reason !== 'string' || input.reason.trim().length < 5) {
      throw new BadRequestException('Reason is required for ledger adjustment.');
    }
    if (input.entryType !== 'CREDIT_ADJUSTMENT' && input.entryType !== 'DEBIT_ADJUSTMENT') {
      throw new BadRequestException('Invalid ledger adjustment type.');
    }
    const amount = input.amountMinor;
    if (!Number.isInteger(amount) || amount <= 0 || amount > 2_147_483_647) {
      throw new BadRequestException('amountMinor must be a positive integer in minor units.');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    return prisma.$transaction(async (tx) => {
      if (input.invoiceId) {
        const invoice = await tx.invoice.findFirst({
          where: { id: input.invoiceId, workspaceId: input.workspaceId },
          select: { id: true },
        });
        if (!invoice) throw new NotFoundException('Invoice not found in the selected workspace.');
      }
      const entry = await tx.billingLedgerEntry.create({
        data: {
          workspaceId: input.workspaceId,
          invoiceId: input.invoiceId ?? null,
          entryType: input.entryType,
          amountMinor: amount,
          currency: 'INR',
          description: input.reason.trim(),
          createdByUserId: actorUserId,
        },
      });
      await tx.platformAdminAuditEvent.create({
        data: {
          actorUserId,
          actorRole,
          action: 'admin.billing.ledger_adjustment',
          targetType: 'billing_ledger_entry',
          targetId: entry.id,
          reason: input.reason.trim(),
          correlationId: randomUUID(),
          outcome: 'SUCCEEDED',
          metadata: { workspaceId: input.workspaceId, entryType: input.entryType, amountMinor: amount },
        },
      });
      return entry;
    });
  }

  async getCommercialAdminOverview() {
    await this.ensureCommercialCatalogBaseline();
    const prisma = await this.databaseService.getVerifiedClient();
    const [invoices, ledgerEntries, paymentSessions, webhookEvents] = await Promise.all([
      prisma.invoice.findMany({
        orderBy: { createdAt: 'desc' },
        take: 40,
        select: {
          id: true, invoiceNumber: true, currency: true, subtotalMinor: true, adjustmentMinor: true,
          totalAmountMinor: true, status: true, isSandbox: true, taxDisclaimer: true, issuedAt: true,
          periodStart: true, periodEnd: true,
          workspace: { select: { id: true, name: true, slug: true } },
        },
      }),
      prisma.billingLedgerEntry.findMany({
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: { id: true, workspaceId: true, entryType: true, amountMinor: true, currency: true, description: true, createdAt: true },
      }),
      prisma.paymentSession.findMany({
        orderBy: { createdAt: 'desc' },
        take: 30,
        select: { id: true, workspaceId: true, provider: true, providerSessionId: true, status: true, amountMinor: true, currency: true },
      }),
      prisma.paymentWebhookEvent.findMany({
        orderBy: { createdAt: 'desc' },
        take: 30,
        select: { id: true, provider: true, eventId: true, eventType: true, status: true, signatureValid: true, createdAt: true },
      }),
    ]);

    return {
      releaseMode: process.env.PLATFORM_RELEASE_MODE ?? 'local',
      paidPlansApproved: process.env.PLATFORM_PAID_PLANS_APPROVED === 'true',
      invoices,
      ledgerEntries,
      paymentSessions,
      webhookEvents,
    };
  }
}
