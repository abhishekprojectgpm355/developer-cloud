import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { VerifiedPrismaClient } from '@cloud/database';
import {
  ALL_RESOURCE_TYPES,
  DefaultCapacityAdmissionEvaluator,
  FREE_TIER_MAX_TOTAL_RESOURCES,
  FREE_TIER_QUOTA_DEFAULTS,
  ProviderRegistry,
  ProvisionableResourceType,
  ResourceOperationJobPayload,
  ResourceSpecInput,
  normalizeResourceSpec,
  OUTBOX_EVENT_TYPES,
} from '@cloud/provisioning';
import { createHash } from 'crypto';
import { DatabaseService } from '../database/database.service';
import { AuditService } from '../workspaces/audit.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';
import {
  isUniqueConstraintError,
  normalizeAndValidateSlug,
  validateRequiredName,
} from '../workspaces/workspace-validation';
import { QueueProducerService } from './queue-producer.service';

export interface CreateResourceBody {
  name?: unknown;
  slug?: unknown;
  type?: unknown;
  provider?: unknown;
  spec?: unknown;
}

export const DEFAULT_PROVIDER_BY_RESOURCE_TYPE: Record<ProvisionableResourceType, string> = {
  POSTGRESQL: 'POSTGRESQL',
  OBJECT_STORAGE: 'SEAWEEDFS',
  APP_AUTH: 'KEYCLOAK',
  STATIC_SITE: 'STATIC_HOSTING',
  CONTAINER_APP: 'CONTAINER_HOSTING',
  CACHE_INSTANCE: 'PLATFORM_DATAPLANE',
  MESSAGE_QUEUE: 'PLATFORM_DATAPLANE',
  SCHEDULED_JOB: 'PLATFORM_DATAPLANE',
};

type PrismaTx = Parameters<Parameters<VerifiedPrismaClient['$transaction']>[0]>[0];

