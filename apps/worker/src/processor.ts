import { VerifiedPrismaClient } from '@cloud/database';
import {
  OUTBOX_EVENT_TYPES,
  ProviderRegistry,
  ProvisionableResourceType,
  ProvisioningError,
  RESOURCE_JOB_NAMES,
  ResourceOperationJobPayload,
  ResourceSpecInput,
  derivePostgresIdentifiers,
  deriveSitePaths,
  loadStaticHostingConfigFromEnv,
  syncCoreDnsZoneFile,
} from '@cloud/provisioning';

export class UnrecoverableOperationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnrecoverableOperationError';
  }
}

export interface JobEnqueuer {
  enqueueOperation(payload: ResourceOperationJobPayload): Promise<void>;
}

export class ResourceOperationProcessor {
  constructor(
    private readonly prisma: VerifiedPrismaClient,
    private readonly registry: ProviderRegistry,
    private readonly enqueuer?: JobEnqueuer,
  ) {}

  async processOperation(payload: ResourceOperationJobPayload): Promise<{ outcome: string }> {
    const existingOp = await this.prisma.resourceOperation.findUnique({
      where: { id: payload.operationId },
      include: { resource: true },
    });

    if (!existingOp || !existingOp.resource) {
      return { outcome: 'SKIPPED_NOT_FOUND' };
    }

    if (existingOp.status === 'SUCCEEDED' || existingOp.status === 'CANCELLED') {
      return { outcome: 'SKIPPED_ALREADY_TERMINAL' };
    }

    const isProvisionOp =
      existingOp.type === 'PROVISION' || existingOp.type === 'RETRY_PROVISION';
    const isDeprovisionOp =
      existingOp.type === 'DEPROVISION' || existingOp.type === 'RETRY_DEPROVISION';

    if (isProvisionOp && existingOp.resource.status === 'READY') {
      await this.prisma.resourceOperation.update({
        where: { id: existingOp.id },
        data: { status: 'SUCCEEDED', finishedAt: new Date() },
      });
      return { outcome: 'SKIPPED_ALREADY_READY' };
    }

    if (isDeprovisionOp && existingOp.resource.status === 'DELETED') {
      await this.prisma.resourceOperation.update({
        where: { id: existingOp.id },
        data: { status: 'SUCCEEDED', finishedAt: new Date() },
      });
      return { outcome: 'SKIPPED_ALREADY_DELETED' };
    }

    const claimed = await this.prisma.resourceOperation.updateMany({
      where: {
        id: existingOp.id,
        status: { in: ['PENDING', 'FAILED'] },
      },
      data: {
        status: 'RUNNING',
        attemptCount: { increment: 1 },
        startedAt: existingOp.startedAt ?? new Date(),
      },
    });

    if (claimed.count === 0) {
      return { outcome: 'SKIPPED_ALREADY_CLAIMED' };
    }

    const operation = await this.prisma.resourceOperation.findUniqueOrThrow({
      where: { id: existingOp.id },
      include: { resource: true },
    });
    const resource = operation.resource;
    const spec = (resource.spec ?? {}) as ResourceSpecInput;

    const adapter = this.registry.resolveForType(
      resource.type as ProvisionableResourceType,
      resource.provider,
    );

    const attempt = { id: operation.id, status: 'RUNNING' as const, attemptCount: operation.attemptCount };
    const withHeartbeat = async <T>(run: () => Promise<T>): Promise<T> => {
      let renewing = false;
      const heartbeat = setInterval(() => {
        if (renewing) return;
        renewing = true;
        void this.prisma.resourceOperation.updateMany({ where: attempt, data: { updatedAt: new Date() } })
          .catch(() => undefined)
          .finally(() => { renewing = false; });
      }, 15_000);
      heartbeat.unref();
      try {
        return await run();
      } finally {
        clearInterval(heartbeat);
      }
    };
    if (isProvisionOp) {
      try {
        const result = await withHeartbeat(() => adapter.provision({
          workspaceId: resource.workspaceId,
          projectId: resource.projectId,
          environmentId: resource.environmentId,
          resourceId: resource.id,
          operationId: operation.id,
          name: resource.name,
          slug: resource.slug,
          type: resource.type as ProvisionableResourceType,
          spec,
          attemptNumber: operation.attemptCount,
        }));

        const committed = await this.prisma.$transaction(async (tx) => {
          const owned = await tx.resourceOperation.updateMany({ where: attempt, data: { updatedAt: new Date() } });
          if (owned.count !== 1) return false;
          await tx.resource.update({
            where: { id: resource.id },
            data: {
              status: 'READY',
              providerRef: result.providerRef,
              metadata: result.metadata as never,
              errorCode: null,
              errorMessage: null,
            },
          });

          await tx.resourceOperation.update({
            where: { id: operation.id },
            data: {
              status: 'SUCCEEDED',
              result: result.metadata as never,
              errorCode: null,
              errorMessage: null,
              finishedAt: new Date(),
            },
          });

          if (
            resource.type === 'OBJECT_STORAGE' &&
            !result.isSimulation &&
            result.provider === 'SEAWEEDFS'
          ) {
            const allocatedMb = BigInt(Math.max(1, Number(spec.storageMb ?? 256)));
            await tx.storageBucket.upsert({
              where: { resourceId: resource.id },
              update: {
                physicalBucket: result.providerRef,
                provider: result.provider,
                allocatedBytes: allocatedMb * 1024n * 1024n,
                accessMode: 'PRIVATE',
              },
              create: {
                workspaceId: resource.workspaceId,
                resourceId: resource.id,
                physicalBucket: result.providerRef,
                provider: result.provider,
                allocatedBytes: allocatedMb * 1024n * 1024n,
                accessMode: 'PRIVATE',
              },
            });
          }

          if (
            resource.type === 'POSTGRESQL' &&
            !result.isSimulation &&
            result.provider === 'POSTGRESQL'
          ) {
            const allocatedMb = BigInt(Math.max(64, Number(spec.storageMb ?? 256)));
            const ids = derivePostgresIdentifiers(resource.id);
            const meta = result.metadata as { host?: string; port?: number; sslMode?: string };
            const dbInst = await tx.databaseInstance.upsert({
              where: { resourceId: resource.id },
              update: {
                physicalDatabase: ids.physicalDatabase,
                ownerRole: ids.ownerRole,
                loginRole: ids.loginRole,
                host: meta.host ?? '127.0.0.1',
                port: meta.port ?? 5433,
                allocatedBytes: allocatedMb * 1024n * 1024n,
                sslMode: meta.sslMode ?? 'disable',
              },
              create: {
                workspaceId: resource.workspaceId,
                resourceId: resource.id,
                physicalDatabase: ids.physicalDatabase,
                ownerRole: ids.ownerRole,
                loginRole: ids.loginRole,
                provider: result.provider,
                host: meta.host ?? '127.0.0.1',
                port: meta.port ?? 5433,
                allocatedBytes: allocatedMb * 1024n * 1024n,
                connectionLimit: 5,
                sslMode: meta.sslMode ?? 'disable',
              },
            });

            if (result.encryptedCredential) {
              await tx.databaseCredentialDelivery.create({
                data: {
                  workspaceId: resource.workspaceId,
                  databaseId: dbInst.id,
                  credentialVersion: dbInst.credentialVersion,
                  encryptedPassword: result.encryptedCredential,
                  expiresAt: new Date(Date.now() + 30 * 60 * 1000),
                },
              });
            }
          }

          if (
            resource.type === 'APP_AUTH' &&
            !result.isSimulation &&
            result.provider === 'KEYCLOAK'
          ) {
            const meta = result.metadata as {
              realmName: string;
              issuerUrl: string;
              discoveryUrl: string;
              jwksUrl: string;
              initialClientId: string;
              initialClientUuid: string;
              defaultRedirectUris: string[];
              defaultWebOrigins: string[];
            };

            const authInst = await tx.authInstance.upsert({
              where: { resourceId: resource.id },
              update: {
                realmName: meta.realmName,
                displayName: resource.name,
                issuerUrl: meta.issuerUrl,
                discoveryUrl: meta.discoveryUrl,
                jwksUrl: meta.jwksUrl,
              },
              create: {
                workspaceId: resource.workspaceId,
                resourceId: resource.id,
                realmName: meta.realmName,
                provider: result.provider,
                displayName: resource.name,
                issuerUrl: meta.issuerUrl,
                discoveryUrl: meta.discoveryUrl,
                jwksUrl: meta.jwksUrl,
              },
            });

            await tx.authClient.upsert({
              where: {
                authInstanceId_clientId: {
                  authInstanceId: authInst.id,
                  clientId: meta.initialClientId,
                },
              },
              update: {
                keycloakClientUuid: meta.initialClientUuid,
              },
              create: {
                workspaceId: resource.workspaceId,
                authInstanceId: authInst.id,
                clientId: meta.initialClientId,
                keycloakClientUuid: meta.initialClientUuid,
                name: `${resource.name} Web Client`,
                clientType: 'PUBLIC_PKCE',
                redirectUris: meta.defaultRedirectUris as never,
                webOrigins: meta.defaultWebOrigins as never,
              },
            });
          }

          if (
            resource.type === 'STATIC_SITE' &&
            !result.isSimulation &&
            result.provider === 'STATIC_HOSTING'
          ) {
            const meta = result.metadata as {
              subdomainLabel: string;
              defaultHostname: string;
              spaMode?: boolean;
            };
            const site = await tx.staticSite.upsert({
              where: { resourceId: resource.id },
              update: {
                subdomainLabel: meta.subdomainLabel,
                defaultHostname: meta.defaultHostname,
              },
              create: {
                workspaceId: resource.workspaceId,
                resourceId: resource.id,
                subdomainLabel: meta.subdomainLabel,
                defaultHostname: meta.defaultHostname,
                provider: result.provider,
                spaMode: meta.spaMode ?? true,
              },
            });
            await tx.siteDomain.upsert({
              where: { hostname: meta.defaultHostname },
              update: { status: 'ACTIVE', isPrimary: true },
              create: {
                workspaceId: resource.workspaceId,
                siteId: site.id,
                hostname: meta.defaultHostname,
                isPrimary: true,
                isCustom: false,
                status: 'ACTIVE',
                verifiedAt: new Date(),
              },
            });
          }

          if (
            resource.type === 'CONTAINER_APP' &&
            !result.isSimulation &&
            result.provider === 'CONTAINER_HOSTING'
          ) {
            const meta = result.metadata as {
              subdomainLabel: string;
              defaultHostname: string;
              workloadType?: string;
              approvedImageKey: string;
              imageReference: string;
              imageDigest: string;
              containerPort: number;
              healthCheckPath: string;
              deploymentId: string;
              containerId: string;
              containerName: string;
            };
            const workloadType = meta.workloadType === 'BACKGROUND_WORKER' ? 'BACKGROUND_WORKER' : 'WEB_SERVICE';
            const app = await tx.containerApplication.upsert({
              where: { resourceId: resource.id },
              update: {
                subdomainLabel: meta.subdomainLabel,
                defaultHostname: meta.defaultHostname,
                workloadType,
                ...(Array.isArray((meta as Record<string, unknown>).entrypointJson)
                  ? { entrypointJson: (meta as Record<string, unknown>).entrypointJson as string[] }
                  : {}),
                ...(Array.isArray((meta as Record<string, unknown>).commandJson)
                  ? { commandJson: (meta as Record<string, unknown>).commandJson as string[] }
                  : {}),
                ...(typeof (meta as Record<string, unknown>).healthHeartbeatPath === 'string'
                  ? { healthHeartbeatPath: (meta as Record<string, unknown>).healthHeartbeatPath as string }
                  : {}),
                ...(typeof (meta as Record<string, unknown>).healthHeartbeatMaxAgeSec === 'number'
                  ? { healthHeartbeatMaxAgeSec: (meta as Record<string, unknown>).healthHeartbeatMaxAgeSec as number }
                  : {}),
                approvedImageKey: meta.approvedImageKey,
                imageReference: meta.imageReference,
                imageDigest: meta.imageDigest,
                containerPort: meta.containerPort,
                healthCheckPath: meta.healthCheckPath,
                runtimeState: 'RUNNING',
                healthStatus: 'HEALTHY',
                activeContainerId: meta.containerId,
                activeContainerName: meta.containerName,
                errorCode: null,
                errorMessage: null,
              },
              create: {
                workspaceId: resource.workspaceId,
                resourceId: resource.id,
                projectId: resource.projectId,
                environmentId: resource.environmentId,
                subdomainLabel: meta.subdomainLabel,
                defaultHostname: meta.defaultHostname,
                workloadType,
                ...(Array.isArray((meta as Record<string, unknown>).entrypointJson)
                  ? { entrypointJson: (meta as Record<string, unknown>).entrypointJson as string[] }
                  : {}),
                ...(Array.isArray((meta as Record<string, unknown>).commandJson)
                  ? { commandJson: (meta as Record<string, unknown>).commandJson as string[] }
                  : {}),
                ...(typeof (meta as Record<string, unknown>).healthHeartbeatPath === 'string'
                  ? { healthHeartbeatPath: (meta as Record<string, unknown>).healthHeartbeatPath as string }
                  : {}),
                ...(typeof (meta as Record<string, unknown>).healthHeartbeatMaxAgeSec === 'number'
                  ? { healthHeartbeatMaxAgeSec: (meta as Record<string, unknown>).healthHeartbeatMaxAgeSec as number }
                  : {}),
                approvedImageKey: meta.approvedImageKey,
                imageReference: meta.imageReference,
                imageDigest: meta.imageDigest,
                containerPort: meta.containerPort,
                healthCheckPath: meta.healthCheckPath,
                runtimeState: 'RUNNING',
                healthStatus: 'HEALTHY',
                activeContainerId: meta.containerId,
                activeContainerName: meta.containerName,
              },
            });

            const existingDep = await tx.containerDeployment.findFirst({
              where: { applicationId: app.id, versionNumber: 1 },
            });
            const dep =
              existingDep ??
              (await tx.containerDeployment.create({
                data: {
                  workspaceId: resource.workspaceId,
                  applicationId: app.id,
                  versionNumber: 1,
                  status: 'READY',
                  approvedImageKey: meta.approvedImageKey,
                  imageReference: meta.imageReference,
                  imageDigest: meta.imageDigest,
                  containerPort: meta.containerPort,
                  healthCheckPath: meta.healthCheckPath,
                  containerId: meta.containerId,
                  containerName: meta.containerName,
                  envSnapshotJson: {},
                  configSnapshotJson: {
                    cpuMillicoresLimit: 250,
                    memoryMbLimit: 256,
                    pidsLimit: 64,
                    tmpfsMbLimit: 32,
                  },
                  startedAt: new Date(),
                  readyAt: new Date(),
                },
              }));

            await tx.containerApplication.update({
              where: { id: app.id },
              data: { activeDeploymentId: dep.id },
            });

            if (workloadType !== 'BACKGROUND_WORKER') {
              await tx.containerDomain.upsert({
                where: { hostname: meta.defaultHostname },
                update: { status: 'ACTIVE', isPrimary: true },
                create: {
                  workspaceId: resource.workspaceId,
                  applicationId: app.id,
                  hostname: meta.defaultHostname,
                  isPrimary: true,
                  status: 'ACTIVE',
                },
              });
            }
          } else if (resource.type === 'CACHE_INSTANCE' && !result.isSimulation) {
            const spec = (resource.spec ?? {}) as { memoryMb?: number };
            const maxMemoryBytes = BigInt((spec.memoryMb && spec.memoryMb > 0 ? spec.memoryMb : 16) * 1024 * 1024);
            await tx.cacheInstance.upsert({
              where: { resourceId: resource.id },
              update: {},
              create: {
                workspaceId: resource.workspaceId,
                resourceId: resource.id,
                maxKeys: 1000,
                maxMemoryBytes,
                defaultTtlSeconds: 3600,
              },
            });
          } else if (resource.type === 'MESSAGE_QUEUE' && !result.isSimulation) {
            await tx.messageQueue.upsert({
              where: { resourceId: resource.id },
              update: {},
              create: {
                workspaceId: resource.workspaceId,
                resourceId: resource.id,
                maxDepth: 1000,
                maxPayloadBytes: 65536,
              },
            });
          } else if (resource.type === 'SCHEDULED_JOB' && !result.isSimulation) {
            const spec = (resource.spec ?? {}) as {
              cronExpression?: string;
              timezone?: string;
              targetQueueId?: string;
              targetJobName?: string;
              targetPayloadJson?: unknown;
              nextRunAt?: string;
            };
            await tx.scheduledJob.upsert({
              where: { resourceId: resource.id },
              update: {},
              create: {
                workspaceId: resource.workspaceId,
                resourceId: resource.id,
                name: resource.name,
                cronExpression: spec.cronExpression ?? '*/5 * * * *',
                timezone: spec.timezone ?? 'UTC',
                enabled: true,
                targetType: 'MESSAGE_QUEUE',
                targetQueueId: spec.targetQueueId ?? null,
                targetJobName: spec.targetJobName ?? 'scheduled-task',
                targetPayloadJson: (spec.targetPayloadJson ?? {}) as never,
                nextRunAt: spec.nextRunAt ? new Date(spec.nextRunAt) : new Date(Date.now() + 300_000),
              },
            });
          }

          await tx.usageEvent.create({
            data: {
              workspaceId: resource.workspaceId,
              resourceId: resource.id,
              resourceType: resource.type,
              eventType: 'PROVISION_SUCCEEDED',
              metadata: {
                operationId: operation.id,
                provider: result.provider,
                isSimulation: result.isSimulation,
              } as never,
            },
          });
          return true;
        });
        if (!committed) return { outcome: 'SKIPPED_LEASE_LOST' };

        if (
          resource.type === 'STATIC_SITE' &&
          !result.isSimulation &&
          result.provider === 'STATIC_HOSTING'
        ) {
          const cfg = loadStaticHostingConfigFromEnv();
          const paths = deriveSitePaths(cfg.rootDir, resource.id);
          const allSites = await this.prisma.staticSite.findMany({
            select: { subdomainLabel: true },
          });
          await syncCoreDnsZoneFile(
            paths.dnsZoneFile,
            cfg.baseDomain,
            allSites.map((s) => s.subdomainLabel),
          ).catch(() => undefined);
        }

        return { outcome: 'PROVISIONED' };
      } catch (err) {
        return this.handleOperationFailure(operation, resource, err, 'FAILED');
      }
    }

    if (isDeprovisionOp) {
      try {
        const result = await withHeartbeat(() => adapter.deprovision({
          workspaceId: resource.workspaceId,
          resourceId: resource.id,
          operationId: operation.id,
          type: resource.type as ProvisionableResourceType,
          providerRef: resource.providerRef,
          spec,
          attemptNumber: operation.attemptCount,
        }));

        if (!result.confirmedDeleted) {
          throw new ProvisioningError(
            'DEPROVISION_NOT_CONFIRMED',
            'Provider did not confirm resource deletion',
            true,
          );
        }

        const committed = await this.prisma.$transaction(async (tx) => {
          const owned = await tx.resourceOperation.updateMany({ where: attempt, data: { updatedAt: new Date() } });
          if (owned.count !== 1) return false;
          await tx.resource.update({
            where: { id: resource.id },
            data: {
              status: 'DELETED',
              deletedAt: new Date(),
              errorCode: null,
              errorMessage: null,
            },
          });

          await tx.resourceOperation.update({
            where: { id: operation.id },
            data: {
              status: 'SUCCEEDED',
              result: (result.metadata ?? {}) as never,
              errorCode: null,
              errorMessage: null,
              finishedAt: new Date(),
            },
          });

          const existingAlloc = await tx.resourceAllocation.findUnique({
            where: { resourceId: resource.id },
          });

          if (existingAlloc && existingAlloc.active) {
            const released = await tx.resourceAllocation.updateMany({
              where: {
                workspaceId: resource.workspaceId,
                resourceId: resource.id,
                active: true,
              },
              data: {
                active: false,
                releasedAt: new Date(),
              },
            });

            if (released.count > 0) {
              await tx.usageEvent.create({
                data: {
                  workspaceId: resource.workspaceId,
                  resourceId: resource.id,
                  resourceType: resource.type,
                  eventType: 'ALLOCATION_RELEASED',
                  countDelta: -existingAlloc.count,
                  storageMbDelta: -existingAlloc.storageMb,
                  memoryMbDelta: -existingAlloc.memoryMb,
                  cpuMillicoresDelta: -existingAlloc.cpuMillicores,
                  metadata: {
                    operationId: operation.id,
                    provider: resource.provider,
                    isSimulation: resource.isSimulation,
                  } as never,
                },
              });
            }
          }
          return true;
        });
        if (!committed) return { outcome: 'SKIPPED_LEASE_LOST' };

        return { outcome: 'DEPROVISIONED' };
      } catch (err) {
        return this.handleOperationFailure(operation, resource, err, 'DELETION_FAILED');
      }
    }

    return { outcome: 'SKIPPED_UNSUPPORTED_OP' };
  }

