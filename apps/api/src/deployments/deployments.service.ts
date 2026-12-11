import { Injectable } from '@nestjs/common';
import { loadContainerHostingConfigFromEnv, loadStaticHostingConfigFromEnv } from '@cloud/provisioning';
import { DatabaseService } from '../database/database.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';

export interface UnifiedDeploymentItem {
  id: string;
  deploymentType: 'STATIC_SITE' | 'CONTAINER_APP';
  resourceId: string;
  targetId: string;
  resourceName: string;
  resourceSlug: string;
  projectName: string;
  environmentName: string;
  versionNumber: number;
  status: string;
  isActive: boolean;
  activeVersionNumber: number | null;
  healthStatus: string;
  runtimeState: string | null;
  artifactSizeBytes: number | null;
  imageDigest: string | null;
  deploymentUrl: string | null;
  previewUrl: string | null;
  previewEnabled: boolean;
  previewExpiresAt: string | null;
  sourceMetadata: unknown;
  createdAt: string;
  activatedAt: string | null;
}

@Injectable()
export class DeploymentsService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authz: WorkspaceAuthzService,
  ) {}

  async listWorkspaceDeployments(
    userId: string,
    workspaceId: string,
    opts?: {
      page?: number;
      limit?: number;
      search?: string;
      status?: string;
      resourceType?: string;
      applicationId?: string;
    },
  ) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();

    const page = Math.max(1, Math.floor(opts?.page ?? 1));
    const limit = Math.min(50, Math.max(1, Math.floor(opts?.limit ?? 20)));
    const search = (opts?.search ?? '').trim().toLowerCase();
    const statusFilter = (opts?.status ?? '').trim().toUpperCase();
    const typeFilter = (opts?.resourceType ?? 'ALL').trim().toUpperCase();

    let allowedResourceIds: Set<string> | null = null;
    if (opts?.applicationId) {
      const app = await prisma.application.findFirst({
        where: { id: opts.applicationId, workspaceId },
        include: { bindings: { select: { resourceId: true } } },
      });
      allowedResourceIds = new Set(
        (app?.bindings ?? []).map((b) => b.resourceId).filter((x): x is string => Boolean(x)),
      );
    }

    const staticCfg = loadStaticHostingConfigFromEnv();
    const containerCfg = loadContainerHostingConfigFromEnv();

    const [staticDeps, containerDeps] = await Promise.all([
      typeFilter === 'CONTAINER_APP'
        ? []
        : prisma.siteDeployment.findMany({
            where: { workspaceId },
            orderBy: { createdAt: 'desc' },
            take: 150,
            include: {
              site: {
                include: {
                  deployments: { select: { id: true, versionNumber: true } },
                  resource: {
                    include: {
                      environment: {
                        select: { name: true, project: { select: { name: true } } },
                      },
                    },
                  },
                },
              },
            },
          }),
      typeFilter === 'STATIC_SITE'
        ? []
        : prisma.containerDeployment.findMany({
            where: { workspaceId },
            orderBy: { createdAt: 'desc' },
            take: 150,
            include: {
              application: {
                include: {
                  deployments: { select: { id: true, versionNumber: true } },
                  resource: {
                    include: {
                      environment: {
                        select: { name: true, project: { select: { name: true } } },
                      },
                    },
                  },
                },
              },
            },
          }),
    ]);

    const items: UnifiedDeploymentItem[] = [];

    for (const d of staticDeps) {
      if (allowedResourceIds && !allowedResourceIds.has(d.site.resourceId)) continue;
      const activeDep = d.site.deployments.find((x) => x.id === d.site.activeDeploymentId);
      const isActive = d.site.activeDeploymentId === d.id;
      const previewUrl =
        d.previewEnabled && d.previewHostname
          ? `http://${d.previewHostname}:${staticCfg.httpPort}`
          : null;
      items.push({
        id: d.id,
        deploymentType: 'STATIC_SITE',
        resourceId: d.site.resourceId,
        targetId: d.siteId,
        resourceName: d.site.resource.name,
        resourceSlug: d.site.resource.slug,
        projectName: d.site.resource.environment.project.name,
        environmentName: d.site.resource.environment.name,
        versionNumber: d.versionNumber,
        status: d.status,
        isActive,
        activeVersionNumber: activeDep?.versionNumber ?? null,
        healthStatus: isActive && d.status === 'READY' ? 'HEALTHY' : 'N/A',
        runtimeState: null,
        artifactSizeBytes: Number(d.extractedBytes || d.compressedBytes || 0),
        imageDigest: null,
        deploymentUrl: `http://${d.site.defaultHostname}:${staticCfg.httpPort}`,
        previewUrl,
        previewEnabled: d.previewEnabled,
        previewExpiresAt: d.previewExpiresAt?.toISOString() ?? null,
        sourceMetadata: d.sourceMetadataJson,
        createdAt: d.createdAt.toISOString(),
        activatedAt: d.publishedAt?.toISOString() ?? null,
      });
    }

    for (const d of containerDeps) {
      if (allowedResourceIds && !allowedResourceIds.has(d.application.resourceId)) continue;
      const activeDep = d.application.deployments.find(
        (x) => x.id === d.application.activeDeploymentId,
      );
      const isActive = d.application.activeDeploymentId === d.id;
      items.push({
        id: d.id,
        deploymentType: 'CONTAINER_APP',
        resourceId: d.application.resourceId,
        targetId: d.applicationId,
        resourceName: d.application.resource.name,
        resourceSlug: d.application.resource.slug,
        projectName: d.application.resource.environment.project.name,
        environmentName: d.application.resource.environment.name,
        versionNumber: d.versionNumber,
        status: d.status,
        isActive,
        activeVersionNumber: activeDep?.versionNumber ?? null,
        healthStatus: isActive ? d.application.healthStatus : 'INACTIVE',
        runtimeState: isActive ? d.application.runtimeState : 'STOPPED',
        artifactSizeBytes: null,
        imageDigest: d.imageDigest,
        deploymentUrl: `http://${d.application.defaultHostname}:${containerCfg.httpPort}`,
        previewUrl: null,
        previewEnabled: false,
        previewExpiresAt: null,
        sourceMetadata: d.sourceMetadataJson,
        createdAt: d.createdAt.toISOString(),
        activatedAt: d.readyAt?.toISOString() ?? d.startedAt?.toISOString() ?? null,
      });
    }

    items.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));

    const filtered = items.filter((item) => {
      if (statusFilter && statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (search) {
        const hay = `${item.resourceName} ${item.resourceSlug} v${item.versionNumber} ${item.id} ${item.environmentName} ${item.projectName}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const total = filtered.length;
    const start = (page - 1) * limit;
    return {
      items: filtered.slice(start, start + limit),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }
}
