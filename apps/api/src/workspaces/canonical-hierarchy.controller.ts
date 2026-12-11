import { getStaticSiteLiveUrls } from '@cloud/provisioning';
import {
  Controller,
  Get,
  NotFoundException,
  Param,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard';
import { DatabaseService } from '../database/database.service';
import { WorkspaceAuthzService } from './workspace-authz.service';

@Controller('workspaces/:workspaceId/projects/:projectId/environments/:environmentId')
@UseGuards(AuthGuard)
export class CanonicalHierarchyController {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authz: WorkspaceAuthzService,
  ) {}

  private async resolveScope(
    userId: string,
    workspaceRef: string,
    projectRef: string,
    environmentRef: string,
  ) {
    const prisma = await this.databaseService.getVerifiedClient();
    const workspace = await prisma.workspace.findFirst({
      where: { OR: [{ id: workspaceRef }, { slug: workspaceRef }] },
      select: { id: true, name: true, slug: true, status: true },
    });
    if (!workspace) throw new NotFoundException('Workspace not found.');

    await this.authz.requireMembership(userId, workspace.id, [
      'OWNER',
      'ADMIN',
      'DEVELOPER',
      'VIEWER',
    ]);

    const project = await prisma.project.findFirst({
      where: {
        workspaceId: workspace.id,
        OR: [{ id: projectRef }, { slug: projectRef }],
      },
      select: { id: true, name: true, slug: true, workspaceId: true },
    });
    if (!project) throw new NotFoundException('Project not found in workspace.');

    const environment = await prisma.environment.findFirst({
      where: {
        workspaceId: workspace.id,
        projectId: project.id,
        OR: [{ id: environmentRef }, { slug: environmentRef }],
      },
      select: { id: true, name: true, slug: true, projectId: true, workspaceId: true },
    });
    if (!environment) {
      throw new NotFoundException('Environment not found in project.');
    }

    return { prisma, workspace, project, environment };
  }

  @Get('overview')
  async getEnvironmentOverview(
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Param('environmentId') environmentId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const { prisma, workspace, project, environment } = await this.resolveScope(
      req.authSession!.user.id,
      workspaceId,
      projectId,
      environmentId,
    );

    const [resources, secrets] = await Promise.all([prisma.resource.findMany({
      where: {
        workspaceId: workspace.id,
        projectId: project.id,
        environmentId: environment.id,
        status: { not: 'DELETED' },
      },
      orderBy: [{ type: 'asc' }, { createdAt: 'desc' }],
      select: {
        id: true,
        type: true,
        isSimulation: true,
        containerApplication: { select: { workloadType: true } },
        name: true,
        slug: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    }), prisma.secret.findMany({
      where: { workspaceId: workspace.id, projectId: project.id, environmentId: environment.id },
      select: { id: true, name: true, status: true, createdAt: true, updatedAt: true },
      orderBy: { name: 'asc' },
    })]);

    return {
      workspace,
      project,
      environment,
      resources: resources.map(({ containerApplication, ...resource }) => ({
        ...resource,
        workloadType: containerApplication?.workloadType,
      })),
      secrets,
    };
  }

  @Get('resources')
  async listResources(
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Param('environmentId') environmentId: string,
    @Req() req: AuthenticatedRequest,
    @Query('type') type?: string,
    @Query('limit') limitRaw?: string,
  ) {
    const { prisma, workspace, project, environment } = await this.resolveScope(
      req.authSession!.user.id,
      workspaceId,
      projectId,
      environmentId,
    );
    const limit = Math.min(100, Math.max(1, Number(limitRaw ?? 50) || 50));
    const resources = await prisma.resource.findMany({
      where: {
        workspaceId: workspace.id,
        projectId: project.id,
        environmentId: environment.id,
        status: { not: 'DELETED' },
        ...(type ? { type: type.toUpperCase() as never } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: {
        id: true,
        type: true,
        name: true,
        slug: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    return { workspace, project, environment, items: resources };
  }

  @Get('resources/:resourceId')
  async getResource(
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Param('environmentId') environmentId: string,
    @Param('resourceId') resourceId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const { prisma, workspace, project, environment } = await this.resolveScope(
      req.authSession!.user.id,
      workspaceId,
      projectId,
      environmentId,
    );
    const resource = await prisma.resource.findFirst({
      where: {
        workspaceId: workspace.id,
        projectId: project.id,
        environmentId: environment.id,
        OR: [{ id: resourceId }, { slug: resourceId }],
      },
      select: {
        id: true,
        type: true,
        name: true,
        slug: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    if (!resource) {
      throw new NotFoundException('Resource not found in this environment.');
    }
    return { workspace, project, environment, resource };
  }

  @Get('databases')
  async listDatabases(
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Param('environmentId') environmentId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const { prisma, workspace, project, environment } = await this.resolveScope(
      req.authSession!.user.id,
      workspaceId,
      projectId,
      environmentId,
    );
    const items = await prisma.databaseInstance.findMany({
      where: {
        workspaceId: workspace.id,
        resource: { projectId: project.id, environmentId: environment.id, status: { not: 'DELETED' } },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        resourceId: true,
        physicalDatabase: true,
        host: true,
        port: true,
        allocatedBytes: true,
        observedSizeBytes: true,
        createdAt: true,
        resource: { select: { id: true, name: true, slug: true, status: true } },
      },
    });
    return JSON.parse(
      JSON.stringify({ workspace, project, environment, items }, (_k, v) =>
        typeof v === 'bigint' ? v.toString() : v,
      ),
    );
  }

  @Get('databases/:databaseId')
  async getDatabase(
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Param('environmentId') environmentId: string,
    @Param('databaseId') databaseId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const { prisma, workspace, project, environment } = await this.resolveScope(
      req.authSession!.user.id,
      workspaceId,
      projectId,
      environmentId,
    );
    const db = await prisma.databaseInstance.findFirst({
      where: {
        OR: [{ id: databaseId }, { resourceId: databaseId }],
        workspaceId: workspace.id,
        resource: { projectId: project.id, environmentId: environment.id },
      },
      select: {
        id: true,
        resourceId: true,
        physicalDatabase: true,
        host: true,
        port: true,
        allocatedBytes: true,
        observedSizeBytes: true,
        createdAt: true,
        resource: { select: { id: true, name: true, slug: true, status: true } },
      },
    });
    if (!db) throw new NotFoundException('Database not found in this environment.');
    return JSON.parse(
      JSON.stringify({ workspace, project, environment, database: db }, (_k, v) =>
        typeof v === 'bigint' ? v.toString() : v,
      ),
    );
  }

  @Get('storage')
  async listStorage(
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Param('environmentId') environmentId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const { prisma, workspace, project, environment } = await this.resolveScope(
      req.authSession!.user.id,
      workspaceId,
      projectId,
      environmentId,
    );
    const items = await prisma.storageBucket.findMany({
      where: {
        workspaceId: workspace.id,
        resource: { projectId: project.id, environmentId: environment.id, status: { not: 'DELETED' } },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        resourceId: true,
        objectCount: true,
        usedBytes: true,
        allocatedBytes: true,
        reservedBytes: true,
        accessMode: true,
        createdAt: true,
        resource: { select: { id: true, name: true, slug: true, status: true } },
      },
    });
    return JSON.parse(
      JSON.stringify({ workspace, project, environment, items }, (_k, v) =>
        typeof v === 'bigint' ? v.toString() : v,
      ),
    );
  }

  @Get('storage/:bucketId')
  async getBucket(
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Param('environmentId') environmentId: string,
    @Param('bucketId') bucketId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const { prisma, workspace, project, environment } = await this.resolveScope(
      req.authSession!.user.id,
      workspaceId,
      projectId,
      environmentId,
    );
    const bucket = await prisma.storageBucket.findFirst({
      where: {
        OR: [{ id: bucketId }, { resourceId: bucketId }],
        workspaceId: workspace.id,
        resource: { projectId: project.id, environmentId: environment.id },
      },
      select: {
        id: true,
        resourceId: true,
        objectCount: true,
        usedBytes: true,
        allocatedBytes: true,
        reservedBytes: true,
        accessMode: true,
        createdAt: true,
        resource: { select: { id: true, name: true, slug: true, status: true } },
      },
    });
    if (!bucket) throw new NotFoundException('Storage bucket not found in this environment.');
    return JSON.parse(
      JSON.stringify({ workspace, project, environment, bucket }, (_k, v) =>
        typeof v === 'bigint' ? v.toString() : v,
      ),
    );
  }

  @Get('global-search')
  async searchResources(
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Param('environmentId') environmentId: string,
    @Query('q') query: string | undefined,
    @Req() req: AuthenticatedRequest,
  ) {
    const { prisma, workspace, project, environment } = await this.resolveScope(
      req.authSession!.user.id,
      workspaceId,
      projectId,
      environmentId,
    );
    const term = query?.trim() ?? '';
    const [resources, secrets] = await Promise.all([
      prisma.resource.findMany({
        where: {
          workspaceId: workspace.id,
          status: { not: 'DELETED' },
          ...(term
            ? {
                OR: [
                  { name: { contains: term, mode: 'insensitive' } },
                  { slug: { contains: term, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        orderBy: { updatedAt: 'desc' },
        take: 25,
        select: { id: true, name: true, slug: true, type: true, status: true, projectId: true, environmentId: true },
      }),
      prisma.secret.findMany({
        where: {
          workspaceId: workspace.id,
          ...(term ? { name: { contains: term, mode: 'insensitive' } } : {}),
        },
        orderBy: { updatedAt: 'desc' },
        take: 15,
        select: { id: true, name: true, status: true, projectId: true, environmentId: true },
      }),
    ]);
    return { workspace, project, environment, resources, secrets };
  }

  @Get('applications/:resourceId')
  async getApplicationDetail(
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Param('environmentId') environmentId: string,
    @Param('resourceId') resourceId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const { prisma, workspace, project, environment } = await this.resolveScope(
      req.authSession!.user.id,
      workspaceId,
      projectId,
      environmentId,
    );
    const app = await prisma.containerApplication.findFirst({
      where: {
        workspaceId: workspace.id,
        OR: [{ id: resourceId }, { resourceId }],
        resource: { projectId: project.id, environmentId: environment.id },
      },
      include: {
        resource: { select: { id: true, name: true, slug: true, status: true } },
        deployments: { orderBy: { createdAt: 'desc' }, take: 15 },
        domains: true,
        envVars: { select: { id: true, key: true, isSecret: true, updatedAt: true } },
      },
    });
    if (!app) throw new NotFoundException('Application not found in this environment.');
    return { workspace, project, environment, application: app };
  }

  @Get('workers/:resourceId')
  async getWorkerDetail(
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Param('environmentId') environmentId: string,
    @Param('resourceId') resourceId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const { prisma, workspace, project, environment } = await this.resolveScope(
      req.authSession!.user.id,
      workspaceId,
      projectId,
      environmentId,
    );
    const worker = await prisma.containerApplication.findFirst({
      where: {
        workspaceId: workspace.id,
        workloadType: 'BACKGROUND_WORKER',
        OR: [{ id: resourceId }, { resourceId }],
        resource: { projectId: project.id, environmentId: environment.id },
      },
      include: {
        resource: { select: { id: true, name: true, slug: true, status: true } },
        deployments: { orderBy: { createdAt: 'desc' }, take: 15 },
        recoveryEvents: { orderBy: { createdAt: 'desc' }, take: 15 },
        envVars: { select: { id: true, key: true, isSecret: true, updatedAt: true } },
      },
    });
    if (!worker) throw new NotFoundException('Managed worker not found in this environment.');
    return { workspace, project, environment, worker };
  }

  @Get('static-hosting/:resourceId')
  async getStaticSiteDetail(
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Param('environmentId') environmentId: string,
    @Param('resourceId') resourceId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const { prisma, workspace, project, environment } = await this.resolveScope(
      req.authSession!.user.id,
      workspaceId,
      projectId,
      environmentId,
    );
    const site = await prisma.staticSite.findFirst({
      where: {
        workspaceId: workspace.id,
        OR: [{ id: resourceId }, { resourceId }],
        resource: { projectId: project.id, environmentId: environment.id },
      },
      include: {
        resource: { select: { id: true, name: true, slug: true, status: true, isSimulation: true } },
        deployments: { orderBy: { versionNumber: 'desc' }, take: 15 },
        domains: true,
      },
    });
    if (!site) throw new NotFoundException('Static site not found in this environment.');
    return JSON.parse(
      JSON.stringify({ workspace, project, environment, site: { ...site, hostingEndpoints: getStaticSiteLiveUrls(site, site.resource) } }, (_k, v) =>
        typeof v === 'bigint' ? v.toString() : v,
      ),
    );
  }

  @Get('auth/:resourceId')
  async getAuthInstanceDetail(
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Param('environmentId') environmentId: string,
    @Param('resourceId') resourceId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const { prisma, workspace, project, environment } = await this.resolveScope(
      req.authSession!.user.id,
      workspaceId,
      projectId,
      environmentId,
    );
    const instance = await prisma.authInstance.findFirst({
      where: {
        workspaceId: workspace.id,
        OR: [{ id: resourceId }, { resourceId }],
        resource: { projectId: project.id, environmentId: environment.id },
      },
      include: {
        resource: { select: { id: true, name: true, slug: true, status: true } },
        clients: {
          select: {
            id: true,
            clientId: true,
            name: true,
            clientType: true,
            redirectUris: true,
            webOrigins: true,
            secretVersion: true,
            createdAt: true,
          },
        },
        identityProviders: {
          select: { id: true, providerType: true, alias: true, displayName: true, enabled: true },
        },
      },
    });
    if (!instance) throw new NotFoundException('Auth instance not found in this environment.');
    return { workspace, project, environment, authInstance: instance };
  }

  @Get('queues/:resourceId')
  async getQueueDetail(
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Param('environmentId') environmentId: string,
    @Param('resourceId') resourceId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const { prisma, workspace, project, environment } = await this.resolveScope(
      req.authSession!.user.id,
      workspaceId,
      projectId,
      environmentId,
    );
    const queue = await prisma.messageQueue.findFirst({
      where: {
        workspaceId: workspace.id,
        OR: [{ id: resourceId }, { resourceId }],
        resource: { projectId: project.id, environmentId: environment.id },
      },
      include: {
        resource: { select: { id: true, name: true, slug: true, status: true } },
        jobs: {
          orderBy: { createdAt: 'desc' },
          take: 25,
          select: {
            id: true,
            name: true,
            status: true,
            attempts: true,
            maxAttempts: true,
            createdAt: true,
            completedAt: true,
            failedAt: true,
            errorCode: true,
          },
        },
      },
    });
    if (!queue) throw new NotFoundException('Queue not found in this environment.');
    return { workspace, project, environment, queue };
  }

  @Get('schedules/:resourceId')
  async getScheduleDetail(
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Param('environmentId') environmentId: string,
    @Param('resourceId') resourceId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const { prisma, workspace, project, environment } = await this.resolveScope(
      req.authSession!.user.id,
      workspaceId,
      projectId,
      environmentId,
    );
    const schedule = await prisma.scheduledJob.findFirst({
      where: {
        workspaceId: workspace.id,
        OR: [{ id: resourceId }, { resourceId }],
        resource: { projectId: project.id, environmentId: environment.id },
      },
      include: {
        resource: { select: { id: true, name: true, slug: true, status: true } },
        runs: { orderBy: { startedAt: 'desc' }, take: 25 },
      },
    });
    if (!schedule) throw new NotFoundException('Schedule not found in this environment.');
    return { workspace, project, environment, schedule };
  }

  @Get('cache/:resourceId')
  async getCacheDetail(
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Param('environmentId') environmentId: string,
    @Param('resourceId') resourceId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const { prisma, workspace, project, environment } = await this.resolveScope(
      req.authSession!.user.id,
      workspaceId,
      projectId,
      environmentId,
    );
    const cache = await prisma.cacheInstance.findFirst({
      where: {
        workspaceId: workspace.id,
        OR: [{ id: resourceId }, { resourceId }],
        resource: { projectId: project.id, environmentId: environment.id },
      },
      include: {
        resource: { select: { id: true, name: true, slug: true, status: true } },
        _count: { select: { entries: true } },
      },
    });
    if (!cache) throw new NotFoundException('Cache instance not found in this environment.');
    return JSON.parse(
      JSON.stringify({ workspace, project, environment, cache }, (_k, v) =>
        typeof v === 'bigint' ? v.toString() : v,
      ),
    );
  }

  @Get('secrets/:secretId')
  async getSecretDetail(
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Param('environmentId') environmentId: string,
    @Param('secretId') secretId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const { prisma, workspace, project, environment } = await this.resolveScope(
      req.authSession!.user.id,
      workspaceId,
      projectId,
      environmentId,
    );
    const secret = await prisma.secret.findFirst({
      where: {
        workspaceId: workspace.id,
        projectId: project.id,
        environmentId: environment.id,
        OR: [{ id: secretId }, { name: secretId }],
      },
      select: {
        id: true,
        name: true,
        description: true,
        currentVersion: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        versions: {
          orderBy: { version: 'desc' },
          take: 20,
          select: { id: true, version: true, keyVersion: true, checksumSha256: true, createdAt: true },
        },
        bindings: { select: { id: true, targetType: true, targetId: true, envVarName: true, createdAt: true } },
        accessLogs: { orderBy: { createdAt: 'desc' }, take: 20 },
      },
    });
    if (!secret) throw new NotFoundException('Secret not found in this environment.');
    return { workspace, project, environment, secret };
  }

  @Get(':collection')
  async listTypedResources(
    @Param('workspaceId') workspaceId: string,
    @Param('projectId') projectId: string,
    @Param('environmentId') environmentId: string,
    @Param('collection') collection: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const typeMap: Record<string, string> = {
      auth: 'APP_AUTH',
      'static-hosting': 'STATIC_SITE',
      applications: 'CONTAINER_APP',
      queues: 'MESSAGE_QUEUE',
      schedules: 'SCHEDULED_JOB',
      cache: 'CACHE_INSTANCE',
    };
    const { prisma, workspace, project, environment } = await this.resolveScope(
      req.authSession!.user.id,
      workspaceId,
      projectId,
      environmentId,
    );
    if (collection === 'workers') {
      const items = await prisma.containerApplication.findMany({
        where: {
          workspaceId: workspace.id,
          workloadType: 'BACKGROUND_WORKER',
          resource: { projectId: project.id, environmentId: environment.id, status: { not: 'DELETED' } },
        },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          resourceId: true,
          workloadType: true,
          imageReference: true,
          resource: { select: { id: true, name: true, slug: true, status: true } },
        },
      });
      return { workspace, project, environment, collection, items };
    }
    if (collection === 'secrets') {
      const items = await prisma.secret.findMany({
        where: {
          workspaceId: workspace.id,
          projectId: project.id,
          environmentId: environment.id,
        },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          name: true,
          description: true,
          currentVersion: true,
          status: true,
          createdAt: true,
          updatedAt: true,
        },
      });
      return { workspace, project, environment, collection, items };
    }
    const resourceType = typeMap[collection];
    if (!resourceType) {
      throw new NotFoundException(`Unknown environment resource collection "${collection}".`);
    }
    const items = await prisma.resource.findMany({
      where: {
        workspaceId: workspace.id,
        projectId: project.id,
        environmentId: environment.id,
        status: { not: 'DELETED' },
        type: resourceType as never,
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        type: true,
        name: true,
        slug: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    return { workspace, project, environment, collection, items };
  }
}