  private async handleOperationFailure(
    operation: { id: string; attemptCount: number; maxAttempts: number },
    resource: { id: string; workspaceId: string; type: ProvisionableResourceType; provider: string; isSimulation: boolean },
    err: unknown,
    terminalResourceStatus: 'FAILED' | 'DELETION_FAILED',
  ): Promise<{ outcome: string }> {
    const isProvError = err instanceof ProvisioningError;
    const errorCode = isProvError ? err.code : 'INTERNAL_PROVISIONING_ERROR';
    const errorMessage = err instanceof Error ? err.message : String(err);
    const retryable = isProvError ? err.retryable : true;
    const exhausted = !retryable || operation.attemptCount >= operation.maxAttempts;

    const committed = await this.prisma.$transaction(async (tx) => {
      const failed = await tx.resourceOperation.updateMany({
        where: { id: operation.id, status: 'RUNNING', attemptCount: operation.attemptCount },
        data: {
          status: 'FAILED',
          errorCode,
          errorMessage,
          ...(exhausted ? { finishedAt: new Date() } : {}),
        },
      });

      if (failed.count !== 1) return false;
      if (exhausted) {
        await tx.resource.update({
          where: { id: resource.id },
          data: {
            status: terminalResourceStatus,
            errorCode,
            errorMessage,
          },
        });

        await tx.usageEvent.create({
          data: {
            workspaceId: resource.workspaceId,
            resourceId: resource.id,
            resourceType: resource.type,
            eventType:
              terminalResourceStatus === 'FAILED' ? 'PROVISION_FAILED' : 'DEPROVISION_FAILED',
            metadata: {
              operationId: operation.id,
              errorCode,
              provider: resource.provider,
              isSimulation: resource.isSimulation,
            } as never,
          },
        });
      }
      return true;
    });
    if (!committed) return { outcome: 'SKIPPED_LEASE_LOST' };

    if (!retryable) {
      throw new UnrecoverableOperationError(`${errorCode}: ${errorMessage}`);
    }
    throw err instanceof Error ? err : new Error(errorMessage);
  }

