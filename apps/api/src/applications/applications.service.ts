import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BUILT_IN_APP_TEMPLATES,
  DefaultCapacityAdmissionEvaluator,
  FREE_TIER_MAX_TOTAL_RESOURCES,
  FREE_TIER_QUOTA_DEFAULTS,
  type ProvisionableResourceType,
  buildSafeZipArchive,
  generateTemplateStarterFiles,
  getStaticSiteLiveUrls,
  getBuiltInTemplate,
  normalizeResourceSpec,
} from '@cloud/provisioning';
import { Readable } from 'node:stream';
import { DatabaseService } from '../database/database.service';
import { ResourcesService } from '../resources/resources.service';
import { StaticHostingService } from '../static-hosting/static-hosting.service';
import { AuditService } from '../workspaces/audit.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';
import { normalizeAndValidateSlug, validateRequiredName } from '../workspaces/workspace-validation';

const PROVIDER_BY_TYPE: Record<ProvisionableResourceType, string> = {
  POSTGRESQL: 'POSTGRESQL',
  OBJECT_STORAGE: 'SEAWEEDFS',
  APP_AUTH: 'KEYCLOAK',
  STATIC_SITE: 'STATIC_HOSTING',
  CONTAINER_APP: 'CONTAINER_HOSTING',
  CACHE_INSTANCE: 'PLATFORM_DATAPLANE',
  MESSAGE_QUEUE: 'PLATFORM_DATAPLANE',
  SCHEDULED_JOB: 'PLATFORM_DATAPLANE',
};

const STEP_ORDER_BY_TYPE: Record<ProvisionableResourceType, number> = {
  POSTGRESQL: 1,
  OBJECT_STORAGE: 2,
  APP_AUTH: 3,
  STATIC_SITE: 4,
  CONTAINER_APP: 5,
  CACHE_INSTANCE: 6,
  MESSAGE_QUEUE: 7,
  SCHEDULED_JOB: 8,
};

export interface SlotBindingInput {
  slotKey: string;
  bindingMode: 'CREATE_NEW' | 'ATTACH_EXISTING';
  existingResourceId?: string;
  excluded?: boolean;
}