@Injectable()
export class ResourcesService {
  private readonly registry = new ProviderRegistry();
  private readonly capacityAdmission = new DefaultCapacityAdmissionEvaluator();

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authz: WorkspaceAuthzService,
    private readonly audit: AuditService,
    private readonly queueProducer: QueueProducerService,
  ) {}

  private validateResourceType(value: unknown): ProvisionableResourceType {
    if (
      typeof value !== 'string' ||
      !ALL_RESOURCE_TYPES.includes(value as ProvisionableResourceType)
    ) {
      throw new BadRequestException(
        `Invalid resource type. Must be one of: ${ALL_RESOURCE_TYPES.join(', ')}`,
      );
    }
    return value as ProvisionableResourceType;
  }

  private hashRequest(payload: unknown): string {
    return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  }

  private async ensureWorkspaceQuotaBaseline(tx: PrismaTx, workspaceId: string) {
    const entitlement = await tx.workspaceEntitlement.upsert({
      where: { workspaceId },
      update: {},
      create: {
        workspaceId,
        tier: 'FREE',
        simulationOnly: true,
        maxTotalResources: FREE_TIER_MAX_TOTAL_RESOURCES,
      },
    });

    for (const type of ALL_RESOURCE_TYPES) {
      const def = FREE_TIER_QUOTA_DEFAULTS[type];
      await tx.workspaceQuota.upsert({
        where: {
          workspaceId_resourceType: {
            workspaceId,
            resourceType: type,
          },
        },
        update: {},
        create: {
          workspaceId,
          resourceType: type,
          maxCount: def.maxCount,
          maxStorageMb: def.maxStorageMb,
          maxMemoryMb: def.maxMemoryMb,
          maxCpuMillicores: def.maxCpuMillicores,
        },
      });
    }

    return entitlement;
  }

  private async bestEffortDispatch(
    outboxEventId: string,
    payload: ResourceOperationJobPayload,
  ): Promise<void> {
    try {
      const enqueued = await this.queueProducer.enqueueOperation({
        ...payload,
        outboxEventId,
      });
      if (enqueued) {
        const prisma = await this.databaseService.getVerifiedClient();
        await prisma.outboxEvent.updateMany({
          where: { id: outboxEventId, status: 'PENDING' },
          data: { status: 'DISPATCHED', dispatchedAt: new Date() },
        });
      }
    } catch {
      // OutboxEvent remains PENDING for the worker outbox poller to dispatch.
    }
  }

  async listWorkspaceResources(
    userId: string,
    workspaceId: string,
    filters?: { projectId?: string; environmentId?: string; includeDeleted?: boolean },
  ) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const resources = await prisma.resource.findMany({
      where: {
        workspaceId,
        ...(filters?.projectId ? { projectId: filters.projectId } : {}),
        ...(filters?.environmentId ? { environmentId: filters.environmentId } : {}),
        ...(filters?.includeDeleted ? {} : { status: { not: 'DELETED' } }),
      },
      include: {
        environment: {
          select: {
            id: true,
            name: true,
            slug: true,
            project: { select: { id: true, name: true, slug: true } },
          },
        },
        allocation: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    return resources.map((resource) => this.stripPrivateResourceMetadata(resource));
  }

  async listEnvironmentResources(
    userId: string,
    workspaceId: string,
    projectId: string,
    environmentId: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId);
    await this.authz.requireEnvironment(workspaceId, projectId, environmentId);
    return this.listWorkspaceResources(userId, workspaceId, { projectId, environmentId });
  }

  async getResource(userId: string, workspaceId: string, resourceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const resource = await prisma.resource.findUnique({
      where: { workspaceId_id: { workspaceId, id: resourceId } },
      include: {
        environment: {
          select: {
            id: true,
            name: true,
            slug: true,
            status: true,
            project: { select: { id: true, name: true, slug: true, status: true } },
          },
        },
        allocation: true,
        operations: {
          orderBy: { createdAt: 'desc' },
          take: 20,
        },
      },
    });

    if (!resource) {
      throw new NotFoundException('Resource not found');
    }
    return this.stripPrivateResourceMetadata(resource);
  }

  private stripPrivateResourceMetadata<T extends { metadata: unknown }>(resource: T) {
    const metadata = resource.metadata;
    if (metadata === null || typeof metadata !== 'object' || !Object.hasOwn(metadata, 'smtpSettings')) {
      return resource;
    }
    const safeMetadata = { ...metadata };
    Reflect.deleteProperty(safeMetadata, 'smtpSettings');
    return { ...resource, metadata: safeMetadata };
  }

  private assertOperationScopeAccess(
    apiKey: { projectId: string | null; environmentId: string | null } | undefined,
    resource: { projectId: string; environmentId: string } | null | undefined,
  ) {
    if (!apiKey) return;
    if (apiKey.projectId && resource?.projectId !== apiKey.projectId) {
      throw new ForbiddenException('API key is restricted to a different project.');
    }
    if (apiKey.environmentId && resource?.environmentId !== apiKey.environmentId) {
      throw new ForbiddenException('API key is restricted to a different environment.');
    }
  }

  private toOperationDto(op: {
    id: string;
    workspaceId: string;
    resourceId: string;
    type: string;
    status: string;
    attemptCount: number;
    maxAttempts: number;
    errorCode: string | null;
    errorMessage: string | null;
    startedAt: Date | null;
    finishedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    resource?: {
      id: string;
      name: string;
      slug: string;
      type: string;
      status: string;
      projectId: string;
      environmentId: string;
      isSimulation: boolean;
    } | null;
  }) {
    return {
      id: op.id,
      workspaceId: op.workspaceId,
      resourceId: op.resourceId,
      type: op.type,
      status: op.status,
      attemptCount: op.attemptCount,
      maxAttempts: op.maxAttempts,
      errorCode: op.errorCode,
      errorMessage: op.errorMessage,
      startedAt: op.startedAt,
      finishedAt: op.finishedAt,
      completedAt: op.finishedAt,
      createdAt: op.createdAt,
      updatedAt: op.updatedAt,
      resource: op.resource
        ? {
            id: op.resource.id,
            name: op.resource.name,
            slug: op.resource.slug,
            type: op.resource.type,
            status: op.resource.status,
            projectId: op.resource.projectId,
            environmentId: op.resource.environmentId,
            isSimulation: op.resource.isSimulation,
          }
        : undefined,
    };
  }

  async listResourceOperations(
    userId: string,
    workspaceId: string,
    resourceId: string,
    apiKey?: { projectId: string | null; environmentId: string | null },
  ) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const resource = await prisma.resource.findUnique({
      where: { workspaceId_id: { workspaceId, id: resourceId } },
      select: { id: true, projectId: true, environmentId: true },
    });
    if (!resource) {
      throw new NotFoundException('Resource not found');
    }
    this.assertOperationScopeAccess(apiKey, resource);

    const rows = await prisma.resourceOperation.findMany({
      where: { workspaceId, resourceId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return rows.map((op) => this.toOperationDto(op));
  }

  async listWorkspaceOperations(
    userId: string,
    workspaceId: string,
    query?: {
      status?: string;
      type?: string;
      projectId?: string;
      environmentId?: string;
      limit?: number;
      cursor?: string;
    },
    apiKey?: { projectId: string | null; environmentId: string | null },
  ) {
    await this.authz.requireMembership(userId, workspaceId);
    if (apiKey?.projectId && query?.projectId && query.projectId !== apiKey.projectId) {
      throw new ForbiddenException('API key is restricted to a different project.');
    }
    if (apiKey?.environmentId && query?.environmentId && query.environmentId !== apiKey.environmentId) {
      throw new ForbiddenException('API key is restricted to a different environment.');
    }

    const effectiveProjectId = apiKey?.projectId ?? (query?.projectId?.trim() || undefined);
    const effectiveEnvId = apiKey?.environmentId ?? (query?.environmentId?.trim() || undefined);
    const limit = Math.min(Math.max(Number(query?.limit) || 25, 1), 100);

    const scopeWhere = {
      workspaceId,
      ...(effectiveProjectId || effectiveEnvId
        ? {
            resource: {
              ...(effectiveProjectId ? { projectId: effectiveProjectId } : {}),
              ...(effectiveEnvId ? { environmentId: effectiveEnvId } : {}),
            },
          }
        : {}),
    };

    const where = {
      ...scopeWhere,
      ...(query?.status?.trim() ? { status: query.status.trim() as never } : {}),
      ...(query?.type?.trim() ? { type: query.type.trim() as never } : {}),
    };

    const prisma = await this.databaseService.getVerifiedClient();
    const [rows, grouped] = await Promise.all([
      prisma.resourceOperation.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        ...(query?.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}),
        include: {
          resource: {
            select: {
              id: true,
              name: true,
              slug: true,
              type: true,
              status: true,
              projectId: true,
              environmentId: true,
              isSimulation: true,
            },
          },
        },
      }),
      prisma.resourceOperation.groupBy({
        by: ['status'],
        where: scopeWhere,
        _count: { _all: true },
      }),
    ]);

    const counts = { total: 0, active: 0, succeeded: 0, failed: 0 };
    for (const g of grouped) {
      const c = g._count._all;
      counts.total += c;
      if (g.status === 'PENDING' || g.status === 'RUNNING') counts.active += c;
      else if (g.status === 'SUCCEEDED') counts.succeeded += c;
      else if (g.status === 'FAILED') counts.failed += c;
    }

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor = hasMore ? pageRows[pageRows.length - 1]!.id : null;

    return {
      operations: pageRows.map((op) => this.toOperationDto(op)),
      nextCursor,
      counts,
    };
  }

  async getOperation(
    userId: string,
    workspaceId: string,
    operationId: string,
    apiKey?: { projectId: string | null; environmentId: string | null },
  ) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const op = await prisma.resourceOperation.findUnique({
      where: { workspaceId_id: { workspaceId, id: operationId } },
      include: {
        resource: {
          select: {
            id: true,
            name: true,
            slug: true,
            type: true,
            status: true,
            projectId: true,
            environmentId: true,
            isSimulation: true,
          },
        },
      },
    });
    if (!op) {
      throw new NotFoundException('Operation not found');
    }
    this.assertOperationScopeAccess(apiKey, op.resource);
    return this.toOperationDto(op);
  }

  async retryOperation(
    userId: string,
    workspaceId: string,
    operationId: string,
    idempotencyKey?: string,
    apiKey?: { projectId: string | null; environmentId: string | null },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const prisma = await this.databaseService.getVerifiedClient();
    const op = await prisma.resourceOperation.findUnique({
      where: { workspaceId_id: { workspaceId, id: operationId } },
      include: {
        resource: {
          select: { id: true, projectId: true, environmentId: true },
        },
      },
    });
    if (!op) {
      throw new NotFoundException('Operation not found');
    }
    this.assertOperationScopeAccess(apiKey, op.resource);
    if (op.status !== 'FAILED') {
      throw new BadRequestException(`Operation in status ${op.status} is not eligible for retry.`);
    }
    return this.retryResource(userId, workspaceId, op.resourceId, idempotencyKey, operationId);
  }

  async createResource(
    userId: string,
    workspaceId: string,
    projectId: string,
    environmentId: string,
    body: CreateResourceBody,
    idempotencyKey?: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const env = await this.authz.requireEnvironment(workspaceId, projectId, environmentId);
    const project = await this.authz.requireProject(workspaceId, projectId);

    if (project.status !== 'ACTIVE' || env.status !== 'ACTIVE') {
      throw new ConflictException(
        'Cannot create resources in an archived project or environment',
      );
    }

    const name = validateRequiredName(body.name, 'Resource name');
    const slug = normalizeAndValidateSlug(body.slug, name, 'Resource');
    const type = this.validateResourceType(body.type);
    const requestedProvider =
      typeof body.provider === 'string' && body.provider.trim()
        ? body.provider.trim().toUpperCase()
        : DEFAULT_PROVIDER_BY_RESOURCE_TYPE[type];

    let adapter;
    try {
      adapter = this.registry.resolveForType(type, requestedProvider);
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : 'Invalid provider');
    }

    const rawSpec =
      body.spec && typeof body.spec === 'object' && !Array.isArray(body.spec)
        ? (body.spec as ResourceSpecInput)
        : {};
    const spec = normalizeResourceSpec(type, rawSpec);

    const admission = await this.capacityAdmission.evaluate({
      workspaceId,
      provider: adapter.providerKey,
      resourceType: type,
      storageMb: spec.storageMb,
      memoryMb: spec.memoryMb,
      cpuMillicores: spec.cpuMillicores,
    });
    if (!admission.admitted) {
      throw new ConflictException(admission.reason ?? 'Capacity admission rejected request');
    }

    const requestHash = this.hashRequest({
      projectId,
      environmentId,
      name,
      slug,
      type,
      provider: adapter.providerKey,
      spec,
    });

    const prisma = await this.databaseService.getVerifiedClient();
    const txResult = await prisma
      .$transaction(async (tx) => {
        // Serialize quota checks & reservations per workspace
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))`;

        if (idempotencyKey) {
          const existingIdemp = await tx.idempotencyRecord.findUnique({
            where: {
              workspaceId_scope_key: {
                workspaceId,
                scope: 'POST_RESOURCE',
                key: idempotencyKey,
              },
            },
          });
          if (existingIdemp && existingIdemp.expiresAt > new Date()) {
            if (existingIdemp.requestHash !== requestHash) {
              throw new ConflictException(
                'Idempotency-Key was already used with a different request payload',
              );
            }
            return {
              replayed: true as const,
              response: existingIdemp.responseBody as Record<string, unknown>,
            };
          }
        }

        const entitlement = await this.ensureWorkspaceQuotaBaseline(tx, workspaceId);
        const quota = await tx.workspaceQuota.findUniqueOrThrow({
          where: {
            workspaceId_resourceType: { workspaceId, resourceType: type },
          },
        });

        // Enforce workspace administrative suspension
        const wsControl = await tx.workspaceAdminControl?.findUnique({
          where: { workspaceId },
          select: { status: true, suspensionReason: true },
        });
        if (wsControl?.status === 'SUSPENDED') {
          throw new ForbiddenException(
            `Workspace is administratively suspended${wsControl.suspensionReason ? `: ${wsControl.suspensionReason}` : '.'}`,
          );
        }

        // Enforce global service availability controls
        const svcAvailability = await tx.serviceAvailabilityConfig?.findUnique({
          where: { resourceType: type },
          select: { state: true, message: true },
        });
        if (svcAvailability && svcAvailability.state !== 'AVAILABLE') {
          throw new ServiceUnavailableException(
            svcAvailability.message ||
              `Service ${type} is currently ${svcAvailability.state.replace(/_/g, ' ').toLowerCase()}.`,
          );
        }

        // Enforce beta emergency freeze & production feature gates
        const betaCtrl = await tx.platformBetaControl?.findUnique({ where: { key: 'global' } });
        if (betaCtrl?.emergencyAdmissionFrozen) {
          throw new ServiceUnavailableException(
            'New resource provisioning is temporarily frozen by platform administration.',
          );
        }
        const gates = (betaCtrl?.featureGatesJson ?? {}) as Record<string, unknown>;
        const gateKeyMap: Record<string, string> = {
          OBJECT_STORAGE: 'objectStorage',
          POSTGRESQL: 'postgresql',
          APP_AUTH: 'appAuth',
          STATIC_SITE: 'staticHosting',
          CONTAINER_APP: 'containerHosting',
          CACHE_INSTANCE: 'cache',
          MESSAGE_QUEUE: 'queues',
          SCHEDULED_JOB: 'schedules',
        };
        const gateKey = gateKeyMap[type];
        if (gateKey && gates[gateKey] === false) {
          throw new ServiceUnavailableException(
            `Service ${type} provisioning is currently disabled by production feature gate.`,
          );
        }

        // Apply active, non-expired entitlement overrides
        const now = new Date();
        const overrides =
          (await tx.workspaceEntitlementOverride?.findMany({
            where: {
              workspaceId,
              isActive: true,
              OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
            },
            orderBy: { createdAt: 'desc' },
          })) ?? [];

        let effectiveMaxTotalResources = entitlement.maxTotalResources;
        let effectiveMaxCount = quota.maxCount;
        let effectiveMaxStorageMb = quota.maxStorageMb;
        let effectiveMaxMemoryMb = quota.maxMemoryMb;
        let effectiveMaxCpu = quota.maxCpuMillicores;

        for (const ov of overrides) {
          if (ov.resourceType === null && ov.maxTotalResources !== null) {
            effectiveMaxTotalResources = ov.maxTotalResources;
            break;
          }
        }
        for (const ov of overrides) {
          if (ov.resourceType === type) {
            if (ov.maxCount !== null) effectiveMaxCount = ov.maxCount;
            if (ov.maxStorageMb !== null) effectiveMaxStorageMb = ov.maxStorageMb;
            if (ov.maxMemoryMb !== null) effectiveMaxMemoryMb = ov.maxMemoryMb;
            if (ov.maxCpuMillicores !== null) effectiveMaxCpu = ov.maxCpuMillicores;
            break;
          }
        }

        // Enforce global platform capacity limits
        const globalCap = await tx.platformCapacityConfig?.findUnique({
          where: { resourceType: type },
        });
        if (globalCap) {
          const globalAllocs = await tx.resourceAllocation.findMany({
            where: { resourceType: type, active: true },
            select: { count: true, storageMb: true, memoryMb: true, cpuMillicores: true },
          });
          const gCount = globalAllocs.reduce((acc, a) => acc + a.count, 0);
          const gStorage = globalAllocs.reduce((acc, a) => acc + a.storageMb, 0);
          const gMemory = globalAllocs.reduce((acc, a) => acc + a.memoryMb, 0);
          const gCpu = globalAllocs.reduce((acc, a) => acc + a.cpuMillicores, 0);
          if (gCount + 1 > globalCap.maxGlobalCount) {
            throw new ConflictException(
              `Global platform capacity reached for ${type} (${gCount}/${globalCap.maxGlobalCount})`,
            );
          }
          if (globalCap.maxGlobalStorageMb > 0 && gStorage + spec.storageMb > globalCap.maxGlobalStorageMb) {
            throw new ConflictException(
              `Global platform storage capacity reached for ${type} (${gStorage}/${globalCap.maxGlobalStorageMb} MiB; requested ${spec.storageMb} MiB)`,
            );
          }
          if (globalCap.maxGlobalMemoryMb > 0 && gMemory + spec.memoryMb > globalCap.maxGlobalMemoryMb) {
            throw new ConflictException(
              `Global platform memory capacity reached for ${type} (${gMemory}/${globalCap.maxGlobalMemoryMb} MiB; requested ${spec.memoryMb} MiB)`,
            );
          }
          if (globalCap.maxGlobalCpuMillicores > 0 && gCpu + spec.cpuMillicores > globalCap.maxGlobalCpuMillicores) {
            throw new ConflictException(
              `Global platform CPU capacity reached for ${type} (${gCpu}/${globalCap.maxGlobalCpuMillicores}m; requested ${spec.cpuMillicores}m)`,
            );
          }
        }

        const activeAllocations = await tx.resourceAllocation.findMany({
          where: { workspaceId, active: true },
        });

        const totalActiveCount = activeAllocations.reduce((acc, a) => acc + a.count, 0);
        if (totalActiveCount + 1 > effectiveMaxTotalResources) {
          throw new ConflictException(
            `Workspace total resource quota exceeded (${totalActiveCount}/${effectiveMaxTotalResources})`,
          );
        }

        const typeAllocs = activeAllocations.filter((a) => a.resourceType === type);
        const usedCount = typeAllocs.reduce((acc, a) => acc + a.count, 0);
        const usedStorageMb = typeAllocs.reduce((acc, a) => acc + a.storageMb, 0);
        const usedMemoryMb = typeAllocs.reduce((acc, a) => acc + a.memoryMb, 0);
        const usedCpu = typeAllocs.reduce((acc, a) => acc + a.cpuMillicores, 0);

        if (usedCount + 1 > effectiveMaxCount) {
          throw new ConflictException(
            `Quota exceeded for ${type}: count ${usedCount + 1} > limit ${effectiveMaxCount}`,
          );
        }
        if (usedStorageMb + spec.storageMb > effectiveMaxStorageMb) {
          throw new ConflictException(
            `Quota exceeded for ${type}: storage ${usedStorageMb + spec.storageMb} MiB > limit ${effectiveMaxStorageMb} MiB`,
          );
        }
        if (usedMemoryMb + spec.memoryMb > effectiveMaxMemoryMb) {
          throw new ConflictException(
            `Quota exceeded for ${type}: memory ${usedMemoryMb + spec.memoryMb} MiB > limit ${effectiveMaxMemoryMb} MiB`,
          );
        }
        if (usedCpu + spec.cpuMillicores > effectiveMaxCpu) {
          throw new ConflictException(
            `Quota exceeded for ${type}: CPU ${usedCpu + spec.cpuMillicores} mCPU > limit ${effectiveMaxCpu} mCPU`,
          );
        }

        const resource = await tx.resource.create({
          data: {
            workspaceId,
            projectId,
            environmentId,
            name,
            slug,
            type,
            provider: adapter.providerKey,
            isSimulation: adapter.isSimulation,
            status: 'PROVISIONING',
            spec: spec as never,
            metadata: {
              simulationLabel: adapter.isSimulation ? 'Development Simulation' : undefined,
            } as never,
            createdByUserId: userId,
          },
        });

        const operation = await tx.resourceOperation.create({
          data: {
            workspaceId,
            resourceId: resource.id,
            type: 'PROVISION',
            status: 'PENDING',
            idempotencyKey: idempotencyKey ?? null,
            payload: { spec } as never,
            requestedByUserId: userId,
          },
        });

        await tx.resourceAllocation.create({
          data: {
            workspaceId,
            resourceId: resource.id,
            resourceType: type,
            count: 1,
            storageMb: spec.storageMb,
            memoryMb: spec.memoryMb,
            cpuMillicores: spec.cpuMillicores,
            active: true,
          },
        });

        await tx.usageEvent.create({
          data: {
            workspaceId,
            resourceId: resource.id,
            resourceType: type,
            eventType: 'ALLOCATION_RESERVED',
            countDelta: 1,
            storageMbDelta: spec.storageMb,
            memoryMbDelta: spec.memoryMb,
            cpuMillicoresDelta: spec.cpuMillicores,
            metadata: {
              operationId: operation.id,
              provider: adapter.providerKey,
              isSimulation: adapter.isSimulation,
            } as never,
          },
        });

        const jobPayload: ResourceOperationJobPayload = {
          workspaceId,
          resourceId: resource.id,
          operationId: operation.id,
          operationType: 'PROVISION',
        };

        const outboxEvent = await tx.outboxEvent.create({
          data: {
            workspaceId,
            aggregateType: 'ResourceOperation',
            aggregateId: operation.id,
            eventType: OUTBOX_EVENT_TYPES.PROVISION_REQUESTED,
            payload: jobPayload as never,
          },
        });

        await this.audit.record(tx, {
          workspaceId,
          actorUserId: userId,
          action: 'resource.created',
          targetType: 'resource',
          targetId: resource.id,
          metadata: {
            name: resource.name,
            slug: resource.slug,
            type: resource.type,
            provider: resource.provider,
            isSimulation: resource.isSimulation,
            operationId: operation.id,
          },
        });

        const response = { resource, operation };

        if (idempotencyKey) {
          await tx.idempotencyRecord.upsert({
            where: {
              workspaceId_scope_key: {
                workspaceId,
                scope: 'POST_RESOURCE',
                key: idempotencyKey,
              },
            },
            update: {
              requestHash,
              statusCode: 202,
              responseBody: response as never,
              expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
            },
            create: {
              workspaceId,
              scope: 'POST_RESOURCE',
              key: idempotencyKey,
              requestHash,
              statusCode: 202,
              responseBody: response as never,
              expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
            },
          });
        }

        return {
          replayed: false as const,
          response,
          outboxEventId: outboxEvent.id,
          jobPayload,
        };
      })
      .catch((err) => {
        if (isUniqueConstraintError(err)) {
          throw new ConflictException(
            'An active resource with this slug already exists in the environment',
          );
        }
        throw err;
      });

    if (!txResult.replayed) {
      await this.bestEffortDispatch(txResult.outboxEventId, txResult.jobPayload);
    }

    return txResult.response;
  }

  async retryResource(
    userId: string,
    workspaceId: string,
    resourceId: string,
    idempotencyKey?: string,
    operationId?: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const prisma = await this.databaseService.getVerifiedClient();
    const requestHash = this.hashRequest({ resourceId, action: 'RETRY', ...(operationId && { operationId }) });

    const txResult = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))`;

      if (idempotencyKey) {
        const existingIdemp = await tx.idempotencyRecord.findUnique({
          where: {
            workspaceId_scope_key: {
              workspaceId,
              scope: 'RETRY_RESOURCE',
              key: idempotencyKey,
            },
          },
        });
        if (existingIdemp && existingIdemp.expiresAt > new Date()) {
          if (existingIdemp.requestHash !== requestHash) {
            throw new ConflictException('Idempotency-Key reused with different request');
          }
          return {
            replayed: true as const,
            response: existingIdemp.responseBody as Record<string, unknown>,
          };
        }
      }

      const existing = await tx.resource.findUnique({
        where: { workspaceId_id: { workspaceId, id: resourceId } },
      });
      if (!existing) {
        throw new NotFoundException('Resource not found');
      }

      if (existing.status !== 'FAILED' && existing.status !== 'DELETION_FAILED') {
        throw new ConflictException(
          `Resource in status ${existing.status} cannot be retried`,
        );
      }

      const isDeleteRetry = existing.status === 'DELETION_FAILED';
      const nextResourceStatus = isDeleteRetry ? 'DELETING' : 'PROVISIONING';
      const nextOpType = isDeleteRetry ? 'RETRY_DEPROVISION' : 'RETRY_PROVISION';

      if (operationId) {
        const latest = await tx.resourceOperation.findFirst({
          where: {
            workspaceId,
            resourceId,
            type: { in: isDeleteRetry ? ['DEPROVISION', 'RETRY_DEPROVISION'] : ['PROVISION', 'RETRY_PROVISION'] },
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { id: true, status: true },
        });
        if (latest?.id !== operationId || latest.status !== 'FAILED') {
          throw new ConflictException('Retry the latest failed operation for this resource.');
        }
      }
      const resource = await tx.resource.update({
        where: { id: existing.id },
        data: {
          status: nextResourceStatus,
          errorCode: null,
          errorMessage: null,
        },
      });

      const operation = await tx.resourceOperation.create({
        data: {
          workspaceId,
          resourceId: resource.id,
          type: nextOpType,
          status: 'PENDING',
          idempotencyKey: idempotencyKey ?? null,
          requestedByUserId: userId,
        },
      });

      const jobPayload: ResourceOperationJobPayload = {
        workspaceId,
        resourceId: resource.id,
        operationId: operation.id,
        operationType: nextOpType,
      };

      const outboxEvent = await tx.outboxEvent.create({
        data: {
          workspaceId,
          aggregateType: 'ResourceOperation',
          aggregateId: operation.id,
          eventType: isDeleteRetry
            ? OUTBOX_EVENT_TYPES.DEPROVISION_REQUESTED
            : OUTBOX_EVENT_TYPES.PROVISION_REQUESTED,
          payload: jobPayload as never,
        },
      });

      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'resource.retried',
        targetType: 'resource',
        targetId: resource.id,
        metadata: { operationId: operation.id, operationType: nextOpType },
      });

      const response = { resource, operation };

      if (idempotencyKey) {
        const key = { workspaceId, scope: 'RETRY_RESOURCE', key: idempotencyKey };
        const result = {
          requestHash,
          statusCode: 202,
          responseBody: response as never,
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        };
        await tx.idempotencyRecord.upsert({
          where: { workspaceId_scope_key: key },
          create: { ...key, ...result },
          update: result,
        });
      }

      return {
        replayed: false as const,
        response,
        outboxEventId: outboxEvent.id,
        jobPayload,
      };
    });

    if (!txResult.replayed) {
      await this.bestEffortDispatch(txResult.outboxEventId, txResult.jobPayload);
    }

    return txResult.response;
  }

  async deleteResource(
    userId: string,
    workspaceId: string,
    resourceId: string,
    idempotencyKey?: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const prisma = await this.databaseService.getVerifiedClient();
    const requestHash = this.hashRequest({ resourceId, action: 'DELETE' });

    const txResult = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${workspaceId}))`;

      if (idempotencyKey) {
        const existingIdemp = await tx.idempotencyRecord.findUnique({
          where: {
            workspaceId_scope_key: {
              workspaceId,
              scope: 'DELETE_RESOURCE',
              key: idempotencyKey,
            },
          },
        });
        if (existingIdemp && existingIdemp.expiresAt > new Date()) {
          if (existingIdemp.requestHash !== requestHash) {
            throw new ConflictException('Idempotency-Key reused with different request');
          }
          return {
            replayed: true as const,
            response: existingIdemp.responseBody as Record<string, unknown>,
          };
        }
      }

      const existing = await tx.resource.findUnique({
        where: { workspaceId_id: { workspaceId, id: resourceId } },
      });
      if (!existing) {
        throw new NotFoundException('Resource not found');
      }

      if (existing.status === 'DELETED') {
        return {
          replayed: true as const,
          response: { resource: existing, alreadyDeleted: true },
        };
      }

      if (existing.status === 'DELETING') {
        const latestOp = await tx.resourceOperation.findFirst({
          where: { workspaceId, resourceId: existing.id },
          orderBy: { createdAt: 'desc' },
        });
        return {
          replayed: true as const,
          response: { resource: existing, operation: latestOp },
        };
      }

      const resource = await tx.resource.update({
        where: { id: existing.id },
        data: {
          status: 'DELETING',
          errorCode: null,
          errorMessage: null,
        },
      });

      const operation = await tx.resourceOperation.create({
        data: {
          workspaceId,
          resourceId: resource.id,
          type: 'DEPROVISION',
          status: 'PENDING',
          idempotencyKey: idempotencyKey ?? null,
          requestedByUserId: userId,
        },
      });

      const jobPayload: ResourceOperationJobPayload = {
        workspaceId,
        resourceId: resource.id,
        operationId: operation.id,
        operationType: 'DEPROVISION',
      };

      const outboxEvent = await tx.outboxEvent.create({
        data: {
          workspaceId,
          aggregateType: 'ResourceOperation',
          aggregateId: operation.id,
          eventType: OUTBOX_EVENT_TYPES.DEPROVISION_REQUESTED,
          payload: jobPayload as never,
        },
      });

      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'resource.delete_requested',
        targetType: 'resource',
        targetId: resource.id,
        metadata: { operationId: operation.id },
      });

      const response = { resource, operation };

      if (idempotencyKey) {
        const key = { workspaceId, scope: 'DELETE_RESOURCE', key: idempotencyKey };
        const result = {
          requestHash,
          statusCode: 202,
          responseBody: response as never,
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        };
        await tx.idempotencyRecord.upsert({
          where: { workspaceId_scope_key: key },
          create: { ...key, ...result },
          update: result,
        });
      }

      return {
        replayed: false as const,
        response,
        outboxEventId: outboxEvent.id,
        jobPayload,
      };
    });

    if (!txResult.replayed) {
      await this.bestEffortDispatch(txResult.outboxEventId, txResult.jobPayload);
    }

    return txResult.response;
  }

  async getEntitlements(userId: string, workspaceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const entitlement = await prisma.$transaction((tx) =>
      this.ensureWorkspaceQuotaBaseline(tx, workspaceId),
    );
    return {
      entitlement,
      providers: this.registry.listProviders(),
    };
  }

  async getQuotas(userId: string, workspaceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();

    const { entitlement, quotas, activeAllocations } = await prisma.$transaction(async (tx) => {
      const ent = await this.ensureWorkspaceQuotaBaseline(tx, workspaceId);
      const q = await tx.workspaceQuota.findMany({
        where: { workspaceId },
        orderBy: { resourceType: 'asc' },
      });
      const allocs = await tx.resourceAllocation.findMany({
        where: { workspaceId, active: true },
      });
      return { entitlement: ent, quotas: q, activeAllocations: allocs };
    });

    const totalReserved = activeAllocations.reduce((sum, a) => sum + a.count, 0);

    const items = quotas.map((q) => {
      const ofType = activeAllocations.filter((a) => a.resourceType === q.resourceType);
      const reservedCount = ofType.reduce((s, a) => s + a.count, 0);
      const reservedStorageMb = ofType.reduce((s, a) => s + a.storageMb, 0);
      const reservedMemoryMb = ofType.reduce((s, a) => s + a.memoryMb, 0);
      const reservedCpuMillicores = ofType.reduce((s, a) => s + a.cpuMillicores, 0);
      return {
        resourceType: q.resourceType,
        label: FREE_TIER_QUOTA_DEFAULTS[q.resourceType as ProvisionableResourceType].label,
        limits: {
          maxCount: q.maxCount,
          maxStorageMb: q.maxStorageMb,
          maxMemoryMb: q.maxMemoryMb,
          maxCpuMillicores: q.maxCpuMillicores,
        },
        reserved: {
          count: reservedCount,
          storageMb: reservedStorageMb,
          memoryMb: reservedMemoryMb,
          cpuMillicores: reservedCpuMillicores,
        },
        remaining: {
          count: Math.max(0, q.maxCount - reservedCount),
          storageMb: Math.max(0, q.maxStorageMb - reservedStorageMb),
          memoryMb: Math.max(0, q.maxMemoryMb - reservedMemoryMb),
          cpuMillicores: Math.max(0, q.maxCpuMillicores - reservedCpuMillicores),
        },
      };
    });

    return {
      tier: entitlement.tier,
      simulationOnly: entitlement.simulationOnly,
      totalResources: {
        reserved: totalReserved,
        limit: entitlement.maxTotalResources,
        remaining: Math.max(0, entitlement.maxTotalResources - totalReserved),
      },
      quotas: items,
    };
  }

  async getUsage(userId: string, workspaceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const quotaSummary = await this.getQuotas(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const events = await prisma.usageEvent.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    return {
      usageBasis: 'RESERVED_ALLOCATIONS',
      isSimulation: true,
      simulationNotice:
        'Reserved allocation metrics only (Development Simulation). Live metering and billing are not enabled.',
      summary: quotaSummary,
      events: events.map((e) => ({
        ...e,
        quantity: e.quantity !== null && e.quantity !== undefined ? e.quantity.toString() : null,
      })),
    };
  }

  async getServiceAvailability(userId: string, workspaceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const rows =
      (await prisma.serviceAvailabilityConfig?.findMany({
        orderBy: { resourceType: 'asc' },
      })) ?? [];
    return rows;
  }
}