  async dispatchPendingOutboxEvents(limit = 25): Promise<number> {
    if (!this.enqueuer) {
      throw new Error('JobEnqueuer is required to dispatch outbox events');
    }

    const pending = await this.prisma.outboxEvent.findMany({
      where: {
        status: 'PENDING',
        availableAt: { lte: new Date() },
      },
      orderBy: { createdAt: 'asc' },
      take: limit,
    });

    let dispatched = 0;
    for (const event of pending) {
      const payload = event.payload as unknown as ResourceOperationJobPayload;
      try {
        await this.enqueuer.enqueueOperation({
          ...payload,
          outboxEventId: event.id,
        });

        await this.prisma.outboxEvent.update({
          where: { id: event.id },
          data: {
            status: 'DISPATCHED',
            dispatchedAt: new Date(),
            lastError: null,
          },
        });
        dispatched++;
      } catch (err) {
        const nextAttempts = event.attempts + 1;
        const backoffMs = Math.min(60_000, 1000 * Math.pow(2, nextAttempts));
        await this.prisma.outboxEvent.update({
          where: { id: event.id },
          data: {
            attempts: nextAttempts,
            status: nextAttempts >= 10 ? 'FAILED' : 'PENDING',
            availableAt: new Date(Date.now() + backoffMs),
            lastError: err instanceof Error ? err.message : String(err),
          },
        });
      }
    }

    return dispatched;
  }

