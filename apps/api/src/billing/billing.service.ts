import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  computeLineAmountMinor,
  formatMinorCurrency,
  getUtcBillingPeriod,
  METRIC_REGISTRY,
} from '@cloud/provisioning';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../database/database.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';
import type { PlatformAdminRoleType } from '../admin/platform-admin.guard';

function parsePeriodParam(period?: string): { periodStart: Date; periodEnd: Date; periodKey: string } {
  if (period && /^\d{4}-\d{2}$/.test(period)) {
    const [y, m] = period.split('-').map(Number);
    if (y && m && m >= 1 && m <= 12) {
      const periodStart = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0, 0));
      const periodEnd = new Date(Date.UTC(y, m, 1, 0, 0, 0, 0));
      return { periodStart, periodEnd, periodKey: period };
    }
  }
  const { periodStart, periodEnd } = getUtcBillingPeriod(new Date());
  const periodKey = `${periodStart.getUTCFullYear()}-${String(periodStart.getUTCMonth() + 1).padStart(2, '0')}`;
  return { periodStart, periodEnd, periodKey };
}

function serializeBigIntFields<T>(obj: T): T {
  return JSON.parse(
    JSON.stringify(obj, (_key, val) => (typeof val === 'bigint' ? val.toString() : val)),
  ) as T;
}

