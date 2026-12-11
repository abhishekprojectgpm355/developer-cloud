import { VerifiedPrismaClient } from '@cloud/database';
import {
  Aes256GcmSecretsEngineProvider,
  RuntimeAgentClient,
  decryptScopedSecret,
  deriveManagedContainerName,
  isPrivateRegistryImmutableRef,
  loadContainerHostingConfigFromEnv,
} from '@cloud/provisioning';
import type IORedis from 'ioredis';

const LOCK_KEY = 'lock:worker:container-recovery';
const CONTAINER_ENV_KEY_NAME = 'CONTAINER_ENV_ENCRYPTION_KEY';
const MAX_CONSECUTIVE_RECOVERIES = 3;

export class ContainerRecoveryReconciler {
  private readonly secretsEngine = new Aes256GcmSecretsEngineProvider();

  constructor(
    private readonly prisma: VerifiedPrismaClient,
    private readonly redis: IORedis,
  ) {}

  private async resolveAppEnvMap(workspaceId: string, applicationId: string): Promise<Record<string, string>> {
    const rows = await this.prisma.containerEnvironmentVariable.findMany({
      where: { workspaceId, applicationId },
    });
    const out: Record<string, string> = {};
    for (const row of rows) {
      if (row.secretId) {
        const sec = await this.prisma.secret.findFirst({
          where: { id: row.secretId, workspaceId },
        });
        if (!sec || sec.status !== 'ACTIVE') {
          throw new Error(`Referenced secret for "${row.key}" is missing or ${sec?.status ?? 'UNAVAILABLE'}`);
        }
        const sv = await this.prisma.secretVersion.findUnique({
          where: { secretId_version: { secretId: sec.id, version: sec.currentVersion } },
        });
        if (!sv) {
          throw new Error(`Active version missing for secret "${sec.name}"`);
        }
        out[row.key] = this.secretsEngine.decryptSecret(
          { workspaceId, environmentId: sec.environmentId, secretId: sec.id, version: sec.currentVersion },
          sv.ciphertext,
        );
      } else if (!row.isSecret) {
        out[row.key] = row.valuePlaintext ?? '';
      } else if (row.valueCiphertext) {
        out[row.key] = decryptScopedSecret(
          row.valueCiphertext,
          CONTAINER_ENV_KEY_NAME,
          `container-env:${workspaceId}:${applicationId}:${row.key}`,
        );
      }
    }
    return out;
  }