  async recoverStaleOperations(staleThresholdMs = 120_000): Promise<number> {
    const cutoff = new Date(Date.now() - staleThresholdMs);
    const staleOps = await this.prisma.resourceOperation.findMany({
      where: {
        status: 'RUNNING',
        updatedAt: { lt: cutoff },
      },
      include: { resource: true },
      take: 25,
    });

    let recovered = 0;
    for (const op of staleOps) {
      const claimedAttempt = {
        id: op.id,
        status: 'RUNNING' as const,
        attemptCount: op.attemptCount,
        updatedAt: { lt: cutoff },
      };
      if (op.attemptCount < op.maxAttempts) {
        const isDeprov = op.type === 'DEPROVISION' || op.type === 'RETRY_DEPROVISION';
        await this.prisma.$transaction(async (tx) => {
          const reset = await tx.resourceOperation.updateMany({
            where: claimedAttempt,
            data: { status: 'PENDING', errorCode: 'STALE_OPERATION_RECOVERED' },
          });
          if (reset.count > 0) {
            await tx.outboxEvent.create({
              data: {
                workspaceId: op.workspaceId,
                aggregateType: 'ResourceOperation',
                aggregateId: op.id,
                eventType: isDeprov
                  ? OUTBOX_EVENT_TYPES.DEPROVISION_REQUESTED
                  : OUTBOX_EVENT_TYPES.PROVISION_REQUESTED,
                payload: {
                  workspaceId: op.workspaceId,
                  resourceId: op.resourceId,
                  operationId: op.id,
                  operationType: op.type,
                } as never,
              },
            });
            recovered++;
          }
        });
      } else {
        const isDeprov = op.type === 'DEPROVISION' || op.type === 'RETRY_DEPROVISION';
        await this.prisma.$transaction(async (tx) => {
          const marked = await tx.resourceOperation.updateMany({
            where: claimedAttempt,
            data: {
              status: 'FAILED',
              errorCode: 'STALE_OPERATION_TIMEOUT',
              errorMessage: 'Operation exceeded max attempts after worker interruption',
              finishedAt: new Date(),
            },
          });
          if (marked.count > 0) {
            await tx.resource.update({
              where: { id: op.resourceId },
              data: {
                status: isDeprov ? 'DELETION_FAILED' : 'FAILED',
                errorCode: 'STALE_OPERATION_TIMEOUT',
                errorMessage: 'Operation exceeded max attempts after worker interruption',
              },
            });
            recovered++;
          }
        });
      }
    }

    return recovered;
  }
}

export function jobNameForOperation(
  operationType: ResourceOperationJobPayload['operationType'],
): string {
  if (operationType === 'DEPROVISION' || operationType === 'RETRY_DEPROVISION') {
    return RESOURCE_JOB_NAMES.DEPROVISION;
  }
  if (operationType === 'RECONCILE') {
    return RESOURCE_JOB_NAMES.RECONCILE;
  }
  return RESOURCE_JOB_NAMES.PROVISION;
}