@Injectable()
export class BillingService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly workspaceAuthz: WorkspaceAuthzService,
  ) {}

  private async ensureCatalogBaseline() {
    const prisma = await this.databaseService.getVerifiedClient();
    await prisma.platformPlan.updateMany({
      where: { code: 'FREE' },
      data: { status: 'ACTIVE' },
    });
    await prisma.platformPlan.updateMany({
      where: { code: 'DEVELOPER_PLUS' },
      data: { status: 'DRAFT' },
    });

    const defaultInfraCategories = [
      { category: 'SERVER', label: 'Compute & Control-Plane Nodes', allocationDimension: 'SHARED_CLUSTER' },
      { category: 'STORAGE', label: 'Object & Block Storage Volumes', allocationDimension: 'STORAGE_BYTES' },
      { category: 'BACKUP', label: 'Database & Snapshot Backups', allocationDimension: 'BACKUP_BYTES' },
      { category: 'NETWORK', label: 'Bandwidth & DNS Infrastructure', allocationDimension: 'NETWORK_BYTES' },
      { category: 'DOMAIN_OPS', label: 'Domains, TLS & Operations', allocationDimension: 'FIXED_OPS' },
    ];
    for (const item of defaultInfraCategories) {
      await prisma.infraCostConfig.upsert({
        where: { category: item.category },
        create: {
          category: item.category,
          label: item.label,
          monthlyCostMinor: null,
          currency: 'INR',
          allocationDimension: item.allocationDimension,
        },
        update: {},
      });
    }
  }

  private async ensureWorkspacePlanAssigned(workspaceId: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const existing = await prisma.workspacePlanAssignment.findUnique({ where: { workspaceId } });
    if (existing) return existing;

    let freePlan = await prisma.platformPlan.findUnique({
      where: { code: 'FREE' },
      include: { versions: { orderBy: { versionNumber: 'asc' }, take: 1 } },
    });
    if (!freePlan) {
      freePlan = await prisma.platformPlan.create({
        data: {
          code: 'FREE',
          name: 'Free',
          description: 'Default local development plan',
          status: 'ACTIVE',
          isActive: true,
          versions: {
            create: {
              versionNumber: 1,
              status: 'ACTIVE',
              maxTotalResources: 10,
              isDefault: true,
              quotasJson: {
                OBJECT_STORAGE: { maxCount: 3, maxStorageMb: 1024 },
                POSTGRESQL: { maxCount: 2, maxStorageMb: 512 },
                APP_AUTH: { maxCount: 1, maxUsers: 100, maxClients: 3 },
                STATIC_SITE: { maxCount: 3 },
                CONTAINER_APP: { maxCount: 1, maxMemoryMb: 256, maxCpuMillicores: 250 },
              },
            },
          },
        },
        include: { versions: { orderBy: { versionNumber: 'asc' }, take: 1 } },
      });
    }
    const version = freePlan.versions[0];
    if (!version) return null;

    const { periodStart, periodEnd } = getUtcBillingPeriod(new Date());
    return prisma.workspacePlanAssignment.create({
      data: {
        workspaceId,
        planId: freePlan.id,
        planVersionId: version.id,
        subscriptionStatus: 'FREE',
        billingCycleStart: periodStart,
        billingCycleEnd: periodEnd,
        reason: 'Default FREE v1 plan assignment',
      },
    });
  }

  async getUsageDetails(workspaceId: string, userId: string, period?: string) {
    await this.workspaceAuthz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER', 'VIEWER']);
    const prisma = await this.databaseService.getVerifiedClient();
    const { periodStart, periodEnd, periodKey } = parsePeriodParam(period);

    const [quotas, allocations, monthlyAggs, dailyAggs, resources, alerts] = await Promise.all([
      prisma.workspaceQuota.findMany({ where: { workspaceId } }),
      prisma.resourceAllocation.findMany({ where: { workspaceId } }),
      prisma.usageAggregate.findMany({
        where: { workspaceId, periodType: 'MONTHLY', periodStart },
        orderBy: [{ resourceType: 'asc' }, { metricId: 'asc' }],
      }),
      prisma.usageAggregate.findMany({
        where: {
          workspaceId,
          periodType: 'DAILY',
          periodStart: { gte: periodStart, lt: periodEnd },
        },
        orderBy: [{ periodStart: 'asc' }, { metricId: 'asc' }],
      }),
      prisma.resource.findMany({
        where: { workspaceId },
        select: { id: true, name: true, type: true, status: true, deletedAt: true },
      }),
      prisma.workspaceUsageAlert.findMany({
        where: { workspaceId, periodStart },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const resourceMap = new Map(resources.map((r) => [r.id, r]));
    const allocByType = new Map<string, { count: number; storageMb: number; memoryMb: number; cpuMillicores: number }>();
    for (const a of allocations) {
      const cur = allocByType.get(a.resourceType) ?? { count: 0, storageMb: 0, memoryMb: 0, cpuMillicores: 0 };
      cur.count += a.count;
      cur.storageMb += a.storageMb;
      cur.memoryMb += a.memoryMb;
      cur.cpuMillicores += a.cpuMillicores;
      allocByType.set(a.resourceType, cur);
    }

    const reservedVsObserved = quotas.map((q) => {
      const alloc = allocByType.get(q.resourceType) ?? { count: 0, storageMb: 0, memoryMb: 0, cpuMillicores: 0 };
      const metrics = monthlyAggs
        .filter((m) => m.resourceType === q.resourceType)
        .map((m) => ({
          metricId: m.metricId,
          resourceId: m.resourceId,
          resourceName: m.resourceId ? (resourceMap.get(m.resourceId)?.name ?? 'Deleted Resource') : 'Workspace',
          resourceStatus: m.resourceId ? (resourceMap.get(m.resourceId)?.status ?? 'DELETED') : 'ACTIVE',
          observedTotal: m.observedTotal.toString(),
          unit: m.unit,
          aggregationMethod: m.aggregationMethod,
          sampleCount: m.sampleCount,
          missingCount: m.missingCount,
          quality: m.quality,
          lastObservedAt: m.lastObservedAt,
        }));
      return {
        resourceType: q.resourceType,
        quota: {
          maxCount: q.maxCount,
          maxStorageMb: q.maxStorageMb,
          maxMemoryMb: q.maxMemoryMb,
          maxCpuMillicores: q.maxCpuMillicores,
        },
        reserved: alloc,
        overLimit:
          (q.maxCount > 0 && alloc.count > q.maxCount) ||
          (q.maxStorageMb > 0 && alloc.storageMb > q.maxStorageMb),
        metrics,
      };
    });

    const missingObservations = monthlyAggs
      .filter((m) => m.quality === 'UNAVAILABLE' || m.missingCount > 0)
      .map((m) => ({
        metricId: m.metricId,
        resourceId: m.resourceId,
        quality: m.quality,
        missingCount: m.missingCount,
      }));

    return serializeBigIntFields({
      workspaceId,
      periodKey,
      periodStart,
      periodEnd,
      reservedVsObserved,
      dailyHistory: dailyAggs,
      missingObservations,
      alerts,
      metricRegistry: METRIC_REGISTRY,
    });
  }

  private async computeEstimateForWorkspace(
    workspaceId: string,
    periodStart: Date,
    periodEnd: Date,
  ) {
    const prisma = await this.databaseService.getVerifiedClient();
    const [assignment, monthlyAggs, adjustments] = await Promise.all([
      prisma.workspacePlanAssignment.findUnique({
        where: { workspaceId },
        include: {
          plan: true,
          planVersion: {
            include: {
              pricingVersions: {
                where: { status: 'ACTIVE', effectiveFrom: { lte: periodEnd } },
                orderBy: { effectiveFrom: 'desc' },
                take: 1,
                include: { rates: true },
              },
            },
          },
        },
      }),
      prisma.usageAggregate.findMany({
        where: { workspaceId, periodType: 'MONTHLY', periodStart },
      }),
      prisma.billingAdjustment.findMany({
        where: { workspaceId, periodStart, periodEnd },
      }),
    ]);

    const planCode = assignment?.plan.code ?? 'FREE';
    const activePricing = assignment?.planVersion.pricingVersions[0] ?? null;
    const isFree = planCode === 'FREE' || !activePricing;
    const currency = activePricing?.currency ?? 'INR';
    const baseAmountMinor = isFree ? 0 : activePricing.monthlyBaseMinor;

    const metricTotals = new Map<string, { qty: bigint; unit: string; incomplete: boolean }>();
    let incompleteDataWarning = false;
    for (const agg of monthlyAggs) {
      if (agg.quality === 'UNAVAILABLE' || agg.missingCount > 0) {
        incompleteDataWarning = true;
      }
      const cur = metricTotals.get(agg.metricId) ?? { qty: 0n, unit: agg.unit, incomplete: false };
      cur.qty += agg.observedTotal;
      if (agg.quality === 'UNAVAILABLE') cur.incomplete = true;
      metricTotals.set(agg.metricId, cur);
    }

    const lineItems: Array<{
      serviceType: string | null;
      metricId: string | null;
      description: string;
      quantity: string;
      includedQuantity: string;
      billableQuantity: string;
      unit: string;
      unitPriceMinorNum: string;
      unitPriceMinorDen: string;
      amountMinor: number;
      isEstimated: boolean;
    }> = [];

    if (baseAmountMinor > 0) {
      lineItems.push({
        serviceType: null,
        metricId: null,
        description: `${assignment?.plan.name ?? 'Plan'} v${assignment?.planVersion.versionNumber ?? 1} base subscription`,
        quantity: '1',
        includedQuantity: '0',
        billableQuantity: '1',
        unit: 'month',
        unitPriceMinorNum: String(baseAmountMinor),
        unitPriceMinorDen: '1',
        amountMinor: baseAmountMinor,
        isEstimated: true,
      });
    }

    let usageAmountMinor = 0;
    if (!isFree && activePricing) {
      for (const rate of activePricing.rates) {
        if (!rate.isBillable) continue;
        const obs = metricTotals.get(rate.metricId);
        // Never turn unknown/unavailable observations into silent charges
        if (!obs || obs.incomplete) continue;
        const billableQty = obs.qty > rate.includedQuantity ? obs.qty - rate.includedQuantity : 0n;
        const amountMinor = computeLineAmountMinor(
          billableQty,
          rate.unitPriceMinorNum,
          rate.unitPriceMinorDen,
          rate.billingUnitStep,
        );
        usageAmountMinor += amountMinor;
        lineItems.push({
          serviceType: rate.serviceType,
          metricId: rate.metricId,
          description: `Metered ${rate.metricId}`,
          quantity: obs.qty.toString(),
          includedQuantity: rate.includedQuantity.toString(),
          billableQuantity: billableQty.toString(),
          unit: rate.unit,
          unitPriceMinorNum: rate.unitPriceMinorNum.toString(),
          unitPriceMinorDen: rate.unitPriceMinorDen.toString(),
          amountMinor,
          isEstimated: true,
        });
      }
    }

    const adjustmentAmountMinor = adjustments.reduce((acc, a) => acc + a.amountMinor, 0);
    const totalAmountMinor = isFree
      ? 0
      : Math.max(0, baseAmountMinor + usageAmountMinor + adjustmentAmountMinor);

    return {
      assignment,
      activePricing,
      isFree,
      currency,
      baseAmountMinor,
      usageAmountMinor,
      adjustmentAmountMinor,
      totalAmountMinor,
      formattedTotal: formatMinorCurrency(totalAmountMinor, currency),
      incompleteDataWarning,
      lineItems,
      adjustments,
    };
  }

  async getBillingSummary(workspaceId: string, userId: string, period?: string) {
    await this.workspaceAuthz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER', 'VIEWER']);
    await this.ensureCatalogBaseline();
    await this.ensureWorkspacePlanAssigned(workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const { periodStart, periodEnd, periodKey } = parsePeriodParam(period);

    const [estimate, plans, statements, budgetConfig, alerts, planHistory] = await Promise.all([
      this.computeEstimateForWorkspace(workspaceId, periodStart, periodEnd),
      prisma.platformPlan.findMany({
        include: {
          versions: { orderBy: { versionNumber: 'desc' }, take: 1 },
        },
        orderBy: { code: 'asc' },
      }),
      prisma.billingStatement.findMany({
        where: { workspaceId },
        include: { lineItems: true, adjustments: true },
        orderBy: [{ periodStart: 'desc' }, { createdAt: 'desc' }],
        take: 24,
      }),
      prisma.workspaceBudgetConfig.findUnique({ where: { workspaceId } }),
      prisma.workspaceUsageAlert.findMany({
        where: { workspaceId },
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
      prisma.workspacePlanHistory.findMany({
        where: { workspaceId },
        orderBy: { effectiveFrom: 'desc' },
        take: 10,
      }),
    ]);

    return serializeBigIntFields({
      workspaceId,
      periodKey,
      periodStart,
      periodEnd,
      notice:
        'Local development billing foundation. Payment collection is disabled; statements are local summaries, not tax invoices.',
      subscription: {
        planCode: estimate.assignment?.plan.code ?? 'FREE',
        planName: estimate.assignment?.plan.name ?? 'Free',
        planStatus: estimate.assignment?.plan.status ?? 'ACTIVE',
        planVersionId: estimate.assignment?.planVersionId ?? null,
        versionNumber: estimate.assignment?.planVersion.versionNumber ?? 1,
        subscriptionStatus: estimate.assignment?.subscriptionStatus ?? 'FREE',
        billingCycleStart: estimate.assignment?.billingCycleStart ?? periodStart,
        billingCycleEnd: estimate.assignment?.billingCycleEnd ?? periodEnd,
        cancelAtPeriodEnd: estimate.assignment?.cancelAtPeriodEnd ?? false,
        quotas: estimate.assignment?.planVersion.quotasJson ?? null,
      },
      estimate: {
        currency: estimate.currency,
        isFree: estimate.isFree,
        baseAmountMinor: estimate.baseAmountMinor,
        usageAmountMinor: estimate.usageAmountMinor,
        adjustmentAmountMinor: estimate.adjustmentAmountMinor,
        totalAmountMinor: estimate.totalAmountMinor,
        formattedTotal: estimate.formattedTotal,
        incompleteDataWarning: estimate.incompleteDataWarning,
        pricingVersionCode: estimate.activePricing?.code ?? null,
        isSyntheticPricing: estimate.activePricing?.isSyntheticFixture ?? false,
        lineItems: estimate.lineItems,
      },
      planCatalog: plans.map((p) => ({
        id: p.id,
        code: p.code,
        name: p.name,
        description: p.description,
        status: p.status,
        purchasable: false,
        latestVersion: p.versions[0] ?? null,
      })),
      budgetConfig: budgetConfig ?? {
        workspaceId,
        monthlyBudgetMinor: null,
        thresholdPercents: [80, 90, 100],
        notifyInApp: true,
      },
      alerts,
      statements,
      planHistory,
    });
  }

  async generateDraftStatement(workspaceId: string, userId: string, period?: string) {
    await this.workspaceAuthz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    await this.ensureCatalogBaseline();
    await this.ensureWorkspacePlanAssigned(workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const { periodStart, periodEnd } = parsePeriodParam(period);

    const existingFinalized = await prisma.billingStatement.findFirst({
      where: { workspaceId, periodStart, periodEnd, status: 'FINALIZED' },
    });
    if (existingFinalized) {
      throw new ConflictException('A finalized statement already exists for this billing period.');
    }

    const estimate = await this.computeEstimateForWorkspace(workspaceId, periodStart, periodEnd);
    if (!estimate.assignment) {
      throw new NotFoundException('Workspace plan assignment not found.');
    }

    const statement = await prisma.$transaction(async (tx) => {
      await tx.billingStatement.updateMany({
        where: { workspaceId, periodStart, periodEnd, status: 'DRAFT' },
        data: { status: 'VOID' },
      });
      return tx.billingStatement.create({
        data: {
          workspaceId,
          planVersionId: estimate.assignment!.planVersionId,
          pricingVersionId: estimate.activePricing?.id ?? null,
          periodStart,
          periodEnd,
          currency: estimate.currency,
          baseAmountMinor: estimate.baseAmountMinor,
          usageAmountMinor: estimate.usageAmountMinor,
          adjustmentAmountMinor: estimate.adjustmentAmountMinor,
          totalAmountMinor: estimate.totalAmountMinor,
          status: 'DRAFT',
          incompleteDataWarning: estimate.incompleteDataWarning,
          calculationSnapshot: {
            generatedAt: new Date().toISOString(),
            isFree: estimate.isFree,
            isSyntheticPricing: estimate.activePricing?.isSyntheticFixture ?? false,
            lineItems: estimate.lineItems,
          } as never,
          lineItems: {
            create: estimate.lineItems.map((li) => ({
              serviceType: (li.serviceType as never) ?? null,
              metricId: li.metricId,
              description: li.description,
              quantity: BigInt(li.quantity),
              includedQuantity: BigInt(li.includedQuantity),
              billableQuantity: BigInt(li.billableQuantity),
              unit: li.unit,
              unitPriceMinorNum: BigInt(li.unitPriceMinorNum),
              unitPriceMinorDen: BigInt(li.unitPriceMinorDen),
              amountMinor: li.amountMinor,
              isEstimated: li.isEstimated,
            })),
          },
        },
        include: { lineItems: true, adjustments: true },
      });
    });

    return serializeBigIntFields(statement);
  }

  async updateBudgetConfig(
    workspaceId: string,
    userId: string,
    input: { monthlyBudgetMinor?: number | null; thresholdPercents?: number[]; notifyInApp?: boolean },
  ) {
    await this.workspaceAuthz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const prisma = await this.databaseService.getVerifiedClient();
    const thresholds = (input.thresholdPercents ?? [80, 90, 100])
      .map((n) => Math.trunc(n))
      .filter((n) => n >= 1 && n <= 200);

    return prisma.workspaceBudgetConfig.upsert({
      where: { workspaceId },
      create: {
        workspaceId,
        monthlyBudgetMinor: input.monthlyBudgetMinor ?? null,
        thresholdPercents: thresholds.length > 0 ? thresholds : [80, 90, 100],
        notifyInApp: input.notifyInApp ?? true,
      },
      update: {
        ...(input.monthlyBudgetMinor !== undefined ? { monthlyBudgetMinor: input.monthlyBudgetMinor } : {}),
        ...(input.thresholdPercents !== undefined ? { thresholdPercents: thresholds } : {}),
        ...(input.notifyInApp !== undefined ? { notifyInApp: input.notifyInApp } : {}),
      },
    });
  }

  async acknowledgeAlert(workspaceId: string, userId: string, alertId: string) {
    await this.workspaceAuthz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const prisma = await this.databaseService.getVerifiedClient();
    const alert = await prisma.workspaceUsageAlert.findFirst({ where: { id: alertId, workspaceId } });
    if (!alert) throw new NotFoundException('Usage alert not found.');
    return prisma.workspaceUsageAlert.update({
      where: { id: alertId },
      data: { acknowledgedAt: new Date() },
    });
  }

  async cancelSubscriptionAtPeriodEnd(workspaceId: string, userId: string, reason?: string) {
    await this.workspaceAuthz.requireMembership(userId, workspaceId, ['OWNER']);
    const prisma = await this.databaseService.getVerifiedClient();
    const assignment = await prisma.workspacePlanAssignment.findUnique({ where: { workspaceId } });
    if (!assignment) throw new NotFoundException('Workspace plan assignment not found.');

    const updated = await prisma.$transaction(async (tx) => {
      const res = await tx.workspacePlanAssignment.update({
        where: { workspaceId },
        data: {
          cancelAtPeriodEnd: true,
          canceledAt: new Date(),
          subscriptionStatus: assignment.subscriptionStatus === 'FREE' ? 'FREE' : 'CANCEL_AT_PERIOD_END',
          reason: reason?.trim() || 'Cancellation scheduled at period end by workspace owner',
        },
      });
      await tx.auditEvent.create({
        data: {
          workspaceId,
          actorUserId: userId,
          action: 'subscription.cancel_scheduled',
          targetType: 'workspace_plan_assignment',
          targetId: res.id,
          metadata: { cancelAtPeriodEnd: true, reason: res.reason },
        },
      });
      return res;
    });
    return updated;
  }

  // ==================== PLATFORM ADMIN BILLING & COST ====================

  private async recordAdminAudit(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    action: string,
    targetType: string,
    targetId: string,
    reason: string,
    metadata: Record<string, unknown> = {},
  ) {
    const prisma = await this.databaseService.getVerifiedClient();
    await prisma.platformAdminAuditEvent.create({
      data: {
        actorUserId,
        actorRole,
        action,
        targetType,
        targetId,
        reason,
        correlationId: randomUUID(),
        outcome: 'SUCCEEDED',
        metadata: metadata as never,
      },
    });
  }

  async getAdminBillingOverview() {
    await this.ensureCatalogBaseline();
    const prisma = await this.databaseService.getVerifiedClient();
    const [plans, pricingVersions, subscriptions, statements, meteringRuns, infraCosts, staleAggs] =
      await Promise.all([
        prisma.platformPlan.findMany({
          include: { versions: { orderBy: { versionNumber: 'desc' } } },
          orderBy: { code: 'asc' },
        }),
        prisma.pricingVersion.findMany({
          include: { rates: true, planVersion: { include: { plan: true } } },
          orderBy: { createdAt: 'desc' },
          take: 25,
        }),
        prisma.workspacePlanAssignment.findMany({
          include: {
            workspace: { select: { id: true, name: true, slug: true } },
            plan: true,
            planVersion: true,
          },
          orderBy: { updatedAt: 'desc' },
          take: 50,
        }),
        prisma.billingStatement.findMany({
          include: {
            workspace: { select: { id: true, name: true, slug: true } },
            lineItems: true,
            adjustments: true,
          },
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
        prisma.meteringRunRecord.findMany({
          orderBy: { startedAt: 'desc' },
          take: 15,
        }),
        prisma.infraCostConfig.findMany({ orderBy: { category: 'asc' } }),
        prisma.usageAggregate.findMany({
          where: { OR: [{ quality: 'UNAVAILABLE' }, { missingCount: { gt: 0 } }] },
          orderBy: { updatedAt: 'desc' },
          take: 25,
        }),
      ]);

    const configuredInfraCosts = infraCosts.filter((c) => c.monthlyCostMinor !== null);
    const totalEstimatedInfraMinor = configuredInfraCosts.reduce(
      (sum, c) => sum + (c.monthlyCostMinor ?? 0),
      0,
    );

    return serializeBigIntFields({
      plans,
      pricingVersions,
      subscriptions,
      statements,
      meteringRuns,
      staleObservations: staleAggs,
      infraCosts,
      infraCostSummary: {
        configuredCount: configuredInfraCosts.length,
        totalCategories: infraCosts.length,
        totalEstimatedMonthlyMinor: configuredInfraCosts.length > 0 ? totalEstimatedInfraMinor : null,
        formattedTotal:
          configuredInfraCosts.length > 0
            ? formatMinorCurrency(totalEstimatedInfraMinor, 'INR')
            : 'UNKNOWN (not configured)',
        disclaimer:
          'Estimated shared-cluster infrastructure cost configured manually by platform operators; not tenant-exact cloud invoices.',
      },
    });
  }

  async createDraftPricingVersion(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    input: {
      code: string;
      planVersionId: string;
      currency?: string;
      monthlyBaseMinor?: number;
      isSyntheticFixture?: boolean;
      reason: string;
      rates?: Array<{
        metricId: string;
        serviceType?: string;
        unit: string;
        includedQuantity: string | number;
        unitPriceMinorNum: string | number;
        unitPriceMinorDen?: string | number;
        billingUnitStep?: string | number;
        isBillable?: boolean;
      }>;
    },
  ) {
    if (!input.reason || input.reason.trim().length < 5) {
      throw new BadRequestException('A reason (at least 5 characters) is required for pricing creation.');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const created = await prisma.pricingVersion.create({
      data: {
        code: input.code.trim(),
        planVersionId: input.planVersionId,
        currency: (input.currency ?? 'INR').toUpperCase(),
        monthlyBaseMinor: Math.max(0, Math.trunc(input.monthlyBaseMinor ?? 0)),
        status: 'DRAFT',
        isSyntheticFixture: Boolean(input.isSyntheticFixture),
        createdByUserId: actorUserId,
        rates: {
          create: (input.rates ?? []).map((r) => ({
            metricId: r.metricId,
            serviceType: (r.serviceType as never) ?? null,
            unit: r.unit,
            includedQuantity: BigInt(r.includedQuantity),
            unitPriceMinorNum: BigInt(r.unitPriceMinorNum),
            unitPriceMinorDen: BigInt(r.unitPriceMinorDen ?? 1),
            billingUnitStep: BigInt(r.billingUnitStep ?? 1),
            isBillable: Boolean(r.isBillable),
          })),
        },
      },
      include: { rates: true },
    });

    await this.recordAdminAudit(
      actorUserId,
      actorRole,
      'admin.pricing.create_draft',
      'pricing_version',
      created.id,
      input.reason.trim(),
      { code: created.code, isSyntheticFixture: created.isSyntheticFixture },
    );
    return serializeBigIntFields(created);
  }

  async activatePricingVersion(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    pricingVersionId: string,
    reason: string,
    allowSyntheticLocal = false,
  ) {
    if (!reason || reason.trim().length < 5) {
      throw new BadRequestException('Reason is required to activate pricing.');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const pv = await prisma.pricingVersion.findUnique({
      where: { id: pricingVersionId },
      include: { planVersion: { include: { plan: true } } },
    });
    if (!pv) throw new NotFoundException('Pricing version not found.');
    if (pv.isSyntheticFixture && !allowSyntheticLocal) {
      throw new ConflictException('Synthetic test pricing fixtures cannot be activated without explicit local test flag.');
    }
    if (pv.planVersion.plan.status === 'DRAFT' && !allowSyntheticLocal) {
      throw new ConflictException('Cannot activate commercial pricing for a DRAFT plan.');
    }

    const updated = await prisma.pricingVersion.update({
      where: { id: pricingVersionId },
      data: { status: 'ACTIVE' },
    });
    await this.recordAdminAudit(
      actorUserId,
      actorRole,
      'admin.pricing.activate',
      'pricing_version',
      pricingVersionId,
      reason.trim(),
    );
    return serializeBigIntFields(updated);
  }

  async finalizeStatement(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    statementId: string,
    reason: string,
  ) {
    if (!reason || reason.trim().length < 5) {
      throw new BadRequestException('Reason is required to finalize a statement.');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const finalized = await prisma.$transaction(async (tx) => {
      const stmt = await tx.billingStatement.findUnique({ where: { id: statementId } });
      if (!stmt) throw new NotFoundException('Billing statement not found.');
      if (stmt.status === 'FINALIZED') {
        throw new ConflictException('Statement is already finalized.');
      }
      if (stmt.status === 'VOID') {
        throw new ConflictException('Voided statements cannot be finalized.');
      }
      const duplicate = await tx.billingStatement.findFirst({
        where: {
          workspaceId: stmt.workspaceId,
          periodStart: stmt.periodStart,
          periodEnd: stmt.periodEnd,
          status: 'FINALIZED',
        },
      });
      if (duplicate) {
        throw new ConflictException('A finalized statement already exists for this workspace and period.');
      }

      await tx.platformPlanVersion.update({
        where: { id: stmt.planVersionId },
        data: { isImmutable: true },
      });

      return tx.billingStatement.update({
        where: { id: statementId },
        data: {
          status: 'FINALIZED',
          finalizedAt: new Date(),
          finalizedByUserId: actorUserId,
        },
        include: { lineItems: true, adjustments: true },
      });
    });

    await this.recordAdminAudit(
      actorUserId,
      actorRole,
      'admin.billing.finalize_statement',
      'billing_statement',
      statementId,
      reason.trim(),
      { workspaceId: finalized.workspaceId, totalAmountMinor: finalized.totalAmountMinor },
    );
    return serializeBigIntFields(finalized);
  }

  async voidStatement(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    statementId: string,
    reason: string,
  ) {
    if (!reason || reason.trim().length < 5) {
      throw new BadRequestException('Reason is required to void a statement.');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const stmt = await prisma.billingStatement.update({
      where: { id: statementId },
      data: { status: 'VOID' },
    });
    await this.recordAdminAudit(
      actorUserId,
      actorRole,
      'admin.billing.void_statement',
      'billing_statement',
      statementId,
      reason.trim(),
    );
    return serializeBigIntFields(stmt);
  }

  async createBillingAdjustment(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    input: {
      workspaceId: string;
      statementId?: string;
      period?: string;
      amountMinor: number;
      reason: string;
    },
  ) {
    if (!input.reason || input.reason.trim().length < 5) {
      throw new BadRequestException('Reason is required for financial adjustments.');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const { periodStart, periodEnd } = parsePeriodParam(input.period);
    const adj = await prisma.billingAdjustment.create({
      data: {
        workspaceId: input.workspaceId,
        statementId: input.statementId ?? null,
        periodStart,
        periodEnd,
        amountMinor: Math.trunc(input.amountMinor),
        reason: input.reason.trim(),
        createdByUserId: actorUserId,
      },
    });
    await this.recordAdminAudit(
      actorUserId,
      actorRole,
      'admin.billing.create_adjustment',
      'billing_adjustment',
      adj.id,
      input.reason.trim(),
      { workspaceId: input.workspaceId, amountMinor: adj.amountMinor },
    );
    return adj;
  }

  async upsertInfraCostConfig(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    input: { category: string; monthlyCostMinor: number | null; notes?: string; reason: string },
  ) {
    if (!input.reason || input.reason.trim().length < 5) {
      throw new BadRequestException('Reason is required to update infrastructure cost configuration.');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const updated = await prisma.infraCostConfig.update({
      where: { category: input.category },
      data: {
        monthlyCostMinor: input.monthlyCostMinor === null ? null : Math.max(0, Math.trunc(input.monthlyCostMinor)),
        notes: input.notes ?? null,
        updatedByUserId: actorUserId,
      },
    });
    await this.recordAdminAudit(
      actorUserId,
      actorRole,
      'admin.infra_cost.update',
      'infra_cost_config',
      updated.id,
      input.reason.trim(),
      { category: updated.category, monthlyCostMinor: updated.monthlyCostMinor },
    );
    return updated;
  }
}
