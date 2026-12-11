import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ALL_RESOURCE_TYPES,
  getMetricDefinition,
  OUTBOX_EVENT_TYPES,
  ProvisionableResourceType,
  ResourceOperationJobPayload,
} from '@cloud/provisioning';
import { randomUUID } from 'node:crypto';
import * as net from 'node:net';
import { DatabaseService } from '../database/database.service';
import { QueueProducerService } from '../resources/queue-producer.service';
import type { PlatformAdminRoleType } from './platform-admin.guard';

export interface ServiceHealthItem {
  key: string;
  name: string;
  status: 'HEALTHY' | 'DEGRADED' | 'UNAVAILABLE' | 'MAINTENANCE' | 'UNKNOWN';
  latencyMs: number | null;
  detail: string;
  observedAt: string;
}

@Injectable()
export class AdminService {
  private healthCache: { expiresAt: number; items: ServiceHealthItem[] } | null = null;

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly queueProducer: QueueProducerService,
  ) {}

  private async recordAdminAudit(
    prisma: Awaited<ReturnType<DatabaseService['getVerifiedClient']>>,
    params: {
      actorUserId: string;
      actorRole: PlatformAdminRoleType;
      action: string;
      targetType: string;
      targetId: string;
      reason: string;
      outcome?: string;
      metadata?: Record<string, unknown>;
    },
  ) {
    await prisma.platformAdminAuditEvent.create({
      data: {
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        action: params.action,
        targetType: params.targetType,
        targetId: params.targetId,
        reason: params.reason,
        correlationId: randomUUID(),
        outcome: params.outcome ?? 'SUCCEEDED',
        metadata: (params.metadata ?? {}) as never,
      },
    });
  }

  async getMyAdminProfile(userId: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const member = await prisma.platformAdminMember.findUnique({
      where: { userId },
      include: { user: { select: { id: true, name: true, email: true } } },
    });
    if (!member || !member.isActive) {
      throw new ForbiddenException('Not an active platform administrator');
    }
    return {
      id: member.id,
      userId: member.userId,
      role: member.role,
      user: member.user,
    };
  }

  async getOverview() {
    const prisma = await this.databaseService.getVerifiedClient();
    const [
      totalUsers,
      suspendedUsers,
      totalWorkspaces,
      suspendedWorkspaces,
      resourcesByType,
      resourcesByStatus,
      recentOperations,
      failedOperationsCount,
      recentAdminAudits,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.userAccountControl.count({ where: { status: 'SUSPENDED' } }),
      prisma.workspace.count(),
      prisma.workspaceAdminControl.count({ where: { status: 'SUSPENDED' } }),
      prisma.resource.groupBy({
        by: ['type'],
        where: { status: { not: 'DELETED' } },
        _count: { _all: true },
      }),
      prisma.resource.groupBy({
        by: ['status'],
        where: { status: { not: 'DELETED' } },
        _count: { _all: true },
      }),
      prisma.resourceOperation.findMany({
        orderBy: { createdAt: 'desc' },
        take: 10,
        include: {
          workspace: { select: { id: true, name: true, slug: true } },
          resource: { select: { id: true, name: true, type: true, status: true } },
        },
      }),
      prisma.resourceOperation.count({ where: { status: 'FAILED' } }),
      prisma.platformAdminAuditEvent.findMany({
        orderBy: { createdAt: 'desc' },
        take: 10,
        include: { actor: { select: { id: true, name: true, email: true } } },
      }),
    ]);

    return {
      observedAt: new Date().toISOString(),
      users: {
        total: totalUsers,
        active: Math.max(0, totalUsers - suspendedUsers),
        suspended: suspendedUsers,
      },
      workspaces: {
        total: totalWorkspaces,
        active: Math.max(0, totalWorkspaces - suspendedWorkspaces),
        suspended: suspendedWorkspaces,
      },
      resourcesByService: resourcesByType.map((r) => ({
        type: r.type,
        count: r._count._all,
      })),
      resourcesByStatus: resourcesByStatus.map((r) => ({
        status: r.status,
        count: r._count._all,
      })),
      failedOperationsCount,
      recentOperations,
      recentAdminAudits,
    };
  }

  async listUsers(query?: string, page = 1, pageSize = 20) {
    const prisma = await this.databaseService.getVerifiedClient();
    const take = Math.min(50, Math.max(1, pageSize));
    const skip = (Math.max(1, page) - 1) * take;
    const q = query?.trim();
    const where = q
      ? {
          OR: [
            { email: { contains: q, mode: 'insensitive' as const } },
            { name: { contains: q, mode: 'insensitive' as const } },
          ],
        }
      : {};

    const [total, items] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        select: {
          id: true,
          name: true,
          email: true,
          emailVerified: true,
          createdAt: true,
          accountControl: {
            select: { status: true, suspensionReason: true, suspendedAt: true },
          },
          platformAdminMember: {
            select: { role: true, isActive: true },
          },
          _count: {
            select: { memberships: true, sessions: true },
          },
        },
      }),
    ]);

    return { total, page: Math.max(1, page), pageSize: take, items };
  }

  async getUser(userId: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        emailVerified: true,
        createdAt: true,
        updatedAt: true,
        accountControl: true,
        platformAdminMember: {
          select: { id: true, role: true, isActive: true, createdAt: true },
        },
        memberships: {
          include: {
            workspace: {
              select: {
                id: true,
                name: true,
                slug: true,
                status: true,
                _count: { select: { resources: { where: { status: { not: 'DELETED' } } } } },
              },
            },
          },
        },
        _count: { select: { sessions: true } },
      },
    });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async getUserUsage(userId: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        memberships: {
          orderBy: { workspace: { name: 'asc' } },
          select: { role: true, workspace: { select: { id: true, name: true, status: true } } },
        },
      },
    });
    if (!user) throw new NotFoundException('User not found');

    const { memberships, ...profile } = user;
    const now = new Date();
    const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const workspaceIds = memberships.map(({ workspace }) => workspace.id);
    if (!workspaceIds.length) return { user: profile, periodStart, workspaces: [] };

    const scope = { workspaceId: { in: workspaceIds } };
    const resources = { ...scope, status: { not: 'DELETED' as const } };
    const metering = { ...scope, periodType: 'MONTHLY', periodStart, aggregationMethod: 'SUM' };
    const [inventory, created, allocations, buckets, actions, resourceMetrics, workspaceMetrics] = await Promise.all([
      prisma.resource.groupBy({ by: ['workspaceId', 'type'], where: resources, _count: { _all: true } }),
      prisma.resource.groupBy({
        by: ['workspaceId', 'type'], where: { ...resources, createdByUserId: userId }, _count: { _all: true },
      }),
      prisma.resourceAllocation.groupBy({
        by: ['workspaceId', 'resourceType'], where: { ...scope, active: true },
        _sum: { storageMb: true, memoryMb: true, cpuMillicores: true },
      }),
      prisma.storageBucket.groupBy({
        by: ['workspaceId'], where: { ...scope, resource: { status: { not: 'DELETED' } } },
        _sum: { usedBytes: true, objectCount: true },
      }),
      prisma.auditEvent.groupBy({
        by: ['workspaceId', 'action'],
        where: { ...scope, actorUserId: userId, createdAt: { gte: periodStart, lte: now } },
        _count: { _all: true },
        _max: { createdAt: true },
      }),
      prisma.usageAggregate.groupBy({
        by: ['workspaceId', 'metricId', 'unit'], where: { ...metering, resourceId: { not: null } },
        _sum: { observedTotal: true, missingCount: true, sampleCount: true },
      }),
      prisma.usageAggregate.findMany({
        where: { ...metering, resourceId: null },
        select: { workspaceId: true, metricId: true, unit: true, observedTotal: true, missingCount: true, sampleCount: true },
      }),
    ]);

    const metrics = new Map(resourceMetrics.map(({ workspaceId, metricId, unit, _sum }) => [
      JSON.stringify([workspaceId, metricId, unit]),
      {
        workspaceId, metricId, unit, observedTotal: _sum.observedTotal ?? 0n,
        missingCount: _sum.missingCount ?? 0, sampleCount: _sum.sampleCount ?? 0,
      },
    ]));
    // Prefer the workspace aggregate when both scopes report the same metric.
    for (const metric of workspaceMetrics) {
      metrics.set(JSON.stringify([metric.workspaceId, metric.metricId, metric.unit]), metric);
    }

    return {
      user: profile,
      periodStart,
      workspaces: memberships.map(({ role, workspace }) => {
        const storage = buckets.find((bucket) => bucket.workspaceId === workspace.id);
        return {
          ...workspace,
          role,
          services: inventory.filter((item) => item.workspaceId === workspace.id).map((item) => {
            const reserved = allocations.find((row) => row.workspaceId === workspace.id && row.resourceType === item.type)?._sum;
            return {
              type: item.type,
              resources: item._count._all,
              createdByUser: created.find((row) => row.workspaceId === workspace.id && row.type === item.type)?._count._all ?? 0,
              reservedStorageMiB: reserved?.storageMb ?? 0,
              reservedMemoryMiB: reserved?.memoryMb ?? 0,
              reservedCpuMillicores: reserved?.cpuMillicores ?? 0,
            };
          }),
          storage: storage ? {
            usedBytes: (storage._sum.usedBytes ?? 0n).toString(),
            objects: storage._sum.objectCount ?? 0,
          } : null,
          actions: actions.filter((row) => row.workspaceId === workspace.id).map((row) => ({
            action: row.action, count: row._count._all, lastAt: row._max.createdAt,
          })),
          observed: Array.from(metrics.values()).filter((row) => row.workspaceId === workspace.id).map((row) => ({
            metricId: row.metricId,
            description: getMetricDefinition(row.metricId)?.description ?? null,
            unit: row.unit,
            quantity: row.sampleCount ? row.observedTotal.toString() : null,
            missingSamples: row.missingCount,
          })),
        };
      }),
    };
  }

  async suspendUser(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    targetUserId: string,
    reason: unknown,
  ) {
    if (typeof reason !== 'string' || reason.trim().length < 5) {
      throw new BadRequestException('A suspension reason (at least 5 characters) is required.');
    }
    if (actorUserId === targetUserId) {
      throw new BadRequestException('Cannot suspend your own administrator account.');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const target = await prisma.user.findUnique({
      where: { id: targetUserId },
      include: { platformAdminMember: true },
    });
    if (!target) throw new NotFoundException('User not found');
    if (
      target.platformAdminMember?.isActive &&
      target.platformAdminMember.role === 'PLATFORM_OWNER' &&
      actorRole !== 'PLATFORM_OWNER'
    ) {
      throw new ForbiddenException('Only PLATFORM_OWNER can suspend another PLATFORM_OWNER.');
    }

    const cleanReason = reason.trim();
    await prisma.$transaction(async (tx) => {
      await tx.userAccountControl.upsert({
        where: { userId: targetUserId },
        update: {
          status: 'SUSPENDED',
          suspensionReason: cleanReason,
          suspendedAt: new Date(),
          suspendedByUserId: actorUserId,
        },
        create: {
          userId: targetUserId,
          status: 'SUSPENDED',
          suspensionReason: cleanReason,
          suspendedAt: new Date(),
          suspendedByUserId: actorUserId,
        },
      });
      await tx.session.deleteMany({ where: { userId: targetUserId } });
      await tx.platformAdminAuditEvent.create({
        data: {
          actorUserId,
          actorRole,
          action: 'admin.user.suspended',
          targetType: 'user',
          targetId: targetUserId,
          reason: cleanReason,
          correlationId: randomUUID(),
          metadata: { email: target.email, sessionsRevoked: true },
        },
      });
    });

    return this.getUser(targetUserId);
  }

  async restoreUser(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    targetUserId: string,
    reason: unknown,
  ) {
    if (typeof reason !== 'string' || reason.trim().length < 3) {
      throw new BadRequestException('A restoration reason is required.');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const target = await prisma.user.findUnique({ where: { id: targetUserId }, include: { platformAdminMember: true } });
    if (!target) throw new NotFoundException('User not found');
    if (target.platformAdminMember?.isActive && target.platformAdminMember.role === 'PLATFORM_OWNER' && actorRole !== 'PLATFORM_OWNER') {
      throw new ForbiddenException('Only PLATFORM_OWNER can restore another platform owner.');
    }

    const cleanReason = reason.trim();
    await prisma.$transaction(async (tx) => {
      await tx.userAccountControl.upsert({
        where: { userId: targetUserId },
        update: {
          status: 'ACTIVE',
          restoredAt: new Date(),
          restoredByUserId: actorUserId,
        },
        create: {
          userId: targetUserId,
          status: 'ACTIVE',
          restoredAt: new Date(),
          restoredByUserId: actorUserId,
        },
      });
      await tx.platformAdminAuditEvent.create({
        data: {
          actorUserId,
          actorRole,
          action: 'admin.user.restored',
          targetType: 'user',
          targetId: targetUserId,
          reason: cleanReason,
          correlationId: randomUUID(),
          metadata: { email: target.email },
        },
      });
    });

    return this.getUser(targetUserId);
  }

  async revokeUserSessions(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    targetUserId: string,
    reason: unknown,
  ) {
    if (typeof reason !== 'string' || reason.trim().length < 3) {
      throw new BadRequestException('A reason is required to revoke sessions.');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const cleanReason = reason.trim();
    return prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({
        where: { id: targetUserId },
        select: { platformAdminMember: { select: { isActive: true, role: true } } },
      });
      if (!target) throw new NotFoundException('User not found');
      if (target.platformAdminMember?.isActive && target.platformAdminMember.role === 'PLATFORM_OWNER' && actorRole !== 'PLATFORM_OWNER') {
        throw new ForbiddenException('Only PLATFORM_OWNER can revoke a platform owner’s sessions.');
      }

      const deleted = await tx.session.deleteMany({ where: { userId: targetUserId } });
      await tx.platformAdminAuditEvent.create({
        data: {
          actorUserId,
          actorRole,
          action: 'admin.user.sessions_revoked',
          targetType: 'user',
          targetId: targetUserId,
          reason: cleanReason,
          correlationId: randomUUID(),
          metadata: { revokedCount: deleted.count },
        },
      });
      return { revokedCount: deleted.count };
    });
  }

  async listWorkspaces(query?: string, page = 1, pageSize = 20) {
    const prisma = await this.databaseService.getVerifiedClient();
    const take = Math.min(50, Math.max(1, pageSize));
    const skip = (Math.max(1, page) - 1) * take;
    const q = query?.trim();
    const where = q
      ? {
          OR: [
            { name: { contains: q, mode: 'insensitive' as const } },
            { slug: { contains: q, mode: 'insensitive' as const } },
          ],
        }
      : {};

    const [total, items] = await Promise.all([
      prisma.workspace.count({ where }),
      prisma.workspace.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        include: {
          adminControl: true,
          entitlement: true,
          planAssignment: { include: { plan: true, planVersion: true } },
          _count: {
            select: {
              members: true,
              projects: true,
              environments: true,
              resources: { where: { status: { not: 'DELETED' } } },
            },
          },
        },
      }),
    ]);

    return { total, page: Math.max(1, page), pageSize: take, items };
  }

  async getWorkspace(workspaceId: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const ws = await prisma.workspace.findUnique({
      where: { id: workspaceId },
      include: {
        adminControl: true,
        entitlement: true,
        quotas: true,
        allocations: { where: { active: true } },
        planAssignment: { include: { plan: true, planVersion: true } },
        entitlementOverrides: { orderBy: { createdAt: 'desc' } },
        members: {
          include: { user: { select: { id: true, name: true, email: true } } },
        },
        projects: {
          select: { id: true, name: true, slug: true, status: true },
        },
        resources: {
          where: { status: { not: 'DELETED' } },
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            name: true,
            slug: true,
            type: true,
            provider: true,
            isSimulation: true,
            status: true,
            createdAt: true,
          },
        },
      },
    });
    if (!ws) throw new NotFoundException('Workspace not found');
    return ws;
  }

  async suspendWorkspace(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    workspaceId: string,
    reason: unknown,
  ) {
    if (typeof reason !== 'string' || reason.trim().length < 5) {
      throw new BadRequestException('A suspension reason (at least 5 characters) is required.');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const ws = await prisma.workspace.findUnique({ where: { id: workspaceId } });
    if (!ws) throw new NotFoundException('Workspace not found');

    const cleanReason = reason.trim();
    await prisma.$transaction(async (tx) => {
      await tx.workspaceAdminControl.upsert({
        where: { workspaceId },
        update: {
          status: 'SUSPENDED',
          suspensionReason: cleanReason,
          suspendedAt: new Date(),
          suspendedByUserId: actorUserId,
        },
        create: {
          workspaceId,
          status: 'SUSPENDED',
          suspensionReason: cleanReason,
          suspendedAt: new Date(),
          suspendedByUserId: actorUserId,
        },
      });
      await tx.platformAdminAuditEvent.create({
        data: {
          actorUserId,
          actorRole,
          action: 'admin.workspace.suspended',
          targetType: 'workspace',
          targetId: workspaceId,
          reason: cleanReason,
          correlationId: randomUUID(),
          metadata: { slug: ws.slug },
        },
      });
    });

    return this.getWorkspace(workspaceId);
  }

  async restoreWorkspace(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    workspaceId: string,
    reason: unknown,
  ) {
    if (typeof reason !== 'string' || reason.trim().length < 3) {
      throw new BadRequestException('A restoration reason is required.');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const ws = await prisma.workspace.findUnique({ where: { id: workspaceId } });
    if (!ws) throw new NotFoundException('Workspace not found');

    const cleanReason = reason.trim();
    await prisma.$transaction(async (tx) => {
      await tx.workspaceAdminControl.upsert({
        where: { workspaceId },
        update: {
          status: 'ACTIVE',
          restoredAt: new Date(),
          restoredByUserId: actorUserId,
        },
        create: {
          workspaceId,
          status: 'ACTIVE',
          restoredAt: new Date(),
          restoredByUserId: actorUserId,
        },
      });
      await tx.platformAdminAuditEvent.create({
        data: {
          actorUserId,
          actorRole,
          action: 'admin.workspace.restored',
          targetType: 'workspace',
          targetId: workspaceId,
          reason: cleanReason,
          correlationId: randomUUID(),
          metadata: { slug: ws.slug },
        },
      });
    });

    return this.getWorkspace(workspaceId);
  }

  async listPlans() {
    const prisma = await this.databaseService.getVerifiedClient();
    return prisma.platformPlan.findMany({
      orderBy: { createdAt: 'asc' },
      include: {
        versions: { orderBy: { versionNumber: 'desc' } },
        _count: { select: { assignments: true } },
      },
    });
  }

  async assignWorkspacePlan(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    workspaceId: string,
    body: { planCode?: unknown; versionNumber?: unknown; reason?: unknown },
  ) {
    if (typeof body.planCode !== 'string' || !body.planCode.trim()) {
      throw new BadRequestException('planCode is required');
    }
    if (typeof body.reason !== 'string' || body.reason.trim().length < 3) {
      throw new BadRequestException('reason is required');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const ws = await prisma.workspace.findUnique({ where: { id: workspaceId } });
    if (!ws) throw new NotFoundException('Workspace not found');

    const plan = await prisma.platformPlan.findUnique({
      where: { code: body.planCode.trim().toUpperCase() },
      include: { versions: { orderBy: { versionNumber: 'desc' } } },
    });
    if (!plan || plan.versions.length === 0) {
      throw new NotFoundException('Plan not found');
    }
    const version =
      typeof body.versionNumber === 'number'
        ? plan.versions.find((v) => v.versionNumber === body.versionNumber)
        : plan.versions[0];
    if (!version) throw new NotFoundException('Plan version not found');

    const quotasMap = version.quotasJson as Record<
      string,
      { maxCount: number; maxStorageMb: number; maxMemoryMb: number; maxCpuMillicores: number }
    >;

    await prisma.$transaction(async (tx) => {
      await tx.workspacePlanAssignment.upsert({
        where: { workspaceId },
        update: {
          planId: plan.id,
          planVersionId: version.id,
          assignedByUserId: actorUserId,
          reason: String(body.reason).trim(),
          assignedAt: new Date(),
        },
        create: {
          workspaceId,
          planId: plan.id,
          planVersionId: version.id,
          assignedByUserId: actorUserId,
          reason: String(body.reason).trim(),
        },
      });

      await tx.workspaceEntitlement.upsert({
        where: { workspaceId },
        update: {
          tier: 'FREE',
          maxTotalResources: version.maxTotalResources,
        },
        create: {
          workspaceId,
          tier: 'FREE',
          simulationOnly: true,
          maxTotalResources: version.maxTotalResources,
        },
      });

      for (const rType of ALL_RESOURCE_TYPES) {
        const q = quotasMap[rType];
        if (!q) continue;
        await tx.workspaceQuota.upsert({
          where: { workspaceId_resourceType: { workspaceId, resourceType: rType } },
          update: {
            maxCount: q.maxCount,
            maxStorageMb: q.maxStorageMb,
            maxMemoryMb: q.maxMemoryMb,
            maxCpuMillicores: q.maxCpuMillicores,
          },
          create: {
            workspaceId,
            resourceType: rType,
            maxCount: q.maxCount,
            maxStorageMb: q.maxStorageMb,
            maxMemoryMb: q.maxMemoryMb,
            maxCpuMillicores: q.maxCpuMillicores,
          },
        });
      }

      await tx.platformAdminAuditEvent.create({
        data: {
          actorUserId,
          actorRole,
          action: 'admin.workspace.plan_assigned',
          targetType: 'workspace',
          targetId: workspaceId,
          reason: String(body.reason).trim(),
          correlationId: randomUUID(),
          metadata: { planCode: plan.code, versionNumber: version.versionNumber },
        },
      });
    });

    return this.getWorkspace(workspaceId);
  }

  async createEntitlementOverride(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    workspaceId: string,
    body: {
      resourceType?: unknown;
      maxTotalResources?: unknown;
      maxCount?: unknown;
      maxStorageMb?: unknown;
      maxMemoryMb?: unknown;
      maxCpuMillicores?: unknown;
      expiresAt?: unknown;
      reason?: unknown;
    },
  ) {
    if (typeof body.reason !== 'string' || body.reason.trim().length < 3) {
      throw new BadRequestException('reason is required');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const ws = await prisma.workspace.findUnique({ where: { id: workspaceId } });
    if (!ws) throw new NotFoundException('Workspace not found');

    const rType =
      typeof body.resourceType === 'string' && body.resourceType.trim()
        ? (body.resourceType.trim() as ProvisionableResourceType)
        : null;
    if (rType && !ALL_RESOURCE_TYPES.includes(rType)) {
      throw new BadRequestException('Invalid resourceType');
    }

    const expiresAt =
      typeof body.expiresAt === 'string' && body.expiresAt.trim()
        ? new Date(body.expiresAt)
        : null;

    const override = await prisma.$transaction(async (tx) => {
      const created = await tx.workspaceEntitlementOverride.create({
        data: {
          workspaceId,
          resourceType: rType,
          maxTotalResources:
            body.maxTotalResources !== undefined ? Number(body.maxTotalResources) : null,
          maxCount: body.maxCount !== undefined ? Number(body.maxCount) : null,
          maxStorageMb: body.maxStorageMb !== undefined ? Number(body.maxStorageMb) : null,
          maxMemoryMb: body.maxMemoryMb !== undefined ? Number(body.maxMemoryMb) : null,
          maxCpuMillicores:
            body.maxCpuMillicores !== undefined ? Number(body.maxCpuMillicores) : null,
          reason: String(body.reason).trim(),
          expiresAt,
          isActive: true,
          createdByUserId: actorUserId,
        },
      });
      await tx.platformAdminAuditEvent.create({
        data: {
          actorUserId,
          actorRole,
          action: 'admin.entitlement_override.created',
          targetType: 'workspace',
          targetId: workspaceId,
          reason: String(body.reason).trim(),
          correlationId: randomUUID(),
          metadata: {
            overrideId: created.id,
            resourceType: rType,
            previousValues: null,
            newValues: {
              maxTotalResources: created.maxTotalResources,
              maxCount: created.maxCount,
              maxStorageMb: created.maxStorageMb,
              maxMemoryMb: created.maxMemoryMb,
              maxCpuMillicores: created.maxCpuMillicores,
              expiresAt: created.expiresAt,
              isActive: created.isActive,
            },
          },
        },
      });
      return created;
    });

    return override;
  }

  async updateEntitlementOverride(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    overrideId: string,
    body: {
      maxTotalResources?: unknown;
      maxCount?: unknown;
      maxStorageMb?: unknown;
      maxMemoryMb?: unknown;
      maxCpuMillicores?: unknown;
      isActive?: unknown;
      reason?: unknown;
    },
  ) {
    if (typeof body.reason !== 'string' || body.reason.trim().length < 3) {
      throw new BadRequestException('reason is required');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const existing = await prisma.workspaceEntitlementOverride.findUnique({
      where: { id: overrideId },
    });
    if (!existing) throw new NotFoundException('Entitlement override not found');

    const previousValues = {
      maxTotalResources: existing.maxTotalResources,
      maxCount: existing.maxCount,
      maxStorageMb: existing.maxStorageMb,
      maxMemoryMb: existing.maxMemoryMb,
      maxCpuMillicores: existing.maxCpuMillicores,
      isActive: existing.isActive,
    };

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.workspaceEntitlementOverride.update({
        where: { id: overrideId },
        data: {
          ...(body.maxTotalResources !== undefined
            ? { maxTotalResources: body.maxTotalResources === null ? null : Number(body.maxTotalResources) }
            : {}),
          ...(body.maxCount !== undefined
            ? { maxCount: body.maxCount === null ? null : Number(body.maxCount) }
            : {}),
          ...(body.maxStorageMb !== undefined
            ? { maxStorageMb: body.maxStorageMb === null ? null : Number(body.maxStorageMb) }
            : {}),
          ...(body.maxMemoryMb !== undefined
            ? { maxMemoryMb: body.maxMemoryMb === null ? null : Number(body.maxMemoryMb) }
            : {}),
          ...(body.maxCpuMillicores !== undefined
            ? { maxCpuMillicores: body.maxCpuMillicores === null ? null : Number(body.maxCpuMillicores) }
            : {}),
          ...(body.isActive !== undefined ? { isActive: Boolean(body.isActive) } : {}),
        },
      });
      await tx.platformAdminAuditEvent.create({
        data: {
          actorUserId,
          actorRole,
          action: 'admin.entitlement_override.updated',
          targetType: 'workspace',
          targetId: existing.workspaceId,
          reason: String(body.reason).trim(),
          correlationId: randomUUID(),
          metadata: {
            overrideId,
            resourceType: existing.resourceType,
            previousValues,
            newValues: {
              maxTotalResources: row.maxTotalResources,
              maxCount: row.maxCount,
              maxStorageMb: row.maxStorageMb,
              maxMemoryMb: row.maxMemoryMb,
              maxCpuMillicores: row.maxCpuMillicores,
              isActive: row.isActive,
            },
          },
        },
      });
      return row;
    });
    return updated;
  }

  async revokeEntitlementOverride(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    overrideId: string,
    reason: unknown,
  ) {
    if (typeof reason !== 'string' || reason.trim().length < 3) {
      throw new BadRequestException('reason is required');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const existing = await prisma.workspaceEntitlementOverride.findUnique({
      where: { id: overrideId },
    });
    if (!existing) throw new NotFoundException('Entitlement override not found');

    await prisma.$transaction(async (tx) => {
      await tx.workspaceEntitlementOverride.update({
        where: { id: overrideId },
        data: { isActive: false },
      });
      await tx.platformAdminAuditEvent.create({
        data: {
          actorUserId,
          actorRole,
          action: 'admin.entitlement_override.revoked',
          targetType: 'workspace',
          targetId: existing.workspaceId,
          reason: reason.trim(),
          correlationId: randomUUID(),
          metadata: {
            overrideId,
            resourceType: existing.resourceType,
            previousValues: { isActive: existing.isActive },
            newValues: { isActive: false },
          },
        },
      });
    });

    return { revoked: true };
  }

  async listServiceAvailability() {
    const prisma = await this.databaseService.getVerifiedClient();
    return prisma.serviceAvailabilityConfig.findMany({
      orderBy: { resourceType: 'asc' },
    });
  }

  async updateServiceAvailability(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    resourceType: string,
    body: { state?: unknown; message?: unknown; reason?: unknown },
  ) {
    if (!ALL_RESOURCE_TYPES.includes(resourceType as ProvisionableResourceType)) {
      throw new BadRequestException('Invalid resourceType');
    }
    const validStates = ['AVAILABLE', 'MAINTENANCE', 'DISABLED_FOR_NEW_RESOURCES'];
    if (typeof body.state !== 'string' || !validStates.includes(body.state)) {
      throw new BadRequestException('Invalid availability state');
    }
    if (typeof body.reason !== 'string' || body.reason.trim().length < 3) {
      throw new BadRequestException('reason is required');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const updated = await prisma.$transaction(async (tx) => {
      const cfg = await tx.serviceAvailabilityConfig.upsert({
        where: { resourceType: resourceType as ProvisionableResourceType },
        update: {
          state: body.state as 'AVAILABLE' | 'MAINTENANCE' | 'DISABLED_FOR_NEW_RESOURCES',
          message: typeof body.message === 'string' && body.message.trim() ? body.message.trim() : null,
          updatedByUserId: actorUserId,
        },
        create: {
          resourceType: resourceType as ProvisionableResourceType,
          state: body.state as 'AVAILABLE' | 'MAINTENANCE' | 'DISABLED_FOR_NEW_RESOURCES',
          message: typeof body.message === 'string' && body.message.trim() ? body.message.trim() : null,
          updatedByUserId: actorUserId,
        },
      });
      await tx.platformAdminAuditEvent.create({
        data: {
          actorUserId,
          actorRole,
          action: 'admin.service_availability.updated',
          targetType: 'service',
          targetId: resourceType,
          reason: String(body.reason).trim(),
          correlationId: randomUUID(),
          metadata: { state: String(body.state), message: cfg.message },
        },
      });
      return cfg;
    });

    this.healthCache = null;
    return updated;
  }

  async getCapacityOverview() {
    const prisma = await this.databaseService.getVerifiedClient();
    const [configs, allocations, pendingOps, storageAgg, siteAgg, containerObs] = await Promise.all([
      prisma.platformCapacityConfig.findMany({ orderBy: { resourceType: 'asc' } }),
      prisma.resourceAllocation.findMany({ where: { active: true } }),
      prisma.resourceOperation.groupBy({
        by: ['status'],
        where: { status: { in: ['PENDING', 'RUNNING'] } },
        _count: { _all: true },
      }),
      prisma.storageBucket.aggregate({ _sum: { usedBytes: true } }),
      prisma.staticSite.aggregate({ _sum: { retainedBytes: true } }),
      prisma.containerRuntimeObservation.findMany({
        orderBy: { observedAt: 'desc' },
        take: 10,
      }),
    ]);

    const services = configs.map((cfg) => {
      const allocs = allocations.filter((a) => a.resourceType === cfg.resourceType);
      const reservedCount = allocs.reduce((acc, a) => acc + a.count, 0);
      const reservedStorageMb = allocs.reduce((acc, a) => acc + a.storageMb, 0);
      const reservedMemoryMb = allocs.reduce((acc, a) => acc + a.memoryMb, 0);
      const reservedCpuMillicores = allocs.reduce((acc, a) => acc + a.cpuMillicores, 0);

      return {
        resourceType: cfg.resourceType,
        limits: {
          maxGlobalCount: cfg.maxGlobalCount,
          maxGlobalStorageMb: cfg.maxGlobalStorageMb,
          maxGlobalMemoryMb: cfg.maxGlobalMemoryMb,
          maxGlobalCpuMillicores: cfg.maxGlobalCpuMillicores,
        },
        reserved: {
          count: reservedCount,
          storageMb: reservedStorageMb,
          memoryMb: reservedMemoryMb,
          cpuMillicores: reservedCpuMillicores,
        },
        available: {
          count: Math.max(0, cfg.maxGlobalCount - reservedCount),
          storageMb: Math.max(0, cfg.maxGlobalStorageMb - reservedStorageMb),
          memoryMb: Math.max(0, cfg.maxGlobalMemoryMb - reservedMemoryMb),
          cpuMillicores: Math.max(0, cfg.maxGlobalCpuMillicores - reservedCpuMillicores),
        },
        utilizationPct:
          cfg.maxGlobalCount > 0 ? Math.round((reservedCount / cfg.maxGlobalCount) * 100) : 0,
        updatedAt: cfg.updatedAt,
      };
    });

    return {
      observedAt: new Date().toISOString(),
      pendingOperationsCount: pendingOps.reduce((acc, p) => acc + p._count._all, 0),
      observedBytes: {
        objectStorageBytes: Number(storageAgg._sum.usedBytes ?? 0n),
        staticHostingBytes: Number(siteAgg._sum.retainedBytes ?? 0n),
      },
      recentContainerObservations: containerObs.map((o) => ({
        ...o,
        memoryUsageBytes: Number(o.memoryUsageBytes),
        memoryLimitBytes: Number(o.memoryLimitBytes),
      })),
      services,
      note: 'Logical global admission capacity is separated from physical Docker VM/disk telemetry; hard PostgreSQL byte quotas and per-container disk quotas are not enforced.',
    };
  }

  async updateCapacityConfig(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    resourceType: string,
    body: {
      maxGlobalCount?: unknown;
      maxGlobalStorageMb?: unknown;
      maxGlobalMemoryMb?: unknown;
      maxGlobalCpuMillicores?: unknown;
      reason?: unknown;
    },
  ) {
    if (!ALL_RESOURCE_TYPES.includes(resourceType as ProvisionableResourceType)) {
      throw new BadRequestException('Invalid resourceType');
    }
    if (typeof body.reason !== 'string' || body.reason.trim().length < 3) {
      throw new BadRequestException('reason is required');
    }
    const maxGlobalCount = Number(body.maxGlobalCount);
    const maxGlobalStorageMb = Number(body.maxGlobalStorageMb ?? 0);
    const maxGlobalMemoryMb = Number(body.maxGlobalMemoryMb ?? 0);
    const maxGlobalCpuMillicores = Number(body.maxGlobalCpuMillicores ?? 0);
    if (!Number.isInteger(maxGlobalCount) || maxGlobalCount < 0) {
      throw new BadRequestException('maxGlobalCount must be a non-negative integer');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const existing = await prisma.platformCapacityConfig.findUnique({
      where: { resourceType: resourceType as ProvisionableResourceType },
    });
    const physicalMb = Number(process.env.PHYSICAL_MEMORY_MB || '0');
    if (physicalMb > 0 && maxGlobalMemoryMb > physicalMb) {
      throw new BadRequestException(
        `maxGlobalMemoryMb (${maxGlobalMemoryMb} MiB) exceeds configured physical memory ceiling (${physicalMb} MiB)`,
      );
    }
    const previousValues = existing
      ? {
          maxGlobalCount: existing.maxGlobalCount,
          maxGlobalStorageMb: existing.maxGlobalStorageMb,
          maxGlobalMemoryMb: existing.maxGlobalMemoryMb,
          maxGlobalCpuMillicores: existing.maxGlobalCpuMillicores,
        }
      : null;

    const updated = await prisma.$transaction(async (tx) => {
      const cfg = await tx.platformCapacityConfig.upsert({
        where: { resourceType: resourceType as ProvisionableResourceType },
        update: {
          maxGlobalCount,
          maxGlobalStorageMb,
          maxGlobalMemoryMb,
          maxGlobalCpuMillicores,
          updatedByUserId: actorUserId,
        },
        create: {
          resourceType: resourceType as ProvisionableResourceType,
          maxGlobalCount,
          maxGlobalStorageMb,
          maxGlobalMemoryMb,
          maxGlobalCpuMillicores,
          updatedByUserId: actorUserId,
        },
      });
      await tx.platformAdminAuditEvent.create({
        data: {
          actorUserId,
          actorRole,
          action: 'admin.capacity.updated',
          targetType: 'capacity',
          targetId: resourceType,
          reason: String(body.reason).trim(),
          correlationId: randomUUID(),
          metadata: {
            previousValues,
            newValues: {
              maxGlobalCount,
              maxGlobalStorageMb,
              maxGlobalMemoryMb,
              maxGlobalCpuMillicores,
            },
            maxGlobalCount,
            maxGlobalStorageMb,
            maxGlobalMemoryMb,
            maxGlobalCpuMillicores,
          },
        },
      });
      return cfg;
    });

    return updated;
  }

  private async probeTcp(host: string, port: number, timeoutMs = 1500): Promise<{ ok: boolean; latencyMs: number }> {
    const start = Date.now();
    return new Promise((resolve) => {
      const sock = net.createConnection({ host, port });
      const timer = setTimeout(() => {
        sock.destroy();
        resolve({ ok: false, latencyMs: Date.now() - start });
      }, timeoutMs);
      sock.on('connect', () => {
        clearTimeout(timer);
        sock.end();
        resolve({ ok: true, latencyMs: Date.now() - start });
      });
      sock.on('error', () => {
        clearTimeout(timer);
        resolve({ ok: false, latencyMs: Date.now() - start });
      });
    });
  }

  private async probeHttp(url: string, timeoutMs = 1500): Promise<{ ok: boolean; latencyMs: number; status: number }> {
    const start = Date.now();
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ac.signal });
      clearTimeout(timer);
      return { ok: res.status >= 200 && res.status < 500, latencyMs: Date.now() - start, status: res.status };
    } catch {
      clearTimeout(timer);
      return { ok: false, latencyMs: Date.now() - start, status: 0 };
    }
  }

  async getServiceHealth(): Promise<{ observedAt: string; items: ServiceHealthItem[] }> {
    if (this.healthCache && this.healthCache.expiresAt > Date.now()) {
      return {
        observedAt: this.healthCache.items[0]?.observedAt ?? new Date().toISOString(),
        items: this.healthCache.items,
      };
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const availRows = await prisma.serviceAvailabilityConfig.findMany();
    const availMap = new Map(availRows.map((a) => [a.resourceType, a.state]));
    const now = new Date().toISOString();

    const [pgOk, valkey, seaweed, custPg, keycloak, caddy, coredns, traefik, agent, buildAgent, telemetryLast, openIncidents, pendingOps] =
      await Promise.all([
        prisma.$queryRaw`SELECT 1`
          .then(() => ({ ok: true, latencyMs: 1 }))
          .catch(() => ({ ok: false, latencyMs: 0 })),
        this.probeTcp('127.0.0.1', 6379),
        this.probeTcp('127.0.0.1', Number(process.env.SEAWEEDFS_S3_PORT || '8333')),
        this.probeTcp('127.0.0.1', Number(process.env.CUSTOMER_POSTGRES_PORT || '5433')),
        this.probeHttp('http://127.0.0.1:8080/realms/master'),
        this.probeTcp('127.0.0.1', Number(process.env.STATIC_HOSTING_HTTP_PORT || '8088')),
        this.probeTcp('127.0.0.1', Number(process.env.STATIC_HOSTING_DNS_PORT || '15353')),
        this.probeHttp(`http://127.0.0.1:${process.env.CONTAINER_HOSTING_HTTP_PORT || '8090'}/ping`),
        this.probeHttp(`${(process.env.RUNTIME_AGENT_URL || 'http://127.0.0.1:4010').replace(/\/+$/, '')}/v1/health`),
        this.probeHttp(`${(process.env.BUILD_AGENT_URL || 'http://127.0.0.1:4020').replace(/\/+$/, '')}/v1/health`),
        prisma.telemetryWorkspaceConfig.findFirst({ orderBy: { lastCollectionAt: 'desc' } }),
        prisma.alertIncident.count({ where: { status: { in: ['OPEN', 'ACKNOWLEDGED'] } } }),
        prisma.resourceOperation.count({ where: { status: { in: ['PENDING', 'RUNNING'] } } }),
      ]);

    const mapStatus = (
      ok: boolean,
      rType?: ProvisionableResourceType,
    ): ServiceHealthItem['status'] => {
      if (rType && availMap.get(rType) === 'MAINTENANCE') return 'MAINTENANCE';
      return ok ? 'HEALTHY' : 'UNAVAILABLE';
    };

    const telemetryFresh = Boolean(
      telemetryLast?.lastCollectionAt &&
        Date.now() - telemetryLast.lastCollectionAt.getTime() < 5 * 60 * 1000,
    );

    const items: ServiceHealthItem[] = [
      { key: 'api', name: 'NestJS Control-Plane API', status: 'HEALTHY', latencyMs: 1, detail: 'Responding', observedAt: now },
      { key: 'postgres', name: 'Platform PostgreSQL', status: pgOk.ok ? 'HEALTHY' : 'UNAVAILABLE', latencyMs: pgOk.latencyMs, detail: pgOk.ok ? 'SELECT 1 ok' : 'Unreachable', observedAt: now },
      { key: 'valkey', name: 'Valkey (Redis/BullMQ)', status: valkey.ok ? 'HEALTHY' : 'UNAVAILABLE', latencyMs: valkey.latencyMs, detail: valkey.ok ? 'TCP 6379 open' : 'Unreachable', observedAt: now },
      { key: 'worker', name: 'Provisioning Worker', status: valkey.ok ? 'HEALTHY' : 'DEGRADED', latencyMs: valkey.latencyMs, detail: `Queue transport ok; backlog=${pendingOps}`, observedAt: now },
      { key: 'seaweedfs', name: 'SeaweedFS Object Storage', status: mapStatus(seaweed.ok, 'OBJECT_STORAGE'), latencyMs: seaweed.latencyMs, detail: seaweed.ok ? 'S3 endpoint reachable' : 'Unreachable', observedAt: now },
      { key: 'customer-postgres', name: 'Customer PostgreSQL DBaaS', status: mapStatus(custPg.ok, 'POSTGRESQL'), latencyMs: custPg.latencyMs, detail: custPg.ok ? 'TCP 5433 open' : 'Unreachable', observedAt: now },
      { key: 'keycloak', name: 'Keycloak App Auth', status: mapStatus(keycloak.ok, 'APP_AUTH'), latencyMs: keycloak.latencyMs, detail: keycloak.ok ? `HTTP ${keycloak.status}` : 'Unreachable', observedAt: now },
      { key: 'caddy', name: 'Caddy Static Edge', status: mapStatus(caddy.ok, 'STATIC_SITE'), latencyMs: caddy.latencyMs, detail: caddy.ok ? 'HTTP edge reachable' : 'Unreachable', observedAt: now },
      { key: 'coredns', name: 'CoreDNS Local Zone', status: coredns.ok ? 'HEALTHY' : 'UNAVAILABLE', latencyMs: coredns.latencyMs, detail: coredns.ok ? 'Port 15353 open' : 'Unreachable', observedAt: now },
      { key: 'traefik', name: 'Traefik App Ingress', status: mapStatus(traefik.ok, 'CONTAINER_APP'), latencyMs: traefik.latencyMs, detail: traefik.ok ? `HTTP ${traefik.status}` : 'Unreachable', observedAt: now },
      { key: 'runtime-agent', name: 'Restricted Runtime Agent', status: agent.ok ? 'HEALTHY' : 'UNAVAILABLE', latencyMs: agent.latencyMs, detail: agent.ok ? `HTTP ${agent.status}` : 'Unreachable', observedAt: now },
      { key: 'build-agent', name: 'Trusted Build Agent', status: buildAgent.ok ? 'HEALTHY' : 'UNAVAILABLE', latencyMs: buildAgent.latencyMs, detail: buildAgent.ok ? `HTTP ${buildAgent.status}` : 'Unreachable', observedAt: now },
      { key: 'telemetry-collector', name: 'Bounded Postgres Telemetry', status: telemetryFresh ? 'HEALTHY' : 'DEGRADED', latencyMs: 1, detail: telemetryLast?.lastCollectionAt ? `Last sweep ${telemetryLast.lastCollectionAt.toISOString()}` : 'Awaiting first sweep', observedAt: now },
      { key: 'alert-evaluator', name: 'Alert Rule Evaluator', status: 'HEALTHY', latencyMs: 1, detail: `Open/Ack incidents: ${openIncidents}`, observedAt: now },
    ];

    this.healthCache = { expiresAt: Date.now() + 10_000, items };
    return { observedAt: now, items };
  }

  async listOperations(filters: {
    resourceType?: string;
    workspaceId?: string;
    status?: string;
    type?: string;
    page?: number;
    pageSize?: number;
  }) {
    const prisma = await this.databaseService.getVerifiedClient();
    const take = Math.min(50, Math.max(1, filters.pageSize ?? 20));
    const skip = (Math.max(1, filters.page ?? 1) - 1) * take;
    const where: Record<string, unknown> = {};
    if (filters.workspaceId) where.workspaceId = filters.workspaceId;
    if (filters.status) where.status = filters.status;
    if (filters.type) where.type = filters.type;
    if (filters.resourceType) where.resource = { type: filters.resourceType };

    const [total, items] = await Promise.all([
      prisma.resourceOperation.count({ where }),
      prisma.resourceOperation.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        include: {
          workspace: { select: { id: true, name: true, slug: true } },
          resource: { select: { id: true, name: true, type: true, status: true, provider: true } },
        },
      }),
    ]);

    return { total, page: Math.max(1, filters.page ?? 1), pageSize: take, items };
  }

  async retryOperation(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    operationId: string,
    reason: unknown,
  ) {
    if (typeof reason !== 'string' || reason.trim().length < 3) {
      throw new BadRequestException('reason is required to retry an operation');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const op = await prisma.resourceOperation.findUnique({
      where: { id: operationId },
      include: { resource: true },
    });
    if (!op) throw new NotFoundException('Operation not found');
    if (op.status !== 'FAILED') {
      throw new ConflictException(`Only FAILED operations can be retried (current: ${op.status})`);
    }
    if (op.resource.status === 'DELETED') {
      throw new ConflictException('Cannot retry operation on a DELETED resource');
    }

    const isDelete = op.type === 'DEPROVISION' || op.type === 'RETRY_DEPROVISION';
    const nextOpType = isDelete ? 'RETRY_DEPROVISION' : 'RETRY_PROVISION';
    const nextResStatus = isDelete ? 'DELETING' : 'PROVISIONING';

    const createdOp = await prisma.$transaction(async (tx) => {
      const activeDup = await tx.resourceOperation.findFirst({
        where: { resourceId: op.resourceId, status: { in: ['PENDING', 'RUNNING'] } },
      });
      if (activeDup) {
        throw new ConflictException('Another operation is already in progress for this resource');
      }

      await tx.resource.update({
        where: { id: op.resourceId },
        data: { status: nextResStatus, errorCode: null, errorMessage: null },
      });

      const newOp = await tx.resourceOperation.create({
        data: {
          workspaceId: op.workspaceId,
          resourceId: op.resourceId,
          type: nextOpType,
          status: 'PENDING',
          requestedByUserId: actorUserId,
          maxAttempts: 5,
        },
      });

      const jobPayload: ResourceOperationJobPayload = {
        operationId: newOp.id,
        resourceId: op.resourceId,
        workspaceId: op.workspaceId,
        operationType: nextOpType,
      };

      await tx.outboxEvent.create({
        data: {
          workspaceId: op.workspaceId,
          aggregateType: 'resource_operation',
          aggregateId: newOp.id,
          eventType: isDelete
            ? OUTBOX_EVENT_TYPES.DEPROVISION_REQUESTED
            : OUTBOX_EVENT_TYPES.PROVISION_REQUESTED,
          payload: jobPayload as never,
          status: 'PENDING',
        },
      });

      await tx.platformAdminAuditEvent.create({
        data: {
          actorUserId,
          actorRole,
          action: 'admin.operation.retried',
          targetType: 'resource_operation',
          targetId: newOp.id,
          reason: String(reason).trim(),
          correlationId: randomUUID(),
          metadata: { previousOperationId: op.id, resourceId: op.resourceId, type: nextOpType },
        },
      });

      return newOp;
    });

    await this.queueProducer
      .enqueueOperation({
        operationId: createdOp.id,
        resourceId: op.resourceId,
        workspaceId: op.workspaceId,
        operationType: nextOpType,
      })
      .catch(() => undefined);

    return createdOp;
  }

  async listAdminMembers() {
    const prisma = await this.databaseService.getVerifiedClient();
    return prisma.platformAdminMember.findMany({
      orderBy: { createdAt: 'asc' },
      include: { user: { select: { id: true, name: true, email: true, emailVerified: true } } },
    });
  }

  async grantAdminRole(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    body: { email?: unknown; role?: unknown; reason?: unknown },
  ) {
    if (actorRole !== 'PLATFORM_OWNER') {
      throw new ForbiddenException('Only PLATFORM_OWNER can manage platform administrator roles');
    }
    if (typeof body.email !== 'string' || !body.email.trim()) {
      throw new BadRequestException('email is required');
    }
    const validRoles: PlatformAdminRoleType[] = [
      'PLATFORM_OWNER',
      'PLATFORM_ADMIN',
      'PLATFORM_OPERATOR',
      'PLATFORM_AUDITOR',
    ];
    if (typeof body.role !== 'string' || !validRoles.includes(body.role as PlatformAdminRoleType)) {
      throw new BadRequestException('Invalid platform admin role');
    }
    if (typeof body.reason !== 'string' || body.reason.trim().length < 3) {
      throw new BadRequestException('reason is required');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const user = await prisma.user.findUnique({
      where: { email: body.email.trim().toLowerCase() },
    });
    if (!user) throw new NotFoundException('User not found');
    if (!user.emailVerified) {
      throw new BadRequestException('User must have a verified email to hold platform admin role');
    }

    const member = await prisma.$transaction(async (tx) => {
      const upserted = await tx.platformAdminMember.upsert({
        where: { userId: user.id },
        update: {
          role: body.role as PlatformAdminRoleType,
          isActive: true,
          grantedByUserId: actorUserId,
          note: String(body.reason).trim(),
        },
        create: {
          userId: user.id,
          role: body.role as PlatformAdminRoleType,
          isActive: true,
          grantedByUserId: actorUserId,
          note: String(body.reason).trim(),
        },
      });
      await tx.platformAdminAuditEvent.create({
        data: {
          actorUserId,
          actorRole,
          action: 'admin.role.granted',
          targetType: 'platform_admin_member',
          targetId: upserted.id,
          reason: String(body.reason).trim(),
          correlationId: randomUUID(),
          metadata: { targetEmail: user.email, role: String(body.role) },
        },
      });
      return upserted;
    });

    return member;
  }

  async revokeAdminRole(
    actorUserId: string,
    actorRole: PlatformAdminRoleType,
    memberId: string,
    reason: unknown,
  ) {
    if (actorRole !== 'PLATFORM_OWNER') {
      throw new ForbiddenException('Only PLATFORM_OWNER can revoke platform administrator roles');
    }
    if (typeof reason !== 'string' || reason.trim().length < 3) {
      throw new BadRequestException('reason is required');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const target = await prisma.platformAdminMember.findUnique({ where: { id: memberId } });
    if (!target) throw new NotFoundException('Admin member not found');

    if (target.role === 'PLATFORM_OWNER' && target.isActive) {
      const activeOwners = await prisma.platformAdminMember.count({
        where: { role: 'PLATFORM_OWNER', isActive: true },
      });
      if (activeOwners <= 1) {
        throw new ConflictException('Cannot revoke the last active PLATFORM_OWNER');
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.platformAdminMember.update({
        where: { id: memberId },
        data: { isActive: false },
      });
      await tx.platformAdminAuditEvent.create({
        data: {
          actorUserId,
          actorRole,
          action: 'admin.role.revoked',
          targetType: 'platform_admin_member',
          targetId: memberId,
          reason: reason.trim(),
          correlationId: randomUUID(),
          metadata: { targetUserId: target.userId, previousRole: target.role },
        },
      });
    });

    return { revoked: true };
  }

  async listAuditEvents(filters: { action?: string; targetType?: string; page?: number; pageSize?: number }) {
    const prisma = await this.databaseService.getVerifiedClient();
    const take = Math.min(50, Math.max(1, filters.pageSize ?? 25));
    const skip = (Math.max(1, filters.page ?? 1) - 1) * take;
    const where: Record<string, unknown> = {};
    if (filters.action) where.action = { contains: filters.action, mode: 'insensitive' };
    if (filters.targetType) where.targetType = filters.targetType;

    const [total, items] = await Promise.all([
      prisma.platformAdminAuditEvent.count({ where }),
      prisma.platformAdminAuditEvent.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        include: { actor: { select: { id: true, name: true, email: true } } },
      }),
    ]);

    return { total, page: Math.max(1, filters.page ?? 1), pageSize: take, items };
  }
}