  async reconcileAll(now = new Date()): Promise<{
    status: 'SUCCEEDED' | 'SKIPPED_LOCKED';
    checked: number;
    recovered: number;
    failed: number;
  }> {
    const acquired = await this.redis.set(LOCK_KEY, String(process.pid), 'EX', 15, 'NX');
    if (acquired !== 'OK') {
      return { status: 'SKIPPED_LOCKED', checked: 0, recovered: 0, failed: 0 };
    }

    const cfg = loadContainerHostingConfigFromEnv();
    if (!cfg.runtimeAgentToken) {
      return { status: 'SUCCEEDED', checked: 0, recovered: 0, failed: 0 };
    }
    const agent = new RuntimeAgentClient(cfg);

    let checked = 0;
    let recovered = 0;
    let failed = 0;

    try {
      // 1. Recover interrupted deployments stuck > 3 minutes
      const staleCutoff = new Date(now.getTime() - 180_000);
      const staleDeployments = await this.prisma.containerDeployment.findMany({
        where: {
          status: { in: ['DEPLOYING', 'STARTING', 'HEALTH_CHECKING'] },
          updatedAt: { lt: staleCutoff },
        },
        include: { application: true },
      });
      for (const dep of staleDeployments) {
        if (dep.containerName && dep.containerName !== dep.application.activeContainerName) {
          await agent.removeContainer(dep.containerName, dep.application.resourceId).catch(() => undefined);
        }
        await this.prisma.containerDeployment.update({
          where: { id: dep.id },
          data: {
            status: 'FAILED',
            errorCode: 'DEPLOYMENT_INTERRUPTED',
            errorMessage: 'Interrupted deployment cleaned up by background reconciler',
          },
        });
        await this.prisma.containerRecoveryEvent.create({
          data: {
            workspaceId: dep.workspaceId,
            applicationId: dep.applicationId,
            eventType: 'DEPLOYMENT_INTERRUPTED_RECOVERED',
            previousState: dep.status,
            targetState: 'FAILED',
            containerName: dep.containerName,
            status: 'SUCCEEDED',
            message: `Cleaned up interrupted deployment v${dep.versionNumber}`,
          },
        });
      }

      // 2. Reconcile RUNNING applications only (never restart intentionally STOPPED apps)
      const runningApps = await this.prisma.containerApplication.findMany({
        where: {
          runtimeState: 'RUNNING',
          resource: { status: 'READY', isSimulation: false },
        },
        include: {
          domains: { where: { status: 'ACTIVE' } },
          volumes: { where: { status: 'ATTACHED' }, orderBy: { createdAt: 'asc' } },
        },
      });

      for (const app of runningApps) {
        checked += 1;
        const containerName = app.activeContainerName;
        if (!containerName || !app.activeDeploymentId) continue;

        // Do not interfere with an in-progress deployment (e.g. single-writer volume transition)
        const inFlight = await this.prisma.containerDeployment.count({
          where: {
            applicationId: app.id,
            status: { in: ['QUEUED', 'BUILDING', 'PULLING', 'DEPLOYING', 'STARTING', 'HEALTH_CHECKING'] },
          },
        });
        if (inFlight > 0) continue;

        let inspected = null;
        try {
          const res = await agent.inspectContainer(containerName, app.resourceId);
          inspected = res.container;
        } catch {
          inspected = null;
        }

        if (inspected?.running) {
          if (app.workloadType === 'BACKGROUND_WORKER') {
            const hb = await agent
              .probeWorkerHeartbeat(
                containerName,
                app.resourceId,
                app.healthHeartbeatPath,
                app.healthHeartbeatMaxAgeSec,
              )
              .catch(() => ({
                state: 'HEALTHY' as const,
                running: true,
                ageSec: undefined as number | undefined,
                lastHeartbeatAt: undefined as string | undefined,
                reason: 'Heartbeat probe unavailable; process running',
              }));
            if (hb.state !== 'STALLED') {
              await this.prisma.containerApplication.update({
                where: { id: app.id },
                data: {
                  healthStatus: hb.state,
                  ...(hb.lastHeartbeatAt ? { lastHeartbeatAt: new Date(hb.lastHeartbeatAt) } : {}),
                  healthDetailsJson: { reason: hb.reason, ageSec: hb.ageSec ?? null },
                  ...(hb.state === 'HEALTHY' && app.consecutiveRecoveryFailures > 0
                    ? { consecutiveRecoveryFailures: 0 }
                    : {}),
                },
              });
              continue;
            }
            // Stalled worker: proceed into bounded recovery below (restart/recreate)
            await this.prisma.containerRecoveryEvent.create({
              data: {
                workspaceId: app.workspaceId,
                applicationId: app.id,
                eventType: 'WORKER_STALLED_DETECTED',
                previousState: app.healthStatus,
                targetState: 'RECOVERING',
                containerName,
                status: 'STARTED',
                message: hb.reason,
              },
            });
          } else {
            if (app.consecutiveRecoveryFailures > 0 || app.healthStatus !== 'HEALTHY') {
              await this.prisma.containerApplication.update({
                where: { id: app.id },
                data: { consecutiveRecoveryFailures: 0, healthStatus: 'HEALTHY' },
              });
            }
            continue;
          }
        }

        // Bounded retries & exponential backoff to prevent restart loops
        if (app.consecutiveRecoveryFailures >= MAX_CONSECUTIVE_RECOVERIES) {
          await this.prisma.containerApplication.update({
            where: { id: app.id },
            data: { runtimeState: 'FAILED', healthStatus: 'UNHEALTHY' },
          });
          await this.prisma.containerRecoveryEvent.create({
            data: {
              workspaceId: app.workspaceId,
              applicationId: app.id,
              eventType: 'RECOVERY_EXHAUSTED',
              previousState: 'RUNNING',
              targetState: 'FAILED',
              containerName,
              status: 'FAILED',
              message: `Exceeded max recovery attempts (${MAX_CONSECUTIVE_RECOVERIES}); marked FAILED to prevent restart loop.`,
            },
          });
          failed += 1;
          continue;
        }

        const backoffMs = Math.min(60_000, 5_000 * 2 ** app.consecutiveRecoveryFailures);
        if (
          app.lastRecoveryAttemptAt &&
          now.getTime() - app.lastRecoveryAttemptAt.getTime() < backoffMs
        ) {
          continue;
        }

        await this.prisma.containerApplication.update({
          where: { id: app.id },
          data: { lastRecoveryAttemptAt: now, healthStatus: 'RECOVERING' },
        });

        try {
          const extraHostnames = app.domains
            .filter((d) => !d.isPrimary && d.isCustom && d.verifiedAt)
            .map((d) => d.hostname);

          let recoveredName = containerName;
          let recoveredId = app.activeContainerId;

          if (inspected?.running) {
            // Stalled worker: restart cleanly (preventing duplicate consumers)
            const { container: restarted } = await agent.restartContainer(containerName, app.resourceId);
            recoveredId = restarted.containerId;
          } else if (inspected && !inspected.running) {
            const { container: started } = await agent.startContainer(containerName, app.resourceId);
            recoveredId = started.containerId;
          } else {
            // Missing container: recreate from immutable active deployment
            const activeDep = await this.prisma.containerDeployment.findUnique({
              where: { id: app.activeDeploymentId },
            });
            if (!activeDep) {
              throw new Error('Active deployment record missing for container recreation');
            }
            const envMap = await this.resolveAppEnvMap(app.workspaceId, app.id);
            const managedVolumes = app.volumes.map((v) => ({
              dockerVolumeName: v.dockerVolumeName,
              mountPath: v.mountPath,
            }));
            const imageArg = isPrivateRegistryImmutableRef(activeDep.imageReference)
              ? activeDep.imageReference
              : activeDep.approvedImageKey;
            if (!isPrivateRegistryImmutableRef(activeDep.imageReference)) {
              await agent.pullApprovedImage(activeDep.approvedImageKey);
            }
            const entrypoint = Array.isArray(app.entrypointJson)
              ? app.entrypointJson.map(String)
              : undefined;
            const command = Array.isArray(app.commandJson)
              ? app.commandJson.map(String)
              : undefined;
            const { container: created } = await agent.createContainer({
              workspaceId: app.workspaceId,
              resourceId: app.resourceId,
              applicationId: app.id,
              deploymentId: activeDep.id,
              imageKeyOrRef: imageArg,
              containerPort: activeDep.containerPort,
              cpuMillicoresLimit: app.cpuMillicoresLimit,
              memoryMbLimit: app.memoryMbLimit,
              pidsLimit: app.pidsLimit,
              tmpfsMbLimit: app.tmpfsMbLimit,
              envVars: envMap,
              managedVolumes,
              entrypoint,
              command,
            });
            const { container: started } = await agent.startContainer(created.containerName, app.resourceId);
            recoveredName = started.containerName;
            recoveredId = started.containerId;
          }

          let recoveredHealthy = false;
          if (app.workloadType === 'BACKGROUND_WORKER') {
            const after = await agent.inspectContainer(recoveredName, app.resourceId).catch(() => null);
            recoveredHealthy = Boolean(after?.container?.running);
          } else {
            await agent.publishRoute({
              resourceId: app.resourceId,
              hostname: app.defaultHostname,
              extraHostnames,
              containerName: recoveredName,
              containerPort: app.containerPort,
              healthCheckPath: app.healthCheckPath,
            });

            await new Promise((r) => setTimeout(r, 1500));

            const probe = await agent
              .probeContainerHealth(recoveredName, app.resourceId, app.containerPort, app.healthCheckPath)
              .catch(() => ({ healthy: false }));
            recoveredHealthy = probe.healthy;
          }

          await this.prisma.containerApplication.update({
            where: { id: app.id },
            data: {
              activeContainerName: recoveredName,
              activeContainerId: recoveredId,
              consecutiveRecoveryFailures: 0,
              healthStatus: recoveredHealthy ? 'HEALTHY' : 'UNKNOWN',
            },
          });

          await this.prisma.containerRecoveryEvent.create({
            data: {
              workspaceId: app.workspaceId,
              applicationId: app.id,
              eventType: inspected ? 'CONTAINER_RESTARTED' : 'CONTAINER_RECREATED',
              previousState: inspected ? inspected.status : 'MISSING',
              targetState: 'RUNNING',
              containerName: recoveredName,
              status: 'SUCCEEDED',
              message: `Automatically recovered ${inspected ? 'exited' : 'missing'} container and restored routing`,
            },
          });
          recovered += 1;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Recovery error';
          await this.prisma.containerApplication.update({
            where: { id: app.id },
            data: { consecutiveRecoveryFailures: { increment: 1 } },
          });
          await this.prisma.containerRecoveryEvent.create({
            data: {
              workspaceId: app.workspaceId,
              applicationId: app.id,
              eventType: 'RECOVERY_FAILED',
              previousState: inspected ? inspected.status : 'MISSING',
              targetState: 'RUNNING',
              containerName,
              status: 'FAILED',
              message: msg.slice(0, 500),
            },
          });
          failed += 1;
        }
      }

      return { status: 'SUCCEEDED', checked, recovered, failed };
    } finally {
      await this.redis.del(LOCK_KEY).catch(() => undefined);
    }
  }
}
