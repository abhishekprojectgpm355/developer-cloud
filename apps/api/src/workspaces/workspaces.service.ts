import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { AuditService } from './audit.service';
import { WorkspaceAuthzService } from './workspace-authz.service';
import {
  isUniqueConstraintError,
  normalizeAndValidateSlug,
  validateLifecycleStatus,
  validateOptionalDescription,
  validateOptionalName,
  validateRequiredName,
} from './workspace-validation';

@Injectable()
export class WorkspacesService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authz: WorkspaceAuthzService,
    private readonly audit: AuditService,
  ) {}

  async listWorkspaces(userId: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const memberships = await prisma.workspaceMember.findMany({
      where: { userId },
      include: {
        workspace: {
          include: {
            _count: {
              select: { projects: true, members: true },
            },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    return memberships.map((m) => ({
      id: m.workspace.id,
      name: m.workspace.name,
      slug: m.workspace.slug,
      status: m.workspace.status,
      role: m.role,
      projectCount: m.workspace._count.projects,
      memberCount: m.workspace._count.members,
      createdAt: m.workspace.createdAt,
      updatedAt: m.workspace.updatedAt,
    }));
  }

  async createWorkspace(userId: string, body: { name?: unknown; slug?: unknown }) {
    const name = validateRequiredName(body?.name, 'Workspace name');
    const slug = normalizeAndValidateSlug(body?.slug, name, 'Workspace');
    const prisma = await this.databaseService.getVerifiedClient();

    try {
      const created = await prisma.$transaction(async (tx) => {
        const workspace = await tx.workspace.create({
          data: { name, slug, status: 'ACTIVE' },
        });
        const member = await tx.workspaceMember.create({
          data: {
            workspaceId: workspace.id,
            userId,
            role: 'OWNER',
          },
        });
        await this.audit.record(tx, {
          workspaceId: workspace.id,
          actorUserId: userId,
          action: 'workspace.created',
          targetType: 'workspace',
          targetId: workspace.id,
          metadata: { slug: workspace.slug },
        });
        return { workspace, member };
      });

      return {
        id: created.workspace.id,
        name: created.workspace.name,
        slug: created.workspace.slug,
        status: created.workspace.status,
        role: created.member.role,
        projectCount: 0,
        memberCount: 1,
        createdAt: created.workspace.createdAt,
        updatedAt: created.workspace.updatedAt,
      };
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new ConflictException('A workspace with this slug already exists.');
      }
      throw err;
    }
  }

  async getWorkspace(userId: string, workspaceId: string) {
    const membership = await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const counts = await prisma.workspace.findUnique({
      where: { id: workspaceId },
      select: {
        _count: {
          select: { projects: true, members: true },
        },
      },
    });
    return {
      id: membership.workspace.id,
      name: membership.workspace.name,
      slug: membership.workspace.slug,
      status: membership.workspace.status,
      role: membership.role,
      projectCount: counts?._count.projects ?? 0,
      memberCount: counts?._count.members ?? 1,
      createdAt: membership.workspace.createdAt,
      updatedAt: membership.workspace.updatedAt,
    };
  }

  async updateWorkspace(userId: string, workspaceId: string, body: { name?: unknown; status?: unknown }) {
    const membership = await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const name = validateOptionalName(body?.name, 'Workspace name');
    const status = validateLifecycleStatus(body?.status);

    if (status !== undefined && membership.role !== 'OWNER') {
      throw new ForbiddenException('Only workspace OWNER may change workspace lifecycle status.');
    }
    if (name === undefined && status === undefined) {
      throw new BadRequestException('No permitted fields provided for update.');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const updated = await prisma.$transaction(async (tx) => {
      const ws = await tx.workspace.update({
        where: { id: workspaceId },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(status !== undefined ? { status } : {}),
        },
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'workspace.updated',
        targetType: 'workspace',
        targetId: workspaceId,
        metadata: { ...(status !== undefined ? { status } : {}) },
      });
      return ws;
    });

    return {
      id: updated.id,
      name: updated.name,
      slug: updated.slug,
      status: updated.status,
      role: membership.role,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
    };
  }

  async listProjects(userId: string, workspaceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const projects = await prisma.project.findMany({
      where: { workspaceId },
      include: {
        _count: { select: { environments: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    return projects.map((p) => ({
      id: p.id,
      workspaceId: p.workspaceId,
      name: p.name,
      slug: p.slug,
      description: p.description,
      status: p.status,
      environmentCount: p._count.environments,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    }));
  }

  async createProject(userId: string, workspaceId: string, body: { name?: unknown; slug?: unknown; description?: unknown }) {
    const membership = await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    if (membership.workspace.status !== 'ACTIVE') {
      throw new ForbiddenException('Cannot create projects in an archived workspace.');
    }
    const name = validateRequiredName(body?.name, 'Project name');
    const slug = normalizeAndValidateSlug(body?.slug, name, 'Project');
    const description = validateOptionalDescription(body?.description) ?? null;

    const prisma = await this.databaseService.getVerifiedClient();
    try {
      const created = await prisma.$transaction(async (tx) => {
        const project = await tx.project.create({
          data: {
            workspaceId,
            name,
            slug,
            description,
            status: 'ACTIVE',
          },
        });
        const defaultEnv = await tx.environment.create({
          data: {
            workspaceId,
            projectId: project.id,
            name: 'Development',
            slug: 'development',
            description: 'Default development environment',
            status: 'ACTIVE',
          },
        });
        await this.audit.record(tx, {
          workspaceId,
          actorUserId: userId,
          action: 'project.created',
          targetType: 'project',
          targetId: project.id,
          metadata: { slug: project.slug },
        });
        return { project, defaultEnv };
      });

      return {
        id: created.project.id,
        workspaceId: created.project.workspaceId,
        name: created.project.name,
        slug: created.project.slug,
        description: created.project.description,
        status: created.project.status,
        environmentCount: 1,
        defaultEnvironment: created.defaultEnv,
        createdAt: created.project.createdAt,
        updatedAt: created.project.updatedAt,
      };
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new ConflictException('A project with this slug already exists in this workspace.');
      }
      throw err;
    }
  }

  async getProject(userId: string, workspaceId: string, projectId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const project = await this.authz.requireProject(workspaceId, projectId);
    const prisma = await this.databaseService.getVerifiedClient();
    const environments = await prisma.environment.findMany({
      where: { workspaceId, projectId },
      orderBy: { createdAt: 'asc' },
    });

    return {
      ...project,
      environmentCount: environments.length,
      environments,
    };
  }

  async updateProject(
    userId: string,
    workspaceId: string,
    projectId: string,
    body: { name?: unknown; description?: unknown; status?: unknown },
  ) {
    const membership = await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    await this.authz.requireProject(workspaceId, projectId);

    const name = validateOptionalName(body?.name, 'Project name');
    const description = validateOptionalDescription(body?.description);
    const status = validateLifecycleStatus(body?.status);

    if (status !== undefined && membership.role !== 'OWNER' && membership.role !== 'ADMIN') {
      throw new ForbiddenException('Only OWNER or ADMIN may change project lifecycle status.');
    }
    if (name === undefined && description === undefined && status === undefined) {
      throw new BadRequestException('No permitted fields provided for update.');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    return prisma.$transaction(async (tx) => {
      const updated = await tx.project.update({
        where: { workspaceId_id: { workspaceId, id: projectId } },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(description !== undefined ? { description } : {}),
          ...(status !== undefined ? { status } : {}),
        },
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'project.updated',
        targetType: 'project',
        targetId: projectId,
      });
      return updated;
    });
  }

  async archiveProject(userId: string, workspaceId: string, projectId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    await this.authz.requireProject(workspaceId, projectId);
    const prisma = await this.databaseService.getVerifiedClient();
    return prisma.$transaction(async (tx) => {
      const unresolvedCount = await tx.resource.count({
        where: { workspaceId, projectId, status: { not: 'DELETED' } },
      });
      if (unresolvedCount > 0) {
        throw new ConflictException(
          'Cannot archive project while active or unresolved resources exist',
        );
      }
      const archived = await tx.project.update({
        where: { workspaceId_id: { workspaceId, id: projectId } },
        data: { status: 'ARCHIVED' },
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'project.archived',
        targetType: 'project',
        targetId: projectId,
      });
      return archived;
    });
  }

  async listEnvironments(userId: string, workspaceId: string, projectId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    await this.authz.requireProject(workspaceId, projectId);
    const prisma = await this.databaseService.getVerifiedClient();
    return prisma.environment.findMany({
      where: { workspaceId, projectId },
      orderBy: { createdAt: 'asc' },
    });
  }

  async createEnvironment(
    userId: string,
    workspaceId: string,
    projectId: string,
    body: { name?: unknown; slug?: unknown; description?: unknown },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const project = await this.authz.requireProject(workspaceId, projectId);
    if (project.status !== 'ACTIVE') {
      throw new ForbiddenException('Cannot create environments in an archived project.');
    }

    const name = validateRequiredName(body?.name, 'Environment name');
    const slug = normalizeAndValidateSlug(body?.slug, name, 'Environment');
    const description = validateOptionalDescription(body?.description) ?? null;

    const prisma = await this.databaseService.getVerifiedClient();
    try {
      return await prisma.$transaction(async (tx) => {
        const created = await tx.environment.create({
          data: {
            workspaceId,
            projectId,
            name,
            slug,
            description,
            status: 'ACTIVE',
          },
        });
        await this.audit.record(tx, {
          workspaceId,
          actorUserId: userId,
          action: 'environment.created',
          targetType: 'environment',
          targetId: created.id,
          metadata: { projectId, slug: created.slug },
        });
        return created;
      });
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new ConflictException('An environment with this slug already exists in this project.');
      }
      throw err;
    }
  }

  async getEnvironment(userId: string, workspaceId: string, projectId: string, environmentId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    return this.authz.requireEnvironment(workspaceId, projectId, environmentId);
  }

  async updateEnvironment(
    userId: string,
    workspaceId: string,
    projectId: string,
    environmentId: string,
    body: { name?: unknown; description?: unknown; status?: unknown },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    await this.authz.requireEnvironment(workspaceId, projectId, environmentId);

    const name = validateOptionalName(body?.name, 'Environment name');
    const description = validateOptionalDescription(body?.description);
    const status = validateLifecycleStatus(body?.status);

    if (name === undefined && description === undefined && status === undefined) {
      throw new BadRequestException('No permitted fields provided for update.');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    return prisma.$transaction(async (tx) => {
      const updated = await tx.environment.update({
        where: { id: environmentId },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(description !== undefined ? { description } : {}),
          ...(status !== undefined ? { status } : {}),
        },
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'environment.updated',
        targetType: 'environment',
        targetId: environmentId,
      });
      return updated;
    });
  }

  async archiveEnvironment(userId: string, workspaceId: string, projectId: string, environmentId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    await this.authz.requireEnvironment(workspaceId, projectId, environmentId);
    const prisma = await this.databaseService.getVerifiedClient();
    return prisma.$transaction(async (tx) => {
      const unresolvedCount = await tx.resource.count({
        where: { workspaceId, projectId, environmentId, status: { not: 'DELETED' } },
      });
      if (unresolvedCount > 0) {
        throw new ConflictException(
          'Cannot archive environment while active or unresolved resources exist',
        );
      }
      const archived = await tx.environment.update({
        where: { id: environmentId },
        data: { status: 'ARCHIVED' },
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'environment.archived',
        targetType: 'environment',
        targetId: environmentId,
      });
      return archived;
    });
  }

  async searchWorkspace(userId: string, workspaceId: string, rawQuery: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const q = (rawQuery ?? '').trim().slice(0, 80);
    if (!q) {
      return { query: '', results: [] };
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const [apps, projects, resources, repos, pipelines] = await Promise.all([
      prisma.application.findMany({
        where: { workspaceId, archivedAt: null, OR: [{ name: { contains: q, mode: 'insensitive' } }, { slug: { contains: q, mode: 'insensitive' } }] },
        select: { id: true, name: true, slug: true, status: true },
        take: 5,
      }),
      prisma.project.findMany({
        where: { workspaceId, status: 'ACTIVE', OR: [{ name: { contains: q, mode: 'insensitive' } }, { slug: { contains: q, mode: 'insensitive' } }] },
        select: { id: true, name: true, slug: true },
        take: 5,
      }),
      prisma.resource.findMany({
        where: { workspaceId, isSimulation: false, status: { not: 'DELETED' }, name: { contains: q, mode: 'insensitive' } },
        select: { id: true, name: true, type: true, status: true },
        take: 8,
      }),
      prisma.repository.findMany({
        where: { workspaceId, OR: [{ name: { contains: q, mode: 'insensitive' } }, { slug: { contains: q, mode: 'insensitive' } }] },
        select: { id: true, name: true, slug: true },
        take: 5,
      }),
      prisma.pipelineDefinition.findMany({
        where: { workspaceId, name: { contains: q, mode: 'insensitive' } },
        select: { id: true, name: true, runnerType: true },
        take: 5,
      }),
    ]);

    const resourceHref = (r: { id: string; type: string }) => {
      if (r.type === 'POSTGRESQL') return `/dashboard/databases`;
      if (r.type === 'OBJECT_STORAGE') return `/dashboard/storage`;
      if (r.type === 'APP_AUTH') return `/dashboard/auth`;
      if (r.type === 'STATIC_SITE') return `/dashboard/static-hosting`;
      if (r.type === 'CONTAINER_APP') return `/dashboard/containers`;
      if (r.type === 'CACHE_INSTANCE') return `/dashboard/cache`;
      if (r.type === 'MESSAGE_QUEUE') return `/dashboard/queues`;
      if (r.type === 'SCHEDULED_JOB') return `/dashboard/schedules`;
      return `/dashboard/resources/${r.id}`;
    };

    const results = [
      ...apps.map((a) => ({ category: 'Application', id: a.id, title: a.name, subtitle: a.slug, href: `/dashboard/applications/${a.id}` })),
      ...projects.map((p) => ({ category: 'Project', id: p.id, title: p.name, subtitle: p.slug, href: `/dashboard/projects/${p.id}` })),
      ...resources.map((r) => ({ category: r.type, id: r.id, title: r.name, subtitle: r.status, href: resourceHref(r) })),
      ...repos.map((r) => ({ category: 'Repository', id: r.id, title: r.name, subtitle: r.slug, href: `/dashboard/repositories/${r.id}` })),
      ...pipelines.map((p) => ({ category: 'Pipeline', id: p.id, title: p.name, subtitle: p.runnerType, href: `/dashboard/pipelines/${p.id}` })),
    ];

    return { query: q, results };
  }

  async getWorkspaceOverview(userId: string, workspaceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();

    const [
      appCount,
      projectCount,
      resources,
      openIncidentsCount,
      failedOps,
      staticReadyCount,
      containerRunningCount,
      recentAudit,
      telemetryConfig,
      pipelineCount,
    ] = await Promise.all([
      prisma.application.count({ where: { workspaceId, archivedAt: null } }),
      prisma.project.count({ where: { workspaceId, status: 'ACTIVE' } }),
      prisma.resource.findMany({
        where: { workspaceId, isSimulation: false, status: { not: 'DELETED' } },
        select: { id: true, type: true, status: true },
      }),
      prisma.alertIncident.count({ where: { workspaceId, status: { in: ['OPEN', 'ACKNOWLEDGED'] } } }),
      prisma.resourceOperation.findMany({
        where: { workspaceId, status: 'FAILED' },
        orderBy: { updatedAt: 'desc' },
        take: 5,
        select: { id: true, type: true, resourceId: true, errorCode: true, errorMessage: true, updatedAt: true },
      }),
      prisma.staticSite.count({ where: { workspaceId, activeDeploymentId: { not: null } } }),
      prisma.containerDeployment.count({ where: { workspaceId, status: 'READY' } }),
      prisma.auditEvent.findMany({
        where: { workspaceId },
        orderBy: { createdAt: 'desc' },
        take: 8,
        select: { id: true, action: true, targetType: true, targetId: true, createdAt: true },
      }),
      prisma.telemetryWorkspaceConfig.findUnique({ where: { workspaceId } }),
      prisma.pipelineDefinition.count({ where: { workspaceId } }),
    ]);

    const resourcesByType: Record<string, number> = {};
    for (const r of resources) {
      resourcesByType[r.type] = (resourcesByType[r.type] ?? 0) + 1;
    }

    const intervalSec = telemetryConfig?.samplingIntervalSec ?? 60;
    const staleCutoff = new Date(Date.now() - intervalSec * 3 * 1000);
    const healthSamples = await prisma.resourceHealthSample.findMany({
      where: { workspaceId, resourceId: { in: resources.map((r) => r.id) } },
      orderBy: { checkedAt: 'desc' },
      take: Math.max(50, resources.length * 2),
    });
    const latestHealth = new Map<string, (typeof healthSamples)[number]>();
    for (const hs of healthSamples) {
      if (!latestHealth.has(hs.resourceId)) latestHealth.set(hs.resourceId, hs);
    }

    const healthCounts = { HEALTHY: 0, DEGRADED: 0, UNHEALTHY: 0, STOPPED: 0, STALE: 0, UNAVAILABLE: 0 };
    for (const r of resources) {
      const hs = latestHealth.get(r.id);
      if (!hs) healthCounts.UNAVAILABLE += 1;
      else if (hs.checkedAt < staleCutoff) healthCounts.STALE += 1;
      else healthCounts[hs.state] = (healthCounts[hs.state] ?? 0) + 1;
    }

    return {
      applicationCount: appCount,
      projectCount,
      totalResources: resources.length,
      resourcesByType,
      healthCounts,
      activeDeploymentsCount: staticReadyCount + containerRunningCount,
      openIncidentsCount,
      recentFailedOperations: failedOps,
      recentActivity: recentAudit,
      lastTelemetryAt: telemetryConfig?.lastCollectionAt?.toISOString() ?? null,
      onboarding: {
        hasProject: projectCount > 0,
        hasApplication: appCount > 0,
        hasResource: resources.length > 0,
        hasDeployment: staticReadyCount + containerRunningCount > 0,
        hasPipeline: pipelineCount > 0,
      },
    };
  }
}