@Injectable()
export class ApplicationsService {
  private readonly capacityAdmission = new DefaultCapacityAdmissionEvaluator();
  private readonly activeRunIds = new Set<string>();

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authz: WorkspaceAuthzService,
    private readonly audit: AuditService,
    private readonly resourcesService: ResourcesService,
    private readonly staticHostingService: StaticHostingService,
  ) {}

  async ensureBuiltInTemplates() {
    const prisma = await this.databaseService.getVerifiedClient();
    const results = [];
    for (const tpl of BUILT_IN_APP_TEMPLATES) {
      const row = await prisma.applicationTemplateVersion.upsert({
        where: { templateSlug_version: { templateSlug: tpl.slug, version: tpl.version } },
        update: {
          name: tpl.name,
          description: tpl.description,
          capabilitiesJson: {
            stack: tpl.stack,
            backendHostingMode: tpl.backendHostingMode,
            frontendDeploySupported: tpl.frontendDeploySupported,
            resourceSlots: tpl.resourceSlots,
            pinnedDependencies: tpl.pinnedDependencies,
          } as unknown as object,
          limitationsJson: tpl.limitations as unknown as object,
        },
        create: {
          templateSlug: tpl.slug,
          version: tpl.version,
          name: tpl.name,
          description: tpl.description,
          capabilitiesJson: {
            stack: tpl.stack,
            backendHostingMode: tpl.backendHostingMode,
            frontendDeploySupported: tpl.frontendDeploySupported,
            resourceSlots: tpl.resourceSlots,
            pinnedDependencies: tpl.pinnedDependencies,
          } as unknown as object,
          limitationsJson: tpl.limitations as unknown as object,
        },
      });
      results.push({ ...row, definition: tpl });
    }
    return results;
  }

  async listTemplates() {
    const rows = await this.ensureBuiltInTemplates();
    return rows.map((r) => ({
      id: r.id,
      slug: r.templateSlug,
      version: r.version,
      name: r.name,
      description: r.description,
      stack: r.definition.stack,
      backendHostingMode: r.definition.backendHostingMode,
      frontendDeploySupported: r.definition.frontendDeploySupported,
      resourceSlots: r.definition.resourceSlots,
      limitations: r.definition.limitations,
      pinnedDependencies: r.definition.pinnedDependencies,
    }));
  }

  async preflight(
    userId: string,
    workspaceId: string,
    body: {
      templateSlug?: string;
      projectId?: string;
      environmentId?: string;
      slots?: SlotBindingInput[];
    },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const tpl = getBuiltInTemplate(body.templateSlug ?? '');
    if (!tpl) {
      throw new BadRequestException(`Unknown template: ${body.templateSlug}`);
    }
    if (!body.projectId || !body.environmentId) {
      throw new BadRequestException('projectId and environmentId are required');
    }

    const project = await this.authz.requireProject(workspaceId, body.projectId);
    const env = await this.authz.requireEnvironment(workspaceId, body.projectId, body.environmentId);
    if (project.status !== 'ACTIVE' || env.status !== 'ACTIVE') {
      throw new ConflictException('Project and environment must be ACTIVE');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const entitlement = await prisma.workspaceEntitlement.findUnique({ where: { workspaceId } });
    const maxTotal = entitlement?.maxTotalResources ?? FREE_TIER_MAX_TOTAL_RESOURCES;
    const activeResourceCount = await prisma.resource.count({
      where: { workspaceId, status: { notIn: ['DELETED'] } },
    });

    const quotas = await prisma.workspaceQuota.findMany({ where: { workspaceId } });
    const quotaByType = new Map(quotas.map((q) => [q.resourceType, q]));

    // Cluster capacity summary
    const allocs = await prisma.resourceAllocation.findMany({
      select: { resourceType: true, memoryMb: true },
    });
    const usedPgMemoryMb = allocs
      .filter((a) => a.resourceType === 'POSTGRESQL')
      .reduce((acc, a) => acc + (a.memoryMb ?? 0), 0);
    const usedContainerMemoryMb = allocs
      .filter((a) => a.resourceType === 'CONTAINER_APP')
      .reduce((acc, a) => acc + (a.memoryMb ?? 0), 0);

    // Eligible existing READY resources in this workspace/project/environment
    const existingReady = await prisma.resource.findMany({
      where: {
        workspaceId,
        projectId: body.projectId,
        environmentId: body.environmentId,
        status: 'READY',
        isSimulation: false,
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true, name: true, slug: true, type: true, provider: true },
    });

    const slotInputs = new Map((body.slots ?? []).map((s) => [s.slotKey, s]));
    let createNewCount = 0;
    const slotChecks: Array<{
      slotKey: string;
      label: string;
      resourceType: ProvisionableResourceType;
      required: boolean;
      mode: 'CREATE_NEW' | 'ATTACH_EXISTING' | 'EXCLUDED';
      eligible: boolean;
      reason: string | null;
    }> = [];

    for (const slot of tpl.resourceSlots) {
      const reqSlot = slotInputs.get(slot.slotKey);
      if (reqSlot?.excluded) {
        if (slot.required) {
          slotChecks.push({
            slotKey: slot.slotKey,
            label: slot.label,
            resourceType: slot.resourceType,
            required: true,
            mode: 'EXCLUDED',
            eligible: false,
            reason: `Required slot "${slot.label}" cannot be excluded`,
          });
        } else {
          slotChecks.push({
            slotKey: slot.slotKey,
            label: slot.label,
            resourceType: slot.resourceType,
            required: false,
            mode: 'EXCLUDED',
            eligible: true,
            reason: null,
          });
        }
        continue;
      }

      if (reqSlot?.bindingMode === 'ATTACH_EXISTING') {
        const found = existingReady.find(
          (r) => r.id === reqSlot.existingResourceId && r.type === slot.resourceType,
        );
        slotChecks.push({
          slotKey: slot.slotKey,
          label: slot.label,
          resourceType: slot.resourceType,
          required: slot.required,
          mode: 'ATTACH_EXISTING',
          eligible: Boolean(found),
          reason: found
            ? null
            : `Select a READY ${slot.resourceType} resource in this environment`,
        });
        continue;
      }

      // CREATE_NEW preflight
      createNewCount += 1;
      const q = quotaByType.get(slot.resourceType);
      const def = FREE_TIER_QUOTA_DEFAULTS[slot.resourceType];
      const maxCount = q?.maxCount ?? def.maxCount;
      const currentCount = await prisma.resource.count({
        where: { workspaceId, type: slot.resourceType, status: { notIn: ['DELETED'] } },
      });

      let reason: string | null = null;
      if (currentCount >= maxCount) {
        reason = `Workspace ${slot.resourceType} quota reached (${currentCount}/${maxCount})`;
      } else if (activeResourceCount + createNewCount > maxTotal) {
        reason = `Workspace total resource limit reached (${activeResourceCount}/${maxTotal})`;
      } else {
        const spec = normalizeResourceSpec(slot.resourceType, slot.defaultSpec ?? {});
        const cap = await this.capacityAdmission.evaluate({
          workspaceId,
          provider: PROVIDER_BY_TYPE[slot.resourceType],
          resourceType: slot.resourceType,
          storageMb: spec.storageMb,
          memoryMb: spec.memoryMb,
          cpuMillicores: spec.cpuMillicores,
        });
        if (!cap.admitted) {
          reason = cap.reason ?? 'Cluster capacity limit reached';
        }
      }

      slotChecks.push({
        slotKey: slot.slotKey,
        label: slot.label,
        resourceType: slot.resourceType,
        required: slot.required,
        mode: 'CREATE_NEW',
        eligible: reason === null,
        reason,
      });
    }

    const canProceed = slotChecks.every((s) => s.eligible);

    return {
      templateSlug: tpl.slug,
      templateVersion: tpl.version,
      canProceed,
      workspaceLimits: {
        activeResourceCount,
        maxTotalResources: maxTotal,
        newResourcesRequested: createNewCount,
      },
      clusterNotes: {
        postgresReservedRamMb: usedPgMemoryMb,
        containerReservedRamMb: usedContainerMemoryMb,
      },
      slotChecks,
      eligibleExistingResources: existingReady,
    };
  }

  async listApplications(userId: string, workspaceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const apps = await prisma.application.findMany({
      where: { workspaceId },
      include: {
        templateVersion: true,
        bindings: true,
        runs: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
      orderBy: { createdAt: 'desc' },
    });
    return apps;
  }

  async createApplication(
    userId: string,
    workspaceId: string,
    body: {
      templateSlug?: string;
      projectId?: string;
      environmentId?: string;
      name?: string;
      slug?: string;
      slots?: SlotBindingInput[];
      confirmProvisioning?: boolean;
    },
    idempotencyKey?: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    if (!body.confirmProvisioning) {
      throw new BadRequestException('Explicit provisioning confirmation is required');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    if (idempotencyKey) {
      const existingByKey = await prisma.application.findUnique({
        where: { workspaceId_idempotencyKey: { workspaceId, idempotencyKey } },
        include: { templateVersion: true, bindings: true, runs: { include: { steps: true } } },
      });
      if (existingByKey) {
        return existingByKey;
      }
    }

    const name = validateRequiredName(body.name, 'Application name');
    const slug = normalizeAndValidateSlug(body.slug, name, 'Application');

    const preflightRes = await this.preflight(userId, workspaceId, body);
    if (!preflightRes.canProceed) {
      const reasons = preflightRes.slotChecks
        .filter((s) => !s.eligible && s.reason)
        .map((s) => `${s.label}: ${s.reason}`)
        .join('; ');
      throw new ConflictException(`Preflight check failed: ${reasons}`);
    }

    const tplVersions = await this.ensureBuiltInTemplates();
    const tplVer = tplVersions.find((t) => t.templateSlug === preflightRes.templateSlug)!;

    const activeSlots = preflightRes.slotChecks.filter((s) => s.mode !== 'EXCLUDED');
    const slotInputs = new Map((body.slots ?? []).map((s) => [s.slotKey, s]));

    const created = await prisma.$transaction(async (tx) => {
      const app = await tx.application.create({
        data: {
          workspaceId,
          projectId: body.projectId!,
          environmentId: body.environmentId!,
          templateVersionId: tplVer.id,
          name,
          slug,
          status: 'PROVISIONING',
          createdByUserId: userId,
          idempotencyKey: idempotencyKey ?? null,
          configJson: {
            templateSlug: tplVer.templateSlug,
            templateVersion: tplVer.version,
          },
        },
      });

      const bindings = [];
      for (const s of activeSlots) {
        const reqSlot = slotInputs.get(s.slotKey);
        const b = await tx.applicationResourceBinding.create({
          data: {
            workspaceId,
            applicationId: app.id,
            slotKey: s.slotKey,
            resourceType: s.resourceType,
            bindingMode: s.mode === 'ATTACH_EXISTING' ? 'ATTACH_EXISTING' : 'CREATE_NEW',
            resourceId: s.mode === 'ATTACH_EXISTING' ? reqSlot?.existingResourceId ?? null : null,
            createdByApp: s.mode === 'CREATE_NEW',
            status: s.mode === 'ATTACH_EXISTING' ? 'READY' : 'PENDING',
          },
        });
        bindings.push(b);
      }

      const run = await tx.applicationProvisioningRun.create({
        data: {
          workspaceId,
          applicationId: app.id,
          status: 'RUNNING',
          triggeredByUserId: userId,
        },
      });

      const sorted = [...bindings].sort(
        (a, b) =>
          (STEP_ORDER_BY_TYPE[a.resourceType as ProvisionableResourceType] ?? 9) -
          (STEP_ORDER_BY_TYPE[b.resourceType as ProvisionableResourceType] ?? 9),
      );
      for (let i = 0; i < sorted.length; i += 1) {
        const b = sorted[i]!;
        await tx.applicationProvisioningStep.create({
          data: {
            runId: run.id,
            stepOrder: i + 1,
            stepKey: b.slotKey,
            resourceType: b.resourceType,
            bindingId: b.id,
            status: 'PENDING',
          },
        });
      }

      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'application.created',
        targetType: 'application',
        targetId: app.id,
        metadata: {
          templateSlug: tplVer.templateSlug,
          templateVersion: tplVer.version,
          slotCount: bindings.length,
        },
      });

      return { app, run };
    });

    setImmediate(() => {
      void this.executeOrchestrationRun(created.run.id, workspaceId, created.app.id, userId);
    });

    return this.getApplicationDetail(userId, workspaceId, created.app.id);
  }

  private async executeOrchestrationRun(
    runId: string,
    workspaceId: string,
    applicationId: string,
    userId: string,
  ) {
    if (this.activeRunIds.has(runId)) return;
    this.activeRunIds.add(runId);

    try {
      const prisma = await this.databaseService.getVerifiedClient();
      const app = await prisma.application.findUnique({
        where: { id: applicationId },
        include: { bindings: true },
      });
      const run = await prisma.applicationProvisioningRun.findUnique({
        where: { id: runId },
        include: { steps: { orderBy: { stepOrder: 'asc' } } },
      });
      if (!app || !run) return;

      let anyFailed = false;
      let anySucceeded = false;

      for (const step of run.steps) {
        if (step.status === 'SUCCEEDED') {
          anySucceeded = true;
          continue;
        }
        const binding = app.bindings.find((b) => b.id === step.bindingId);
        if (!binding) continue;

        await prisma.applicationProvisioningStep.update({
          where: { id: step.id },
          data: { status: 'RUNNING', startedAt: new Date(), attemptCount: { increment: 1 } },
        });

        try {
          if (binding.bindingMode === 'ATTACH_EXISTING') {
            if (!binding.resourceId) throw new Error('Missing existing resource ID');
            const res = await prisma.resource.findFirst({
              where: { id: binding.resourceId, workspaceId, status: 'READY' },
            });
            if (!res) throw new Error('Attached resource is missing or not READY');
            await prisma.applicationResourceBinding.update({
              where: { id: binding.id },
              data: { status: 'READY', lastError: null },
            });
          } else {
            let resourceId = binding.resourceId;
            if (!resourceId) {
              const resType = binding.resourceType as ProvisionableResourceType;
              const tpl = getBuiltInTemplate(
                (app.configJson as { templateSlug?: string } | null)?.templateSlug ?? '',
              );
              const slotDef = tpl?.resourceSlots.find((s) => s.slotKey === binding.slotKey);
              const createdRes = (await this.resourcesService.createResource(
                userId,
                workspaceId,
                app.projectId,
                app.environmentId,
                {
                  name: `${app.name} ${binding.slotKey}`,
                  slug: `${app.slug}-${binding.slotKey}`.slice(0, 48),
                  type: resType,
                  provider: PROVIDER_BY_TYPE[resType],
                  spec: slotDef?.defaultSpec ?? {},
                },
                `app-${app.id}-${binding.slotKey}`,
              )) as { resource: { id: string } };
              resourceId = createdRes.resource.id;
              await prisma.applicationResourceBinding.update({
                where: { id: binding.id },
                data: { resourceId, status: 'PROVISIONING', lastError: null },
              });
            }

            if (!resourceId) {
              throw new Error('Missing resource ID for provisioning step');
            }
            // Poll existing BullMQ-driven resource outside any DB transaction
            let finalStatus = 'PROVISIONING';
            let lastErr: string | null = null;
            for (let attempt = 0; attempt < 45; attempt += 1) {
              const r = await prisma.resource.findUnique({ where: { id: resourceId } });
              if (!r) {
                finalStatus = 'FAILED';
                lastErr = 'Resource disappeared during provisioning';
                break;
              }
              if (r.status === 'READY') {
                finalStatus = 'READY';
                break;
              }
              if (r.status === 'FAILED') {
                finalStatus = 'FAILED';
                lastErr = r.errorMessage || 'Provisioning failed';
                break;
              }
              await new Promise((resolve) => setTimeout(resolve, 1000));
            }
            if (finalStatus !== 'READY') {
              throw new Error(lastErr || 'Timed out waiting for resource provisioning');
            }
            await prisma.applicationResourceBinding.update({
              where: { id: binding.id },
              data: { status: 'READY', lastError: null },
            });
          }

          await prisma.applicationProvisioningStep.update({
            where: { id: step.id },
            data: { status: 'SUCCEEDED', finishedAt: new Date(), errorMessage: null },
          });
          anySucceeded = true;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Step failed';
          anyFailed = true;
          await prisma.applicationResourceBinding.update({
            where: { id: binding.id },
            data: { status: 'FAILED', lastError: msg },
          });
          await prisma.applicationProvisioningStep.update({
            where: { id: step.id },
            data: { status: 'FAILED', finishedAt: new Date(), errorMessage: msg },
          });
        }
      }

      const finalRunStatus = anyFailed ? (anySucceeded ? 'PARTIAL_FAILURE' : 'FAILED') : 'SUCCEEDED';
      const finalAppStatus = anyFailed ? (anySucceeded ? 'PARTIAL_FAILURE' : 'FAILED') : 'READY';

      await prisma.applicationProvisioningRun.update({
        where: { id: runId },
        data: { status: finalRunStatus, finishedAt: new Date() },
      });
      await prisma.application.update({
        where: { id: applicationId },
        data: { status: finalAppStatus },
      });
    } finally {
      this.activeRunIds.delete(runId);
    }
  }

  async retryProvisioning(userId: string, workspaceId: string, applicationId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const prisma = await this.databaseService.getVerifiedClient();
    const app = await prisma.application.findFirst({
      where: { id: applicationId, workspaceId },
      include: { bindings: true },
    });
    if (!app) throw new NotFoundException('Application not found');

    const pendingOrFailed = app.bindings.filter((b) => b.status !== 'READY');
    if (pendingOrFailed.length === 0) {
      throw new ConflictException('All bound resources are already READY');
    }

    const run = await prisma.$transaction(async (tx) => {
      await tx.application.update({
        where: { id: app.id },
        data: { status: 'PROVISIONING' },
      });
      const newRun = await tx.applicationProvisioningRun.create({
        data: {
          workspaceId,
          applicationId: app.id,
          status: 'RUNNING',
          triggeredByUserId: userId,
        },
      });
      for (let i = 0; i < pendingOrFailed.length; i += 1) {
        const b = pendingOrFailed[i]!;
        await tx.applicationProvisioningStep.create({
          data: {
            runId: newRun.id,
            stepOrder: i + 1,
            stepKey: b.slotKey,
            resourceType: b.resourceType,
            bindingId: b.id,
            status: 'PENDING',
          },
        });
      }
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'application.provisioning_retried',
        targetType: 'application',
        targetId: app.id,
        metadata: { runId: newRun.id, retryCount: pendingOrFailed.length },
      });
      return newRun;
    });

    setImmediate(() => {
      void this.executeOrchestrationRun(run.id, workspaceId, app.id, userId);
    });

    return this.getApplicationDetail(userId, workspaceId, app.id);
  }

  async getApplicationDetail(userId: string, workspaceId: string, applicationId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const app = await prisma.application.findFirst({
      where: { id: applicationId, workspaceId },
      include: {
        templateVersion: true,
        bindings: true,
        runs: {
          orderBy: { createdAt: 'desc' },
          take: 5,
          include: { steps: { orderBy: { stepOrder: 'asc' } } },
        },
      },
    });
    if (!app) throw new NotFoundException('Application not found');

    // Enrich connected resources (non-secret metadata only)
    const resourceIds = app.bindings.map((b) => b.resourceId).filter((x): x is string => Boolean(x));
    const hasResources = resourceIds.length > 0;
    const [resources, dbInstances, buckets, authInstances, sites, containers] = await Promise.all([
      hasResources ? prisma.resource.findMany({ where: { workspaceId, id: { in: resourceIds } } }) : [],
      hasResources
        ? prisma.databaseInstance.findMany({
            where: { workspaceId, resourceId: { in: resourceIds } },
            select: { id: true, resourceId: true, host: true, port: true, physicalDatabase: true, loginRole: true },
          })
        : [],
      hasResources
        ? prisma.storageBucket.findMany({
            where: { workspaceId, resourceId: { in: resourceIds } },
            select: { id: true, resourceId: true, physicalBucket: true, usedBytes: true, allocatedBytes: true },
          })
        : [],
      hasResources
        ? prisma.authInstance.findMany({
            where: { workspaceId, resourceId: { in: resourceIds } },
            select: { id: true, resourceId: true, realmName: true, issuerUrl: true, clients: { select: { clientId: true, clientType: true } } },
          })
        : [],
      hasResources
        ? prisma.staticSite.findMany({
            where: { workspaceId, resourceId: { in: resourceIds } },
            select: { id: true, resourceId: true, defaultHostname: true, activeDeploymentId: true },
          })
        : [],
      hasResources
        ? prisma.containerApplication.findMany({
            where: { workspaceId, resourceId: { in: resourceIds } },
            select: { id: true, resourceId: true, defaultHostname: true },
          })
        : [],
    ]);

    const resMap = new Map(resources.map((r) => [r.id, r]));
    const dbMap = new Map(dbInstances.map((d) => [d.resourceId, d]));
    const bucketMap = new Map(buckets.map((b) => [b.resourceId, b]));
    const authMap = new Map(authInstances.map((a) => [a.resourceId, a]));
    const siteMap = new Map(sites.map((s) => [s.resourceId, s]));
    const containerMap = new Map(containers.map((c) => [c.resourceId, c]));

    const enrichedBindings = app.bindings.map((b) => {
      const r = b.resourceId ? resMap.get(b.resourceId) : undefined;
      const db = b.resourceId ? dbMap.get(b.resourceId) ?? null : null;
      const bucket = b.resourceId ? bucketMap.get(b.resourceId) ?? null : null;
      const auth = b.resourceId ? authMap.get(b.resourceId) ?? null : null;
      const site = b.resourceId ? siteMap.get(b.resourceId) ?? null : null;
      const container = b.resourceId ? containerMap.get(b.resourceId) ?? null : null;
      return {
        ...b,
        resource: r
          ? {
              id: r.id,
              name: r.name,
              type: r.type,
              status: r.status,
              provider: r.provider,
              database: db,
              storage: bucket
                ? {
                    id: bucket.id,
                    physicalBucket: bucket.physicalBucket,
                    usedBytes: Number(bucket.usedBytes),
                    allocatedBytes: Number(bucket.allocatedBytes),
                  }
                : null,
              auth,
              staticSite: site
                ? {
                    id: site.id,
                    subdomain: site.defaultHostname,
                    primaryUrl: getStaticSiteLiveUrls(site, r).httpUrl,
                    activeDeploymentId: site.activeDeploymentId,
                  }
                : null,
              containerApp: container
                ? {
                    id: container.id,
                    subdomain: container.defaultHostname,
                    primaryUrl: container.defaultHostname ? `http://${container.defaultHostname}:8090` : null,
                  }
                : null,
            }
          : null,
      };
    });

    const activity = await prisma.auditEvent.findMany({
      where: { workspaceId, targetId: app.id },
      orderBy: { createdAt: 'desc' },
      take: 25,
    });

    return {
      ...app,
      definition: getBuiltInTemplate(app.templateVersion.templateSlug) ?? null,
      bindings: enrichedBindings,
      activity,
    };
  }

  async generateStarterArchive(userId: string, workspaceId: string, applicationId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const detail = await this.getApplicationDetail(userId, workspaceId, applicationId);
    const tplSlug = detail.templateVersion.templateSlug;
    const tpl = getBuiltInTemplate(tplSlug);
    if (!tpl) throw new BadRequestException('Unsupported template');

    const dbBinding = detail.bindings.find((b) => b.resourceType === 'POSTGRESQL')?.resource?.database;
    const stBinding = detail.bindings.find((b) => b.resourceType === 'OBJECT_STORAGE')?.resource;
    const authBinding = detail.bindings.find((b) => b.resourceType === 'APP_AUTH')?.resource?.auth;
    const siteBinding = detail.bindings.find((b) => b.resourceType === 'STATIC_SITE')?.resource?.staticSite;

    const apiBase = (process.env.PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000').replace(/\/+$/, '');
    const entries = generateTemplateStarterFiles(tpl.slug, {
      appName: detail.name,
      appSlug: detail.slug,
      workspaceId,
      apiBaseUrl: apiBase,
      database: dbBinding
        ? {
            host: dbBinding.host,
            port: dbBinding.port,
            physicalDatabase: dbBinding.physicalDatabase,
            username: dbBinding.loginRole,
          }
        : undefined,
      storage: stBinding?.storage
        ? { bucketId: stBinding.storage.id, bucketName: stBinding.name }
        : undefined,
      auth: authBinding
        ? {
            issuerUrl: authBinding.issuerUrl,
            clientId: authBinding.clients[0]?.clientId ?? 'app-web',
          }
        : undefined,
      staticSite: siteBinding
        ? { url: siteBinding.primaryUrl, subdomain: siteBinding.subdomain }
        : undefined,
    });

    const zipBuffer = buildSafeZipArchive(entries);
    const prisma = await this.databaseService.getVerifiedClient();
    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'application.starter_downloaded',
      targetType: 'application',
      targetId: detail.id,
      metadata: { templateSlug: tpl.slug, fileCount: entries.length },
    });

    return {
      filename: `${detail.slug}-starter.zip`,
      buffer: zipBuffer,
    };
  }

  async deployTrustedFrontend(userId: string, workspaceId: string, applicationId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const detail = await this.getApplicationDetail(userId, workspaceId, applicationId);
    const tpl = getBuiltInTemplate(detail.templateVersion.templateSlug);
    if (!tpl || !tpl.frontendDeploySupported) {
      throw new BadRequestException('This template does not support static frontend deployment');
    }
    const siteBinding = detail.bindings.find((b) => b.resourceType === 'STATIC_SITE');
    if (!siteBinding?.resource?.staticSite) {
      throw new ConflictException('No READY static hosting site is bound to this application');
    }

    const safeTitle = detail.name.replace(/[<>&"']/g, '');
    const bundleZip = buildSafeZipArchive([
      {
        path: 'index.html',
        content: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
  <style>
    body{font-family:system-ui,sans-serif;background:#0f172a;color:#f8fafc;margin:0;padding:48px 20px}
    .card{max-width:760px;margin:0 auto;background:#1e293b;border:1px solid rgba(148,163,184,.2);border-radius:12px;padding:32px}
    .badge{display:inline-block;padding:4px 10px;border-radius:999px;background:#2563eb;font-size:12px;font-weight:600}
  </style>
</head>
<body>
  <div class="card">
    <span class="badge">${tpl.name} v${tpl.version}</span>
    <h1>${safeTitle}</h1>
    <p>Deployed via Developer Cloud Application Templates (${tpl.stack}).</p>
  </div>
</body>
</html>`,
      },
    ]);

    const deployment = await this.staticHostingService.uploadDeploymentStream(
      userId,
      workspaceId,
      siteBinding.resource.staticSite.id,
      Readable.from([bundleZip]),
      String(bundleZip.length),
    );

    const prisma = await this.databaseService.getVerifiedClient();
    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'application.static_deployed',
      targetType: 'application',
      targetId: detail.id,
      metadata: { staticSiteId: siteBinding.resource.staticSite.id },
    });

    const published = await this.getApplicationDetail(userId, workspaceId, applicationId);
    const url = published.bindings.find((b) => b.resourceType === 'STATIC_SITE')?.resource?.staticSite?.primaryUrl ?? null;
    return { ...deployment, url };
  }

  async archiveApplication(userId: string, workspaceId: string, applicationId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const prisma = await this.databaseService.getVerifiedClient();
    const app = await prisma.application.findFirst({ where: { id: applicationId, workspaceId } });
    if (!app) throw new NotFoundException('Application not found');

    const updated = await prisma.application.update({
      where: { id: app.id },
      data: { status: 'ARCHIVED', archivedAt: new Date() },
    });
    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'application.archived',
      targetType: 'application',
      targetId: app.id,
      metadata: {},
    });
    return updated;
  }

  async cleanupCreatedResources(
    userId: string,
    workspaceId: string,
    applicationId: string,
    body: { confirmCleanup?: boolean; confirmName?: string },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    if (!body.confirmCleanup) {
      throw new BadRequestException('Explicit cleanup confirmation is required');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const app = await prisma.application.findFirst({
      where: { id: applicationId, workspaceId },
      include: { bindings: true },
    });
    if (!app) throw new NotFoundException('Application not found');
    if (body.confirmName !== app.name && body.confirmName !== app.slug) {
      throw new BadRequestException(`confirmName must match "${app.name}" or "${app.slug}"`);
    }

    const deletedResourceIds: string[] = [];
    const preservedExistingIds: string[] = [];

    for (const b of app.bindings) {
      if (!b.resourceId) continue;
      if (!b.createdByApp || b.bindingMode === 'ATTACH_EXISTING') {
        preservedExistingIds.push(b.resourceId);
        continue;
      }
      await this.resourcesService
        .deleteResource(userId, workspaceId, b.resourceId, `app-cleanup-${app.id}-${b.id}`)
        .catch(() => undefined);
      deletedResourceIds.push(b.resourceId);
    }

    await prisma.application.update({
      where: { id: app.id },
      data: { status: 'ARCHIVED', archivedAt: new Date() },
    });

    await this.audit.record(prisma, {
      workspaceId,
      actorUserId: userId,
      action: 'application.cleanup_executed',
      targetType: 'application',
      targetId: app.id,
      metadata: {
        deletedCreatedCount: deletedResourceIds.length,
        preservedExistingCount: preservedExistingIds.length,
      },
    });

    return { deletedResourceIds, preservedExistingIds };
  }
}
