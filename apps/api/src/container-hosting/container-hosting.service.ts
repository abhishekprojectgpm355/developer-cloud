import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import {
  APPROVED_CONTAINER_IMAGES,
  Aes256GcmSecretsEngineProvider,
  LocalManagedGitProvider,
  ProvisioningError,
  RuntimeAgentClient,
  decryptScopedSecret,
  deriveManagedContainerName,
  deriveManagedVolumeName,
  encryptScopedSecret,
  isPrivateRegistryImmutableRef,
  loadContainerHostingConfigFromEnv,
  parseContainerEnvBulkImport,
  resolveApprovedContainerImage,
  validateContainerEnvKey,
  validateContainerEnvValue,
  validateContainerHealthCheckConfig,
  validateContainerMountPath,
  validateSubdomainLabel,
  waitForIngressHealth,
} from '@cloud/provisioning';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { promises as dnsPromises } from 'node:dns';
import { BuildsService } from '../builds/builds.service';
import { DatabaseService } from '../database/database.service';
import { ResourcesService } from '../resources/resources.service';
import { AuditService } from '../workspaces/audit.service';
import { WorkspaceAuthzService } from '../workspaces/workspace-authz.service';

const CONTAINER_ENV_KEY_NAME = 'CONTAINER_ENV_ENCRYPTION_KEY';
const FORBIDDEN_RUNTIME_KEYS = new Set([
  'privileged',
  'hostPath',
  'hostPaths',
  'binds',
  'mounts',
  'volumes',
  'devices',
  'deviceMappings',
  'capAdd',
  'cap_add',
  'capabilities',
  'networkMode',
  'network_mode',
  'pidMode',
  'ipcMode',
  'dockerSocket',
  'runAsRoot',
  'securityOpt',
  'runtimeArgs',
]);

function assertNoPrivilegedRuntimeOverrides(body: Record<string, unknown>): void {
  for (const key of Object.keys(body)) {
    if (FORBIDDEN_RUNTIME_KEYS.has(key)) {
      throw new BadRequestException(`Unsupported or privileged runtime configuration rejected: "${key}"`);
    }
  }
}

@Injectable()
export class ContainerHostingService implements OnModuleInit {
  private readonly secretsEngine = new Aes256GcmSecretsEngineProvider();
  private readonly gitProvider = new LocalManagedGitProvider();

  constructor(
    private readonly databaseService: DatabaseService,
    private readonly authz: WorkspaceAuthzService,
    private readonly audit: AuditService,
    private readonly resourcesService: ResourcesService,
    @Optional() private readonly buildsService?: BuildsService,
  ) {}

  async onModuleInit() {
    void this.restoreActiveRoutes().catch(() => undefined);
  }

  private async restoreActiveRoutes() {
    const prisma = await this.databaseService.getVerifiedClient();
    const runningApps = await prisma.containerApplication.findMany({
      where: {
        runtimeState: 'RUNNING',
        activeContainerName: { not: null },
      },
      include: {
        domains: { where: { status: 'ACTIVE' } },
      },
    });
    if (runningApps.length === 0) return;
    const agent = new RuntimeAgentClient();
    for (const app of runningApps) {
      if (!app.activeContainerName) continue;
      const extraHostnames = app.domains
        .filter((d) => !d.isPrimary && d.isCustom && d.verifiedAt)
        .map((d) => d.hostname);
      await agent
        .publishRoute({
          resourceId: app.resourceId,
          hostname: app.defaultHostname,
          extraHostnames,
          containerName: app.activeContainerName,
          containerPort: app.containerPort,
          healthCheckPath: app.healthCheckPath,
        })
        .catch(() => undefined);
    }
  }

  listApprovedImages() {
    return APPROVED_CONTAINER_IMAGES;
  }

  private async resolveAuthorizedApp(workspaceId: string, idOrResourceId: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const app = await prisma.containerApplication.findFirst({
      where: {
        workspaceId,
        OR: [{ id: idOrResourceId }, { resourceId: idOrResourceId }],
      },
      include: {
        domains: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] },
        deployments: { orderBy: { versionNumber: 'desc' }, take: 20 },
        envVars: { orderBy: { key: 'asc' } },
        volumes: { where: { status: { not: 'DELETED' } }, orderBy: { createdAt: 'asc' } },
        observations: { orderBy: { observedAt: 'desc' }, take: 15 },
        recoveryEvents: { orderBy: { createdAt: 'desc' }, take: 20 },
        serviceBindings: { orderBy: { createdAt: 'asc' } },
        resource: {
          include: {
            environment: {
              select: {
                id: true,
                name: true,
                slug: true,
                project: { select: { id: true, name: true, slug: true } },
              },
            },
            operations: { orderBy: { createdAt: 'desc' }, take: 15 },
          },
        },
      },
    });

    if (app) {
      return { app, resource: app.resource };
    }

    const resource = await prisma.resource.findFirst({
      where: { workspaceId, id: idOrResourceId, type: 'CONTAINER_APP' },
      include: {
        environment: {
          select: {
            id: true,
            name: true,
            slug: true,
            project: { select: { id: true, name: true, slug: true } },
          },
        },
        operations: { orderBy: { createdAt: 'desc' }, take: 15 },
      },
    });

    if (!resource) {
      throw new NotFoundException('Container application not found');
    }

    return { app: null, resource };
  }

  private serializeApp(
    resource: {
      id: string;
      workspaceId: string;
      projectId: string;
      environmentId: string;
      name: string;
      slug: string;
      provider: string;
      isSimulation: boolean;
      status: string;
      errorCode: string | null;
      errorMessage: string | null;
      createdAt: Date;
      updatedAt: Date;
      environment?: unknown;
      operations?: unknown[];
    },
    app: {
      id: string;
      subdomainLabel: string;
      defaultHostname: string;
      workloadType?: string;
      entrypointJson?: unknown;
      commandJson?: unknown;
      healthHeartbeatPath?: string | null;
      healthHeartbeatMaxAgeSec?: number;
      lastHeartbeatAt?: Date | null;
      healthDetailsJson?: unknown;
      approvedImageKey: string;
      imageReference: string;
      imageDigest: string;
      containerPort: number;
      healthCheckPath: string;
      healthIntervalSeconds?: number;
      healthTimeoutSeconds?: number;
      healthRetries?: number;
      healthStartPeriodSeconds?: number;
      startupTimeoutSeconds?: number;
      configVersion?: number;
      runtimeState: string;
      healthStatus: string;
      activeDeploymentId: string | null;
      activeContainerId: string | null;
      activeContainerName: string | null;
      cpuMillicoresLimit: number;
      memoryMbLimit: number;
      pidsLimit: number;
      tmpfsMbLimit: number;
      maxRetainedDeployments: number;
      repositoryId?: string | null;
      gitBranch?: string | null;
      gitSourceDir?: string;
      gitDockerfilePath?: string;
      autoDeployEnabled?: boolean;
      trustedSourceApproved?: boolean;
      trustedApprovedCommitSha?: string | null;
      webhookSecretCiphertext?: string | null;
      consecutiveRecoveryFailures?: number;
      lastRecoveryAttemptAt?: Date | null;
      domains?: Array<{
        id: string;
        hostname: string;
        isPrimary: boolean;
        isCustom?: boolean;
        verificationToken?: string | null;
        verifiedAt?: Date | null;
        status: string;
      }>;
      volumes?: Array<{
        id: string;
        name: string;
        dockerVolumeName: string;
        mountPath: string;
        sizeMb: number;
        usageBytes: bigint;
        status: string;
        createdAt: Date;
      }>;
      deployments?: Array<{
        id: string;
        versionNumber: number;
        status: string;
        approvedImageKey: string;
        imageReference: string;
        imageDigest: string;
        containerPort: number;
        healthCheckPath: string;
        containerName: string | null;
        envSnapshotJson: unknown;
        volumeSnapshotJson?: unknown;
        configVersion?: number;
        buildId?: string | null;
        errorCode: string | null;
        errorMessage: string | null;
        startedAt: Date | null;
        readyAt: Date | null;
        stoppedAt: Date | null;
        createdAt: Date;
      }>;
      envVars?: Array<{
        id: string;
        key: string;
        isSecret: boolean;
        isRequired?: boolean;
        secretId?: string | null;
        valuePlaintext: string | null;
        updatedAt: Date;
      }>;
      observations?: Array<{
        id: string;
        runtimeState: string;
        healthStatus: string;
        cpuPercent: number;
        memoryUsageBytes: bigint;
        memoryLimitBytes: bigint;
        pidsCurrent: number;
        restartCount: number;
        observedAt: Date;
      }>;
      recoveryEvents?: Array<{
        id: string;
        eventType: string;
        previousState: string;
        targetState: string;
        containerName: string | null;
        status: string;
        message: string;
        createdAt: Date;
      }>;
      serviceBindings?: Array<{
        id: string;
        resourceId: string;
        resourceType: string;
        envVarPrefix: string;
        status: string;
        createdAt: Date;
      }>;
    } | null,
  ) {
    const cfg = loadContainerHostingConfigFromEnv();
    return {
      id: app?.id ?? resource.id,
      resourceId: resource.id,
      workspaceId: resource.workspaceId,
      projectId: resource.projectId,
      environmentId: resource.environmentId,
      name: resource.name,
      slug: resource.slug,
      provider: resource.provider,
      isSimulation: resource.isSimulation,
      status: resource.status,
      subdomainLabel: app?.subdomainLabel ?? resource.slug,
      defaultHostname: app?.defaultHostname ?? `${resource.slug}.${cfg.baseDomain}`,
      workloadType: app?.workloadType ?? 'WEB_SERVICE',
      entrypoint: Array.isArray(app?.entrypointJson) ? app.entrypointJson : null,
      command: Array.isArray(app?.commandJson) ? app.commandJson : null,
      healthHeartbeatPath: app?.healthHeartbeatPath ?? null,
      healthHeartbeatMaxAgeSec: app?.healthHeartbeatMaxAgeSec ?? 120,
      lastHeartbeatAt: app?.lastHeartbeatAt ?? null,
      healthDetails: app?.healthDetailsJson ?? null,
      approvedImageKey: app?.approvedImageKey ?? 'whoami-http',
      imageReference: app?.imageReference ?? '',
      imageDigest: app?.imageDigest ?? '',
      containerPort: app?.containerPort ?? 8080,
      healthCheckPath: app?.healthCheckPath ?? '/',
      healthCheck: {
        path: app?.healthCheckPath ?? '/',
        port: app?.containerPort ?? 80,
        intervalSeconds: app?.healthIntervalSeconds ?? 30,
        timeoutSeconds: app?.healthTimeoutSeconds ?? 5,
        retries: app?.healthRetries ?? 3,
        startPeriodSeconds: app?.healthStartPeriodSeconds ?? 10,
        startupTimeoutSeconds: app?.startupTimeoutSeconds ?? 30,
      },
      configVersion: app?.configVersion ?? 1,
      runtimeState: app?.runtimeState ?? 'STOPPED',
      healthStatus: app?.healthStatus ?? 'UNKNOWN',
      activeDeploymentId: app?.activeDeploymentId ?? null,
      activeContainerId: app?.activeContainerId ?? null,
      activeContainerName: app?.activeContainerName ?? null,
      limits: {
        cpuMillicores: app?.cpuMillicoresLimit ?? 250,
        memoryMb: app?.memoryMbLimit ?? 256,
        pids: app?.pidsLimit ?? 64,
        tmpfsMb: app?.tmpfsMbLimit ?? 32,
        maxRetainedDeployments: app?.maxRetainedDeployments ?? 3,
      },
      domains: app?.domains ?? [],
      volumes: (app?.volumes ?? []).map((v) => ({
        id: v.id,
        name: v.name,
        mountPath: v.mountPath,
        sizeMb: v.sizeMb,
        usageBytes: Number(v.usageBytes),
        status: v.status,
        createdAt: v.createdAt,
        quotaEnforcementNotice:
          'Logical workspace quota tracked; hard filesystem-level block quota is not enforced by local Docker Desktop default volume driver.',
      })),
      deployments: app?.deployments ?? [],
      recoveryEvents: app?.recoveryEvents ?? [],
      serviceBindings: app?.serviceBindings ?? [],
      gitConfig: {
        repositoryId: app?.repositoryId ?? null,
        branch: app?.gitBranch ?? null,
        sourceDir: app?.gitSourceDir ?? '.',
        dockerfilePath: app?.gitDockerfilePath ?? 'Dockerfile',
        autoDeployEnabled: Boolean(app?.autoDeployEnabled),
        trustedSourceApproved: Boolean(app?.trustedSourceApproved),
        trustedApprovedCommitSha: app?.trustedApprovedCommitSha ?? null,
        hasWebhookSecret: Boolean(app?.webhookSecretCiphertext),
      },
      envVars: (app?.envVars ?? []).map((ev) => ({
        id: ev.id,
        key: ev.key,
        isSecret: ev.isSecret,
        isRequired: Boolean(ev.isRequired),
        secretId: ev.secretId ?? null,
        value: ev.isSecret ? '••••••••' : (ev.valuePlaintext ?? ''),
        updatedAt: ev.updatedAt,
      })),
      observations: (app?.observations ?? []).map((obs) => ({
        ...obs,
        memoryUsageBytes: Number(obs.memoryUsageBytes),
        memoryLimitBytes: Number(obs.memoryLimitBytes),
      })),
      hostingEndpoints: {
        baseDomain: cfg.baseDomain,
        httpPort: cfg.httpPort,
        httpsPort: cfg.httpsPort,
        dnsPort: cfg.dnsPort,
        httpUrl:
          app && app.workloadType !== 'BACKGROUND_WORKER'
            ? `http://${app.defaultHostname}:${cfg.httpPort}`
            : null,
        httpsUrl:
          app && app.workloadType !== 'BACKGROUND_WORKER'
            ? `https://${app.defaultHostname}:${cfg.httpsPort}`
            : null,
        httpsNotice:
          'Local HTTPS uses a self-signed local certificate (browsers warn unless trusted).',
      },
      environment: resource.environment ?? null,
      operations: resource.operations ?? [],
      errorCode: resource.errorCode,
      errorMessage: resource.errorMessage,
      createdAt: resource.createdAt,
      updatedAt: resource.updatedAt,
    };
  }

  private async decryptAppEnvMap(workspaceId: string, applicationId: string): Promise<Record<string, string>> {
    const { envMap } = await this.resolveAppEnvWithRefs(workspaceId, applicationId);
    return envMap;
  }

  private async resolveAppEnvWithRefs(
    workspaceId: string,
    applicationId: string,
  ): Promise<{
    envMap: Record<string, string>;
    secretRefs: Array<{ key: string; secretId: string; version: number }>;
  }> {
    const prisma = await this.databaseService.getVerifiedClient();
    const [rows, secretBindings] = await Promise.all([
      prisma.containerEnvironmentVariable.findMany({
        where: { workspaceId, applicationId },
      }),
      prisma.secretBinding.findMany({
        where: { workspaceId, targetType: 'CONTAINER_APP', targetId: applicationId },
        include: { secret: { select: { name: true, status: true } } },
      }),
    ]);
    for (const b of secretBindings) {
      if (b.secret.status === 'REVOKED') {
        throw new ConflictException(
          `Bound secret "${b.secret.name}" for environment variable "${b.envVarName}" is REVOKED and cannot be resolved for deployment.`,
        );
      }
    }
    const out: Record<string, string> = {};
    const secretRefs: Array<{ key: string; secretId: string; version: number }> = [];
    for (const row of rows) {
      let resolvedValue: string | null = null;
      if (row.secretId) {
        const sec = await prisma.secret.findFirst({
          where: { id: row.secretId, workspaceId },
        });
        if (!sec || sec.status !== 'ACTIVE') {
          throw new ConflictException(
            `Referenced secret for "${row.key}" is missing or ${sec?.status ?? 'UNAVAILABLE'} (fail-closed).`,
          );
        }
        const sv = await prisma.secretVersion.findUnique({
          where: { secretId_version: { secretId: sec.id, version: sec.currentVersion } },
        });
        if (!sv) {
          throw new ConflictException(`Active version missing for referenced secret "${sec.name}".`);
        }
        resolvedValue = this.secretsEngine.decryptSecret(
          { workspaceId, environmentId: sec.environmentId, secretId: sec.id, version: sec.currentVersion },
          sv.ciphertext,
        );
        secretRefs.push({ key: row.key, secretId: sec.id, version: sec.currentVersion });
      } else if (!row.isSecret) {
        resolvedValue = row.valuePlaintext ?? '';
      } else if (row.valueCiphertext) {
        resolvedValue = decryptScopedSecret(
          row.valueCiphertext,
          CONTAINER_ENV_KEY_NAME,
          `container-env:${workspaceId}:${applicationId}:${row.key}`,
        );
      }

      if (row.isRequired && (!resolvedValue || !resolvedValue.trim())) {
        throw new BadRequestException(`Required environment variable "${row.key}" has an empty value.`);
      }
      if (resolvedValue !== null) {
        out[row.key] = resolvedValue;
      }
    }

    // Inject narrowly-scoped service binding connection metadata for authorized workspace resources
    const bindings = await prisma.containerServiceBinding.findMany({
      where: { workspaceId, applicationId, status: 'ACTIVE' },
    });
    if (bindings.length > 0) {
      out['DEVCLOUD_SERVICE_API_URL'] =
        process.env.RUNTIME_SERVICE_GATEWAY_URL?.trim() || 'http://traefik:8090';
    }
    for (const b of bindings) {
      const targetRes = await prisma.resource.findFirst({
        where: { id: b.resourceId, workspaceId, status: 'READY' },
        include: {
          databaseInstance: true,
          storageBucket: true,
          cacheInstance: true,
          messageQueue: true,
          authInstance: true,
        },
      });
      if (!targetRes) continue;
      const pfx = b.envVarPrefix;
      out[`${pfx}_RESOURCE_ID`] = targetRes.id;
      if (targetRes.type === 'POSTGRESQL' && targetRes.databaseInstance) {
        out[`${pfx}_HOST`] = 'customer-postgres';
        out[`${pfx}_DATABASE`] = targetRes.databaseInstance.physicalDatabase;
        out[`${pfx}_USERNAME`] = targetRes.databaseInstance.loginRole;
        out[`${pfx}_PORT`] = '5432';
      } else if (targetRes.type === 'OBJECT_STORAGE' && targetRes.storageBucket) {
        out[`${pfx}_BUCKET`] = targetRes.storageBucket.physicalBucket;
        out[`${pfx}_BUCKET_ID`] = targetRes.storageBucket.id;
      } else if (targetRes.type === 'CACHE_INSTANCE' && targetRes.cacheInstance) {
        out[`${pfx}_CACHE_ID`] = targetRes.cacheInstance.id;
        out[`${pfx}_KEY_PREFIX`] = `cache:${targetRes.cacheInstance.id}:`;
      } else if (targetRes.type === 'MESSAGE_QUEUE' && targetRes.messageQueue) {
        out[`${pfx}_QUEUE_ID`] = targetRes.messageQueue.id;
      } else if (targetRes.type === 'APP_AUTH' && targetRes.authInstance) {
        out[`${pfx}_ISSUER_URL`] = targetRes.authInstance.issuerUrl ?? '';
        out[`${pfx}_REALM`] = targetRes.authInstance.realmName;
      }
    }

    return { envMap: out, secretRefs };
  }

  async listApplications(userId: string, workspaceId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const prisma = await this.databaseService.getVerifiedClient();
    const resources = await prisma.resource.findMany({
      where: {
        workspaceId,
        type: 'CONTAINER_APP',
        status: { not: 'DELETED' },
      },
      include: {
        containerApplication: {
          include: {
            domains: { orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] },
            deployments: { orderBy: { versionNumber: 'desc' }, take: 5 },
            observations: { orderBy: { observedAt: 'desc' }, take: 1 },
          },
        },
        environment: {
          select: {
            id: true,
            name: true,
            slug: true,
            project: { select: { id: true, name: true, slug: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return resources.map((r) => this.serializeApp(r, r.containerApplication));
  }

  private validateWorkloadType(raw: unknown): 'WEB_SERVICE' | 'BACKGROUND_WORKER' {
    if (raw === undefined || raw === null || raw === '') {
      return 'WEB_SERVICE';
    }
    if (raw === 'WEB_SERVICE' || raw === 'BACKGROUND_WORKER') {
      return raw;
    }
    throw new BadRequestException('workloadType must be WEB_SERVICE or BACKGROUND_WORKER');
  }

  private validateCommandArgs(raw: unknown, label: string): string[] | null | undefined {
    if (raw === undefined) return undefined;
    if (raw === null) return null;
    if (!Array.isArray(raw) || raw.length > 16) {
      throw new BadRequestException(`${label} must be an array of at most 16 strings`);
    }
    return raw.map((item) => {
      if (typeof item !== 'string' || item.length === 0 || item.length > 256 || /[\r\n\0]/.test(item)) {
        throw new BadRequestException(`Invalid ${label} argument`);
      }
      return item;
    });
  }

  private validateHeartbeatPath(raw: unknown): string | null | undefined {
    if (raw === undefined) return undefined;
    if (raw === null || raw === '') return null;
    if (typeof raw !== 'string') {
      throw new BadRequestException('healthHeartbeatPath must be a string');
    }
    const clean = raw.trim();
    if (!/^\/tmp\/[a-zA-Z0-9._/-]{1,120}$/.test(clean) || clean.includes('..')) {
      throw new BadRequestException('healthHeartbeatPath must be a safe path under /tmp/');
    }
    return clean;
  }

  async createApplication(
    userId: string,
    workspaceId: string,
    body: {
      projectId?: unknown;
      environmentId?: unknown;
      name?: unknown;
      subdomain?: unknown;
      workloadType?: unknown;
      approvedImageKey?: unknown;
      containerPort?: unknown;
      healthCheckPath?: unknown;
      entrypoint?: unknown;
      command?: unknown;
      healthHeartbeatPath?: unknown;
      healthHeartbeatMaxAgeSec?: unknown;
    },
    idempotencyKey?: string,
  ) {
    if (typeof body.projectId !== 'string' || !body.projectId.trim()) {
      throw new BadRequestException('projectId is required');
    }
    assertNoPrivilegedRuntimeOverrides(body as Record<string, unknown>);
    if (typeof body.environmentId !== 'string' || !body.environmentId.trim()) {
      throw new BadRequestException('environmentId is required');
    }
    if (typeof body.name !== 'string' || !body.name.trim()) {
      throw new BadRequestException('name is required');
    }

    const workloadType = this.validateWorkloadType(body.workloadType);
    const entrypoint = this.validateCommandArgs(body.entrypoint, 'entrypoint');
    const command = this.validateCommandArgs(body.command, 'command');
    if (entrypoint?.length || command?.length) {
      throw new BadRequestException('Managed workloads use the command and entrypoint from the approved image.');
    }
    const healthHeartbeatPath = this.validateHeartbeatPath(body.healthHeartbeatPath);
    const healthHeartbeatMaxAgeSec =
      body.healthHeartbeatMaxAgeSec !== undefined
        ? Number(body.healthHeartbeatMaxAgeSec)
        : 120;
    if (!Number.isInteger(healthHeartbeatMaxAgeSec) || healthHeartbeatMaxAgeSec < 15 || healthHeartbeatMaxAgeSec > 3600) {
      throw new BadRequestException('healthHeartbeatMaxAgeSec must be between 15 and 3600');
    }
    const imageKey =
      typeof body.approvedImageKey === 'string' && body.approvedImageKey.trim()
        ? body.approvedImageKey.trim()
        : 'whoami-http';

    let approvedImage;
    try {
      approvedImage = resolveApprovedContainerImage(imageKey);
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : 'Invalid image');
    }

    const rawSubdomain =
      typeof body.subdomain === 'string' && body.subdomain.trim()
        ? body.subdomain
        : body.name
            .toLowerCase()
            .replace(/[^a-z0-9-]+/g, '-')
            .replace(/^-+|-+$/g, '');

    let label: string;
    try {
      label = validateSubdomainLabel(rawSubdomain);
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : 'Invalid subdomain');
    }

    const containerPort =
      body.containerPort !== undefined ? Number(body.containerPort) : approvedImage.defaultPort;
    if (!Number.isInteger(containerPort) || containerPort < 1 || containerPort > 65535) {
      throw new BadRequestException('containerPort must be an integer between 1 and 65535');
    }

    const healthCheckPath =
      typeof body.healthCheckPath === 'string' && body.healthCheckPath.trim()
        ? body.healthCheckPath.trim()
        : approvedImage.healthCheckPath;
    if (!healthCheckPath.startsWith('/') || healthCheckPath.length > 128) {
      throw new BadRequestException('healthCheckPath must start with /');
    }

    const cfg = loadContainerHostingConfigFromEnv();
    const defaultHostname = `${label}.${cfg.baseDomain}`;

    const prisma = await this.databaseService.getVerifiedClient();
    const [existingApp, existingDomain] = await Promise.all([
      prisma.containerApplication.findUnique({ where: { subdomainLabel: label } }),
      prisma.containerDomain.findUnique({ where: { hostname: defaultHostname } }),
    ]);
    if (existingApp || existingDomain) {
      throw new ConflictException(`Subdomain "${label}" is already reserved`);
    }

    return this.resourcesService.createResource(
      userId,
      workspaceId,
      body.projectId.trim(),
      body.environmentId.trim(),
      {
        name: body.name.trim(),
        slug: label,
        type: 'CONTAINER_APP',
        provider: 'CONTAINER_HOSTING',
        spec: {
          memoryMb: 256,
          cpuMillicores: 250,
          subdomainLabel: label,
          defaultHostname,
          workloadType,
          approvedImageKey: approvedImage.key,
          containerPort,
          healthCheckPath,
          ...(entrypoint !== undefined ? { entrypointJson: entrypoint } : {}),
          ...(command !== undefined ? { commandJson: command } : {}),
          ...(healthHeartbeatPath !== undefined ? { healthHeartbeatPath } : {}),
          healthHeartbeatMaxAgeSec,
        },
      },
      idempotencyKey,
    );
  }

  async getApplication(userId: string, workspaceId: string, appId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const { app, resource } = await this.resolveAuthorizedApp(workspaceId, appId);
    return this.serializeApp(resource, app);
  }

  async updateConfiguration(
    userId: string,
    workspaceId: string,
    appId: string,
    body: {
      containerPort?: unknown;
      healthCheckPath?: unknown;
      healthIntervalSeconds?: unknown;
      healthTimeoutSeconds?: unknown;
      healthRetries?: unknown;
      healthStartPeriodSeconds?: unknown;
      startupTimeoutSeconds?: unknown;
      cpuMillicoresLimit?: unknown;
      memoryMbLimit?: unknown;
      [key: string]: unknown;
    },
  ) {
    assertNoPrivilegedRuntimeOverrides(body as Record<string, unknown>);
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { app, resource } = await this.resolveAuthorizedApp(workspaceId, appId);
    if (!app) throw new NotFoundException('Container application not provisioned');
    if (resource.isSimulation) {
      throw new BadRequestException('Simulated MOCK container resources cannot be mutated here');
    }

    let validated;
    try {
      validated = validateContainerHealthCheckConfig({
        containerPort: body.containerPort ?? app.containerPort,
        healthCheckPath: body.healthCheckPath ?? app.healthCheckPath,
        healthIntervalSeconds: body.healthIntervalSeconds ?? app.healthIntervalSeconds,
        healthTimeoutSeconds: body.healthTimeoutSeconds ?? app.healthTimeoutSeconds,
        healthRetries: body.healthRetries ?? app.healthRetries,
        healthStartPeriodSeconds: body.healthStartPeriodSeconds ?? app.healthStartPeriodSeconds,
      });
    } catch (err) {
      if (err instanceof ProvisioningError) {
        throw new BadRequestException(err.message);
      }
      throw err;
    }

    const startupTimeoutSeconds =
      body.startupTimeoutSeconds !== undefined
        ? Number(body.startupTimeoutSeconds)
        : app.startupTimeoutSeconds;
    if (!Number.isInteger(startupTimeoutSeconds) || startupTimeoutSeconds < 5 || startupTimeoutSeconds > 120) {
      throw new BadRequestException('startupTimeoutSeconds must be an integer between 5 and 120');
    }

    const cpuMillicoresLimit =
      body.cpuMillicoresLimit !== undefined
        ? Number(body.cpuMillicoresLimit)
        : app.cpuMillicoresLimit;
    if (!Number.isInteger(cpuMillicoresLimit) || cpuMillicoresLimit < 50 || cpuMillicoresLimit > 250) {
      throw new BadRequestException('cpuMillicoresLimit must be between 50 and 250 millicores within FREE plan limits');
    }

    const memoryMbLimit =
      body.memoryMbLimit !== undefined
        ? Number(body.memoryMbLimit)
        : app.memoryMbLimit;
    if (!Number.isInteger(memoryMbLimit) || memoryMbLimit < 32 || memoryMbLimit > 256) {
      throw new BadRequestException('memoryMbLimit must be between 32 and 256 MiB within FREE plan limits');
    }

    const workloadType =
      body.workloadType !== undefined ? this.validateWorkloadType(body.workloadType) : app.workloadType;
    const entrypoint = this.validateCommandArgs(body.entrypoint, 'entrypoint');
    const command = this.validateCommandArgs(body.command, 'command');
    if (entrypoint?.length || command?.length) {
      throw new BadRequestException('Managed workloads use the command and entrypoint from the approved image.');
    }
    const healthHeartbeatPath = this.validateHeartbeatPath(body.healthHeartbeatPath);
    const healthHeartbeatMaxAgeSec =
      body.healthHeartbeatMaxAgeSec !== undefined
        ? Number(body.healthHeartbeatMaxAgeSec)
        : app.healthHeartbeatMaxAgeSec;
    if (!Number.isInteger(healthHeartbeatMaxAgeSec) || healthHeartbeatMaxAgeSec < 15 || healthHeartbeatMaxAgeSec > 3600) {
      throw new BadRequestException('healthHeartbeatMaxAgeSec must be between 15 and 3600');
    }

    const updateData = {
      ...validated,
      workloadType,
      startupTimeoutSeconds,
      cpuMillicoresLimit,
      memoryMbLimit,
      healthHeartbeatMaxAgeSec,
      ...(entrypoint !== undefined ? { entrypointJson: entrypoint as never } : {}),
      ...(command !== undefined ? { commandJson: command as never } : {}),
      ...(healthHeartbeatPath !== undefined ? { healthHeartbeatPath } : {}),
      configVersion: { increment: 1 as const },
    };

    const prisma = await this.databaseService.getVerifiedClient();
    await prisma.$transaction(async (tx) => {
      await tx.containerApplication.update({
        where: { id: app.id },
        data: updateData,
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'container_app.config_updated',
        targetType: 'container_application',
        targetId: app.id,
        metadata: { ...validated, startupTimeoutSeconds, cpuMillicoresLimit, memoryMbLimit },
      });
    });

    return this.getApplication(userId, workspaceId, app.id);
  }

  async bulkImportEnvironmentVariables(
    userId: string,
    workspaceId: string,
    appId: string,
    body: { rawText?: unknown; isSecret?: unknown },
  ) {
    if (typeof body.rawText !== 'string') {
      throw new BadRequestException('rawText string is required');
    }
    let variables;
    try {
      variables = parseContainerEnvBulkImport(body.rawText, Boolean(body.isSecret));
    } catch (err) {
      if (err instanceof ProvisioningError) {
        throw new BadRequestException(err.message);
      }
      throw err;
    }
    return this.setEnvironmentVariables(userId, workspaceId, appId, { variables });
  }

  async setEnvironmentVariables(
    userId: string,
    workspaceId: string,
    appId: string,
    body: {
      variables?: Array<{
        key?: unknown;
        value?: unknown;
        isSecret?: unknown;
        isRequired?: unknown;
        secretId?: unknown;
      }>;
    },
  ) {
    const member = await this.authz.requireMembership(userId, workspaceId, [
      'OWNER',
      'ADMIN',
      'DEVELOPER',
    ]);
    const { app, resource } = await this.resolveAuthorizedApp(workspaceId, appId);
    if (!app) throw new NotFoundException('Container application not provisioned');
    if (resource.isSimulation) {
      throw new BadRequestException('Simulated MOCK container resources cannot be mutated');
    }
    if (!Array.isArray(body.variables)) {
      throw new BadRequestException('variables array is required');
    }
    if (body.variables.length > 50) {
      throw new BadRequestException('Maximum 50 environment variables allowed');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const validated: Array<{
      key: string;
      value: string;
      isSecret: boolean;
      isRequired: boolean;
      secretId: string | null;
    }> = [];
    for (const item of body.variables) {
      if (typeof item.key !== 'string') {
        throw new BadRequestException('Each variable requires a string key');
      }
      const secretId = typeof item.secretId === 'string' && item.secretId.trim() ? item.secretId.trim() : null;
      if (!secretId && typeof item.value !== 'string') {
        throw new BadRequestException('Each non-referenced variable requires a string value');
      }
      let key: string;
      let value = '';
      try {
        key = validateContainerEnvKey(item.key);
        if (!secretId) {
          value = validateContainerEnvValue(String(item.value ?? ''));
        }
      } catch (err) {
        throw new BadRequestException(err instanceof Error ? err.message : 'Invalid env var');
      }
      if (secretId) {
        const sec = await prisma.secret.findFirst({ where: { id: secretId, workspaceId } });
        if (!sec || sec.status !== 'ACTIVE') {
          throw new BadRequestException(`Referenced secret "${secretId}" not found or is not ACTIVE`);
        }
      }
      const isSecret = Boolean(item.isSecret) || Boolean(secretId);
      const isRequired = Boolean(item.isRequired);
      if (isSecret && member.role === 'DEVELOPER') {
        throw new ForbiddenException('Only OWNER or ADMIN can create or update secret variables');
      }
      validated.push({ key, value, isSecret, isRequired, secretId });
    }

    const existingRows = await prisma.containerEnvironmentVariable.findMany({
      where: { workspaceId, applicationId: app.id },
    });
    const existingSecretKeys = new Set(existingRows.filter((r) => r.isSecret).map((r) => r.key));
    if (member.role === 'DEVELOPER') {
      for (const item of validated) {
        if (existingSecretKeys.has(item.key)) {
          throw new ForbiddenException(`DEVELOPER cannot overwrite secret variable ${item.key}`);
        }
      }
    }

    await prisma.$transaction(async (tx) => {
      for (const item of validated) {
        if (item.secretId) {
          await tx.containerEnvironmentVariable.upsert({
            where: { applicationId_key: { applicationId: app.id, key: item.key } },
            update: {
              isSecret: true,
              isRequired: item.isRequired,
              secretId: item.secretId,
              valuePlaintext: null,
              valueCiphertext: null,
            },
            create: {
              workspaceId,
              applicationId: app.id,
              key: item.key,
              isSecret: true,
              isRequired: item.isRequired,
              secretId: item.secretId,
            },
          });
          await tx.secretBinding.upsert({
            where: {
              targetType_targetId_envVarName: {
                targetType: 'CONTAINER_APP',
                targetId: app.id,
                envVarName: item.key,
              },
            },
            update: { secretId: item.secretId },
            create: {
              workspaceId,
              secretId: item.secretId,
              targetType: 'CONTAINER_APP',
              targetId: app.id,
              envVarName: item.key,
            },
          });
        } else if (item.isSecret) {
          const ciphertext = encryptScopedSecret(
            item.value,
            CONTAINER_ENV_KEY_NAME,
            `container-env:${workspaceId}:${app.id}:${item.key}`,
          );
          await tx.containerEnvironmentVariable.upsert({
            where: { applicationId_key: { applicationId: app.id, key: item.key } },
            update: {
              isSecret: true,
              isRequired: item.isRequired,
              secretId: null,
              valuePlaintext: null,
              valueCiphertext: ciphertext,
            },
            create: {
              workspaceId,
              applicationId: app.id,
              key: item.key,
              isSecret: true,
              isRequired: item.isRequired,
              secretId: null,
              valueCiphertext: ciphertext,
            },
          });
        } else {
          await tx.containerEnvironmentVariable.upsert({
            where: { applicationId_key: { applicationId: app.id, key: item.key } },
            update: {
              isSecret: false,
              isRequired: item.isRequired,
              secretId: null,
              valuePlaintext: item.value,
              valueCiphertext: null,
            },
            create: {
              workspaceId,
              applicationId: app.id,
              key: item.key,
              isSecret: false,
              isRequired: item.isRequired,
              secretId: null,
              valuePlaintext: item.value,
            },
          });
        }
      }
      await tx.containerApplication.update({
        where: { id: app.id },
        data: { configVersion: { increment: 1 } },
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'container_app.env_updated',
        targetType: 'container_application',
        targetId: app.id,
        metadata: {
          keys: validated.map((v) => v.key).join(','),
        },
      });
    });

    return this.getApplication(userId, workspaceId, app.id);
  }

  async deleteEnvironmentVariable(
    userId: string,
    workspaceId: string,
    appId: string,
    key: string,
  ) {
    const member = await this.authz.requireMembership(userId, workspaceId, [
      'OWNER',
      'ADMIN',
      'DEVELOPER',
    ]);
    const { app } = await this.resolveAuthorizedApp(workspaceId, appId);
    if (!app) throw new NotFoundException('Container application not found');
    const prisma = await this.databaseService.getVerifiedClient();
    const existing = await prisma.containerEnvironmentVariable.findUnique({
      where: { applicationId_key: { applicationId: app.id, key } },
    });
    if (!existing) throw new NotFoundException('Environment variable not found');
    if (existing.isSecret && member.role === 'DEVELOPER') {
      throw new ForbiddenException('Only OWNER or ADMIN can delete secret variables');
    }
    await prisma.$transaction(async (tx) => {
      await tx.containerEnvironmentVariable.delete({ where: { id: existing.id } });
      await tx.containerApplication.update({
        where: { id: app.id },
        data: { configVersion: { increment: 1 } },
      });
    });
    return { deleted: true };
  }

  async listDeployments(userId: string, workspaceId: string, appId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const { app } = await this.resolveAuthorizedApp(workspaceId, appId);
    return app?.deployments ?? [];
  }

  async createDeployment(
    userId: string,
    workspaceId: string,
    appId: string,
    body: {
      approvedImageKey?: unknown;
      buildId?: unknown;
      containerPort?: unknown;
      healthCheckPath?: unknown;
      [key: string]: unknown;
    },
  ) {
    assertNoPrivilegedRuntimeOverrides(body as Record<string, unknown>);
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { app, resource } = await this.resolveAuthorizedApp(workspaceId, appId);
    if (!app || resource.status !== 'READY') {
      throw new ConflictException(`Container application is not READY (${resource.status})`);
    }
    if (resource.isSimulation) {
      throw new BadRequestException('Cannot deploy to a simulated MOCK resource');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    let image: {
      key: string;
      reference: string;
      digest: string;
      defaultPort: number;
      healthCheckPath: string;
    };

    let buildMeta: {
      gitCommitSha?: string | null;
      gitBranch?: string | null;
      gitCommitMessage?: string | null;
    } = {};

    if (typeof body.buildId === 'string' && body.buildId.trim()) {
      const build = await prisma.containerBuild.findFirst({
        where: { id: body.buildId.trim(), workspaceId },
        include: { repo: true },
      });
      if (!build) {
        throw new NotFoundException('Container build not found.');
      }
      if (build.status !== 'SUCCEEDED' || !build.imageDigest) {
        throw new ConflictException(
          `Build ${build.id} is not deployable (status=${build.status}). Failed or incomplete builds cannot be deployed.`,
        );
      }
      buildMeta = {
        gitCommitSha: build.gitCommitSha,
        gitBranch: build.gitBranch,
        gitCommitMessage: build.gitCommitMessage,
      };
      image = {
        key: 'private-registry-trusted-build',
        reference: `127.0.0.1:5000/${build.repo.repositoryPath}@${build.imageDigest}`,
        digest: build.imageDigest,
        defaultPort: 8080,
        healthCheckPath: '/',
      };
      await prisma.containerImageArtifact.updateMany({
        where: { repoId: build.repoId, digest: build.imageDigest, workspaceId },
        data: { isPinnedByDeployment: true },
      });
    } else {
      const imageKey =
        typeof body.approvedImageKey === 'string' && body.approvedImageKey.trim()
          ? body.approvedImageKey.trim()
          : app.approvedImageKey;

      try {
        image = resolveApprovedContainerImage(imageKey);
      } catch (err) {
        throw new BadRequestException(err instanceof Error ? err.message : 'Invalid image');
      }
    }

    const containerPort =
      body.containerPort !== undefined ? Number(body.containerPort) : app.containerPort;
    const healthCheckPath =
      typeof body.healthCheckPath === 'string' && body.healthCheckPath.startsWith('/')
        ? body.healthCheckPath.trim()
        : app.healthCheckPath;
    const buildIdValue = typeof body.buildId === 'string' && body.buildId.trim() ? body.buildId.trim() : null;

    const latest = await prisma.containerDeployment.findFirst({
      where: { applicationId: app.id },
      orderBy: { versionNumber: 'desc' },
    });
    const nextVersion = (latest?.versionNumber ?? 0) + 1;
    const { envMap, secretRefs } = await this.resolveAppEnvWithRefs(workspaceId, app.id);
    const attachedVolumes = await prisma.containerVolume.findMany({
      where: { workspaceId, applicationId: app.id, status: 'ATTACHED' },
      orderBy: { createdAt: 'asc' },
    });
    const managedVolumes = attachedVolumes.map((v) => ({
      dockerVolumeName: v.dockerVolumeName,
      mountPath: v.mountPath,
    }));
    const extraHostnames = (app.domains ?? [])
      .filter((d) => !d.isPrimary && d.isCustom && d.verifiedAt && d.status === 'ACTIVE')
      .map((d) => d.hostname);

    const serviceBindings = await prisma.containerServiceBinding.findMany({
      where: { workspaceId, applicationId: app.id },
      select: { resourceId: true, resourceType: true, envVarPrefix: true },
    });

    const deployment = await prisma.containerDeployment.create({
      data: {
        workspaceId,
        applicationId: app.id,
        versionNumber: nextVersion,
        status: 'QUEUED',
        approvedImageKey: image.key,
        imageReference: image.reference,
        imageDigest: image.digest,
        containerPort,
        healthCheckPath,
        buildId: buildIdValue,
        gitCommitSha: buildMeta.gitCommitSha ?? null,
        gitBranch: buildMeta.gitBranch ?? null,
        gitCommitMessage: buildMeta.gitCommitMessage ?? null,
        configVersion: app.configVersion,
        envSnapshotJson: Object.keys(envMap),
        secretRefsJson: secretRefs as never,
        volumeSnapshotJson: attachedVolumes.map((v) => ({
          id: v.id,
          name: v.name,
          mountPath: v.mountPath,
          sizeMb: v.sizeMb,
        })),
        configSnapshotJson: {
          workloadType: app.workloadType,
          entrypoint: Array.isArray(app.entrypointJson) ? app.entrypointJson : null,
          command: Array.isArray(app.commandJson) ? app.commandJson : null,
          containerPort,
          healthCheckPath,
          healthHeartbeatPath: app.healthHeartbeatPath ?? null,
          healthHeartbeatMaxAgeSec: app.healthHeartbeatMaxAgeSec,
          cpuMillicoresLimit: app.cpuMillicoresLimit,
          memoryMbLimit: app.memoryMbLimit,
          pidsLimit: app.pidsLimit,
          tmpfsMbLimit: app.tmpfsMbLimit,
          startupTimeoutSeconds: app.startupTimeoutSeconds,
          configVersion: app.configVersion,
          serviceBindings,
        },
        createdByUserId: userId,
      },
    });

    const cfg = loadContainerHostingConfigFromEnv();
    const agent = new RuntimeAgentClient(cfg);
    const prevContainerName = app.activeContainerName;
    const newContainerName = deriveManagedContainerName(resource.id, deployment.id);
    const imageArg = isPrivateRegistryImmutableRef(image.reference) ? image.reference : image.key;
    const healthAttempts = Math.max(5, Math.ceil((app.startupTimeoutSeconds || 30) / 1.5));
    const singleWriterVolumeMode = attachedVolumes.length > 0 || app.workloadType === 'BACKGROUND_WORKER';
    let stoppedPrevForVolume = false;

    try {
      await prisma.containerDeployment.update({
        where: { id: deployment.id },
        data: { status: 'DEPLOYING' },
      });
      if (!isPrivateRegistryImmutableRef(image.reference)) {
        await agent.pullApprovedImage(image.key);
      }

      // If writable persistent volumes are attached, stop previous writer before starting candidate
      if (singleWriterVolumeMode && prevContainerName) {
        await agent.removeRoute(resource.id).catch(() => undefined);
        await agent.stopContainer(prevContainerName, resource.id).catch(() => undefined);
        stoppedPrevForVolume = true;
      }

      await prisma.containerDeployment.update({
        where: { id: deployment.id },
        data: { status: 'STARTING', startedAt: new Date(), containerName: newContainerName },
      });

      const { container } = await agent.createContainer({
        workspaceId,
        resourceId: resource.id,
        applicationId: app.id,
        deploymentId: deployment.id,
        imageKeyOrRef: imageArg,
        containerPort,
        cpuMillicoresLimit: app.cpuMillicoresLimit,
        memoryMbLimit: app.memoryMbLimit,
        pidsLimit: app.pidsLimit,
        tmpfsMbLimit: app.tmpfsMbLimit,
        envVars: envMap,
        managedVolumes,
        entrypoint: Array.isArray(app.entrypointJson) ? app.entrypointJson.map(String) : undefined,
        command: Array.isArray(app.commandJson) ? app.commandJson.map(String) : undefined,
      });

      const { container: started } = await agent.startContainer(container.containerName, resource.id);

      await prisma.containerDeployment.update({
        where: { id: deployment.id },
        data: { status: 'HEALTH_CHECKING', containerId: started.containerId },
      });

      // Probe candidate directly BEFORE switching the live Traefik route
      let candidateHealthy = false;
      for (let i = 0; i < healthAttempts; i += 1) {
        if (app.workloadType === 'BACKGROUND_WORKER') {
          const insp = await agent.inspectContainer(started.containerName, resource.id).catch(() => null);
          if (insp?.container?.running) {
            candidateHealthy = true;
            break;
          }
        } else {
          const probe = await agent
            .probeContainerHealth(started.containerName, resource.id, containerPort, healthCheckPath)
            .catch(() => ({ healthy: false, statusCode: 0 }));
          if (probe.healthy) {
            candidateHealthy = true;
            break;
          }
        }
        await new Promise((r) => setTimeout(r, 1200));
      }
      if (!candidateHealthy) {
        throw new ProvisioningError(
          'HEALTH_CHECK_FAILED',
          `Candidate deployment failed health verification on ${healthCheckPath} (port ${containerPort}). Previous healthy deployment preserved.`,
          false,
        );
      }

      if (app.workloadType !== 'BACKGROUND_WORKER') {
        await agent.publishRoute({
          resourceId: resource.id,
          hostname: app.defaultHostname,
          extraHostnames,
          containerName: started.containerName,
          containerPort,
          healthCheckPath,
        });

        // Allow Traefik file-watch loop (~1s) to swap to the new candidate route
        await new Promise((r) => setTimeout(r, 1500));
        await waitForIngressHealth(app.defaultHostname, healthCheckPath, cfg.httpPort, 15);
      }

      if (!singleWriterVolumeMode && prevContainerName && prevContainerName !== started.containerName) {
        await agent.stopContainer(prevContainerName, resource.id).catch(() => undefined);
      }

      await prisma.$transaction(async (tx) => {
        if (app.activeDeploymentId) {
          await tx.containerDeployment.updateMany({
            where: { id: app.activeDeploymentId, status: 'READY' },
            data: { status: 'SUPERSEDED', stoppedAt: new Date() },
          });
        }
        await tx.containerDeployment.update({
          where: { id: deployment.id },
          data: { status: 'READY', readyAt: new Date() },
        });
        await tx.containerApplication.update({
          where: { id: app.id },
          data: {
            approvedImageKey: image.key,
            imageReference: image.reference,
            imageDigest: image.digest,
            containerPort,
            healthCheckPath,
            activeDeploymentId: deployment.id,
            activeContainerId: started.containerId,
            activeContainerName: started.containerName,
            runtimeState: 'RUNNING',
            healthStatus: 'HEALTHY',
            errorCode: null,
            errorMessage: null,
          },
        });
        await tx.containerDomain.updateMany({
          where: { applicationId: app.id, isPrimary: true },
          data: { status: 'ACTIVE' },
        });
        await this.audit.record(tx, {
          workspaceId,
          actorUserId: userId,
          action: 'container_app.deployed',
          targetType: 'container_application',
          targetId: app.id,
          metadata: {
            deploymentId: deployment.id,
            versionNumber: nextVersion,
            imageKey: image.key,
          },
        });
      });

      return this.getApplication(userId, workspaceId, app.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Deployment failed';
      await agent.removeContainer(newContainerName, resource.id).catch(() => undefined);

      // Restore previous container and route if stopped for single-writer volume mode
      if (stoppedPrevForVolume && prevContainerName && app.activeDeploymentId) {
        await agent.startContainer(prevContainerName, resource.id).catch(() => undefined);
        await agent
          .publishRoute({
            resourceId: resource.id,
            hostname: app.defaultHostname,
            extraHostnames,
            containerName: prevContainerName,
            containerPort: app.containerPort,
            healthCheckPath: app.healthCheckPath,
          })
          .catch(() => undefined);
        await new Promise((r) => setTimeout(r, 1500));
        await waitForIngressHealth(app.defaultHostname, app.healthCheckPath, cfg.httpPort, 10).catch(() => undefined);
      }

      await prisma.containerDeployment.update({
        where: { id: deployment.id },
        data: {
          status: 'FAILED',
          errorCode: err instanceof ProvisioningError ? err.code : 'DEPLOYMENT_FAILED',
          errorMessage: msg,
        },
      });
      throw new BadRequestException(msg);
    }
  }

  async activateDeployment(
    userId: string,
    workspaceId: string,
    appId: string,
    deploymentId: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { app, resource } = await this.resolveAuthorizedApp(workspaceId, appId);
    if (!app || resource.status !== 'READY') {
      throw new ConflictException('Container application is not READY');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const target = await prisma.containerDeployment.findFirst({
      where: { id: deploymentId, workspaceId, applicationId: app.id },
    });
    if (!target) throw new NotFoundException('Deployment not found');
    if (target.status !== 'READY' && target.status !== 'SUPERSEDED' && target.status !== 'STOPPED') {
      throw new BadRequestException(`Cannot roll back to deployment in status ${target.status}`);
    }

    // Verify immutable artifact integrity if backed by a private build
    if (target.buildId) {
      const build = await prisma.containerBuild.findFirst({
        where: { id: target.buildId, workspaceId },
      });
      if (!build || build.status !== 'SUCCEEDED' || build.imageDigest !== target.imageDigest) {
        throw new ConflictException(
          'Target deployment artifact is missing, corrupted, or failed integrity verification.',
        );
      }
    }

    // Re-validate current secret authorization (revoked secrets fail closed on rollback)
    const { envMap } = await this.resolveAppEnvWithRefs(workspaceId, app.id);

    const cfg = loadContainerHostingConfigFromEnv();
    const agent = new RuntimeAgentClient(cfg);
    const prevContainerName = app.activeContainerName;
    const prevDeploymentId = app.activeDeploymentId;

    const targetContainerName =
      target.containerName ?? deriveManagedContainerName(resource.id, target.id);
    const attachedVolumes = await prisma.containerVolume.findMany({
      where: { workspaceId, applicationId: app.id, status: 'ATTACHED' },
      orderBy: { createdAt: 'asc' },
    });
    const managedVolumes = attachedVolumes.map((v) => ({
      dockerVolumeName: v.dockerVolumeName,
      mountPath: v.mountPath,
    }));
    const extraHostnames = (app.domains ?? [])
      .filter((d) => !d.isPrimary && d.isCustom && d.verifiedAt && d.status === 'ACTIVE')
      .map((d) => d.hostname);
    const imageArg = isPrivateRegistryImmutableRef(target.imageReference)
      ? target.imageReference
      : target.approvedImageKey;

    const singleWriterVolumeMode = attachedVolumes.length > 0 || app.workloadType === 'BACKGROUND_WORKER';
    const prevTargetStatus = target.status;
    await prisma.containerDeployment.update({
      where: { id: target.id },
      data: { status: 'HEALTH_CHECKING' },
    });
    if (singleWriterVolumeMode && prevContainerName && prevDeploymentId !== target.id) {
      await agent.removeRoute(resource.id).catch(() => undefined);
      await agent.stopContainer(prevContainerName, resource.id).catch(() => undefined);
    }

    if (!isPrivateRegistryImmutableRef(target.imageReference)) {
      await agent.pullApprovedImage(target.approvedImageKey);
    }
    const { container } = await agent.createContainer({
      workspaceId,
      resourceId: resource.id,
      applicationId: app.id,
      deploymentId: target.id,
      imageKeyOrRef: imageArg,
      containerPort: target.containerPort,
      cpuMillicoresLimit: app.cpuMillicoresLimit,
      memoryMbLimit: app.memoryMbLimit,
      pidsLimit: app.pidsLimit,
      tmpfsMbLimit: app.tmpfsMbLimit,
      envVars: envMap,
      managedVolumes,
      entrypoint: Array.isArray(app.entrypointJson) ? app.entrypointJson.map(String) : undefined,
      command: Array.isArray(app.commandJson) ? app.commandJson.map(String) : undefined,
    });
    const { container: started } = await agent.startContainer(container.containerName, resource.id);

    const healthAttempts = Math.max(5, Math.ceil((app.startupTimeoutSeconds || 30) / 1.5));
    let rollbackHealthy = false;
    for (let i = 0; i < healthAttempts; i += 1) {
      if (app.workloadType === 'BACKGROUND_WORKER') {
        const insp = await agent.inspectContainer(started.containerName, resource.id).catch(() => null);
        if (insp?.container?.running) {
          rollbackHealthy = true;
          break;
        }
      } else {
        const probe = await agent
          .probeContainerHealth(started.containerName, resource.id, target.containerPort, target.healthCheckPath)
          .catch(() => ({ healthy: false, statusCode: 0 }));
        if (probe.healthy) {
          rollbackHealthy = true;
          break;
        }
      }
      await new Promise((r) => setTimeout(r, 1200));
    }
    if (!rollbackHealthy) {
      await prisma.containerDeployment.update({
        where: { id: target.id },
        data: { status: prevTargetStatus },
      });
      await agent.removeContainer(started.containerName, resource.id).catch(() => undefined);
      if (singleWriterVolumeMode && prevContainerName && prevDeploymentId !== target.id) {
        await agent.startContainer(prevContainerName, resource.id).catch(() => undefined);
        await agent
          .publishRoute({
            resourceId: resource.id,
            hostname: app.defaultHostname,
            extraHostnames,
            containerName: prevContainerName,
            containerPort: app.containerPort,
            healthCheckPath: app.healthCheckPath,
          })
          .catch(() => undefined);
        await new Promise((r) => setTimeout(r, 1500));
        await waitForIngressHealth(app.defaultHostname, app.healthCheckPath, cfg.httpPort, 10).catch(() => undefined);
      }
      throw new ConflictException(
        `Rollback candidate v${target.versionNumber} failed health check; previous deployment preserved.`,
      );
    }

    if (app.workloadType !== 'BACKGROUND_WORKER') {
      await agent.publishRoute({
        resourceId: resource.id,
        hostname: app.defaultHostname,
        extraHostnames,
        containerName: started.containerName,
        containerPort: target.containerPort,
        healthCheckPath: target.healthCheckPath,
      });
      await new Promise((r) => setTimeout(r, 1500));
      await waitForIngressHealth(app.defaultHostname, target.healthCheckPath, cfg.httpPort, 15);
    }

    if (!singleWriterVolumeMode && prevContainerName && prevDeploymentId !== target.id) {
      await agent.stopContainer(prevContainerName, resource.id).catch(() => undefined);
    }

    await prisma.$transaction(async (tx) => {
      if (app.activeDeploymentId && app.activeDeploymentId !== target.id) {
        await tx.containerDeployment.updateMany({
          where: { id: app.activeDeploymentId, status: 'READY' },
          data: { status: 'SUPERSEDED', stoppedAt: new Date() },
        });
      }
      await tx.containerDeployment.update({
        where: { id: target.id },
        data: {
          status: 'READY',
          containerId: started.containerId,
          containerName: started.containerName,
          rollbackFromDeploymentId: app.activeDeploymentId ?? null,
          readyAt: new Date(),
        },
      });
      await tx.containerApplication.update({
        where: { id: app.id },
        data: {
          approvedImageKey: target.approvedImageKey,
          imageReference: target.imageReference,
          imageDigest: target.imageDigest,
          containerPort: target.containerPort,
          healthCheckPath: target.healthCheckPath,
          activeDeploymentId: target.id,
          activeContainerId: started.containerId,
          activeContainerName: started.containerName,
          runtimeState: 'RUNNING',
          healthStatus: 'HEALTHY',
        },
      });
      await tx.containerDomain.updateMany({
        where: { applicationId: app.id, isPrimary: true },
        data: { status: 'ACTIVE' },
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'container_app.rolled_back',
        targetType: 'container_application',
        targetId: app.id,
        metadata: {
          deploymentId: target.id,
          versionNumber: target.versionNumber,
          containerName: targetContainerName,
        },
      });
    });

    return this.getApplication(userId, workspaceId, app.id);
  }

  async stopApplication(userId: string, workspaceId: string, appId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { app, resource } = await this.resolveAuthorizedApp(workspaceId, appId);
    if (!app || !app.activeContainerName) {
      throw new ConflictException('No active container to stop');
    }
    const agent = new RuntimeAgentClient();
    await agent.removeRoute(resource.id);
    await agent.stopContainer(app.activeContainerName, resource.id);

    const prisma = await this.databaseService.getVerifiedClient();
    await prisma.$transaction(async (tx) => {
      await tx.containerApplication.update({
        where: { id: app.id },
        data: { runtimeState: 'STOPPED', healthStatus: 'STOPPED' },
      });
      if (app.activeDeploymentId) {
        await tx.containerDeployment.update({
          where: { id: app.activeDeploymentId },
          data: { status: 'STOPPED', stoppedAt: new Date() },
        });
      }
      await tx.containerDomain.updateMany({
        where: { applicationId: app.id, isPrimary: true },
        data: { status: 'INACTIVE' },
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'container_app.stopped',
        targetType: 'container_application',
        targetId: app.id,
        metadata: { containerName: app.activeContainerName },
      });
    });

    return this.getApplication(userId, workspaceId, app.id);
  }

  async startApplication(userId: string, workspaceId: string, appId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { app, resource } = await this.resolveAuthorizedApp(workspaceId, appId);
    if (!app || !app.activeContainerName) {
      throw new ConflictException('No container available to start');
    }
    await this.resolveAppEnvWithRefs(workspaceId, app.id);
    const cfg = loadContainerHostingConfigFromEnv();
    const agent = new RuntimeAgentClient(cfg);
    const { container: started } = await agent.startContainer(app.activeContainerName, resource.id);
    const extraHostnames = (app.domains ?? [])
      .filter((d) => !d.isPrimary && d.isCustom && d.verifiedAt && d.status === 'ACTIVE')
      .map((d) => d.hostname);
    if (app.workloadType !== 'BACKGROUND_WORKER') {
      await agent.publishRoute({
        resourceId: resource.id,
        hostname: app.defaultHostname,
        extraHostnames,
        containerName: started.containerName,
        containerPort: app.containerPort,
        healthCheckPath: app.healthCheckPath,
      });
      await waitForIngressHealth(
        app.defaultHostname,
        app.healthCheckPath,
        cfg.httpPort,
        Math.max(5, Math.ceil((app.startupTimeoutSeconds || 30) / 0.8)),
      );
    }

    const prisma = await this.databaseService.getVerifiedClient();
    await prisma.$transaction(async (tx) => {
      await tx.containerApplication.update({
        where: { id: app.id },
        data: { runtimeState: 'RUNNING', healthStatus: 'HEALTHY' },
      });
      if (app.activeDeploymentId) {
        await tx.containerDeployment.update({
          where: { id: app.activeDeploymentId },
          data: { status: 'READY', readyAt: new Date() },
        });
      }
      await tx.containerDomain.updateMany({
        where: { applicationId: app.id, isPrimary: true },
        data: { status: 'ACTIVE' },
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'container_app.started',
        targetType: 'container_application',
        targetId: app.id,
        metadata: { containerName: started.containerName },
      });
    });

    return this.getApplication(userId, workspaceId, app.id);
  }

  async restartApplication(userId: string, workspaceId: string, appId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { app, resource } = await this.resolveAuthorizedApp(workspaceId, appId);
    if (!app || !app.activeContainerName) {
      throw new ConflictException('No container available to restart');
    }
    await this.resolveAppEnvWithRefs(workspaceId, app.id);
    const cfg = loadContainerHostingConfigFromEnv();
    const agent = new RuntimeAgentClient(cfg);
    const { container: restarted } = await agent.restartContainer(app.activeContainerName, resource.id);
    const extraHostnames = (app.domains ?? [])
      .filter((d) => !d.isPrimary && d.isCustom && d.verifiedAt && d.status === 'ACTIVE')
      .map((d) => d.hostname);
    if (app.workloadType !== 'BACKGROUND_WORKER') {
      await agent.publishRoute({
        resourceId: resource.id,
        hostname: app.defaultHostname,
        extraHostnames,
        containerName: restarted.containerName,
        containerPort: app.containerPort,
        healthCheckPath: app.healthCheckPath,
      });
      await waitForIngressHealth(
        app.defaultHostname,
        app.healthCheckPath,
        cfg.httpPort,
        Math.max(5, Math.ceil((app.startupTimeoutSeconds || 30) / 0.8)),
      );
    }

    const prisma = await this.databaseService.getVerifiedClient();
    await prisma.$transaction(async (tx) => {
      await tx.containerApplication.update({
        where: { id: app.id },
        data: { runtimeState: 'RUNNING', healthStatus: 'HEALTHY' },
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'container_app.restarted',
        targetType: 'container_application',
        targetId: app.id,
        metadata: { containerName: restarted.containerName },
      });
    });

    return this.getApplication(userId, workspaceId, app.id);
  }

  async getLogs(
    userId: string,
    workspaceId: string,
    appId: string,
    tail = 100,
    search?: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { app, resource } = await this.resolveAuthorizedApp(workspaceId, appId);
    if (!app || !app.activeContainerName) {
      return {
        lines: [],
        redacted: true,
        truncated: false,
        retrievedAt: new Date().toISOString(),
        notice: 'No active container instance is currently attached.',
      };
    }
    const agent = new RuntimeAgentClient();
    const boundedTail = Math.min(500, Math.max(1, Math.floor(tail || 100)));
    const result = await agent.readLogs(app.activeContainerName, resource.id, boundedTail);
    const term = (search ?? '').trim().toLowerCase();
    const lines = term
      ? result.lines.filter((l) => l.toLowerCase().includes(term))
      : result.lines;
    return {
      lines,
      redacted: true,
      truncated: result.lines.length >= boundedTail,
      retrievedAt: new Date().toISOString(),
      notice:
        'Logs are bounded, ANSI-stripped, and secret-redacted. Application-generated logs may still contain sensitive runtime context.',
    };
  }

  async getRuntimeStats(userId: string, workspaceId: string, appId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const { app, resource } = await this.resolveAuthorizedApp(workspaceId, appId);
    const observedAt = new Date().toISOString();
    if (!app || !app.activeContainerName) {
      return {
        available: false,
        unavailableReason: 'Container is stopped or has no active deployment.',
        observedAt,
        uptimeSeconds: null,
        restartCount: 0,
        limits: {
          cpuMillicores: app?.cpuMillicoresLimit ?? 250,
          memoryMb: app?.memoryMbLimit ?? 256,
        },
        stats: {
          containerName: '',
          cpuPercent: 0,
          memoryUsageBytes: 0,
          memoryLimitBytes: 0,
          pidsCurrent: 0,
        },
        observations: app?.observations ?? [],
      };
    }

    const agent = new RuntimeAgentClient();
    const [{ container }, { stats }] = await Promise.all([
      agent.inspectContainer(app.activeContainerName, resource.id),
      agent.readStats(app.activeContainerName, resource.id),
    ]);

    const runtimeState = container.running ? 'RUNNING' : 'STOPPED';
    const healthStatus = container.running ? app.healthStatus : 'UNKNOWN';
    const uptimeSeconds =
      container.running && container.startedAt
        ? Math.max(0, Math.floor((Date.now() - new Date(container.startedAt).getTime()) / 1000))
        : null;

    const prisma = await this.databaseService.getVerifiedClient();
    await prisma.containerRuntimeObservation.create({
      data: {
        workspaceId,
        applicationId: app.id,
        deploymentId: app.activeDeploymentId,
        containerId: container.containerId,
        runtimeState,
        healthStatus,
        cpuPercent: stats.cpuPercent,
        memoryUsageBytes: BigInt(stats.memoryUsageBytes),
        memoryLimitBytes: BigInt(stats.memoryLimitBytes),
        pidsCurrent: stats.pidsCurrent,
        restartCount: container.restartCount,
      },
    });

    const latestObs = await prisma.containerRuntimeObservation.findMany({
      where: { workspaceId, applicationId: app.id },
      orderBy: { observedAt: 'desc' },
      take: 15,
    });

    return {
      available: container.running,
      unavailableReason: container.running ? null : 'Container process is currently STOPPED.',
      observedAt,
      uptimeSeconds,
      restartCount: container.restartCount,
      limits: {
        cpuMillicores: app.cpuMillicoresLimit,
        memoryMb: app.memoryMbLimit,
      },
      stats,
      runtimeState,
      healthStatus,
      observations: latestObs.map((o) => ({
        ...o,
        memoryUsageBytes: Number(o.memoryUsageBytes),
        memoryLimitBytes: Number(o.memoryLimitBytes),
      })),
    };
  }

  async listVolumes(userId: string, workspaceId: string, appId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const { app } = await this.resolveAuthorizedApp(workspaceId, appId);
    if (!app) throw new NotFoundException('Container application not found');
    const prisma = await this.databaseService.getVerifiedClient();
    const volumes = await prisma.containerVolume.findMany({
      where: { workspaceId, applicationId: app.id, status: { not: 'DELETED' } },
      orderBy: { createdAt: 'asc' },
    });
    const agent = new RuntimeAgentClient();
    const results = [];
    for (const v of volumes) {
      let usageBytes = Number(v.usageBytes);
      try {
        const { usage } = await agent.inspectVolumeUsage(v.dockerVolumeName);
        usageBytes = usage.usageBytes;
        await prisma.containerVolume.update({
          where: { id: v.id },
          data: { usageBytes: BigInt(usageBytes) },
        });
      } catch {
        // fallback to last recorded usage
      }
      results.push({
        id: v.id,
        name: v.name,
        mountPath: v.mountPath,
        sizeMb: v.sizeMb,
        usageBytes,
        status: v.status,
        createdAt: v.createdAt,
        quotaEnforcementNotice:
          'Logical workspace quota tracked; hard filesystem-level block quota is not enforced by local Docker Desktop default volume driver.',
      });
    }
    return results;
  }

  async createVolume(
    userId: string,
    workspaceId: string,
    appId: string,
    body: { name?: unknown; mountPath?: unknown; sizeMb?: unknown },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { app, resource } = await this.resolveAuthorizedApp(workspaceId, appId);
    if (!app || resource.isSimulation) {
      throw new BadRequestException('Persistent volumes require a provisioned trusted container application');
    }
    const rawName = typeof body.name === 'string' ? body.name.trim().toLowerCase() : '';
    if (!/^[a-z][a-z0-9-]{1,31}$/.test(rawName)) {
      throw new BadRequestException('Volume name must be 2-32 lowercase alphanumeric/hyphen characters starting with a letter');
    }
    let mountPath: string;
    try {
      mountPath = validateContainerMountPath(typeof body.mountPath === 'string' ? body.mountPath : '/data');
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : 'Invalid mountPath');
    }
    const sizeMb = body.sizeMb !== undefined ? Number(body.sizeMb) : 128;
    if (!Number.isInteger(sizeMb) || sizeMb < 16 || sizeMb > 256) {
      throw new BadRequestException('sizeMb must be an integer between 16 and 256 MiB within FREE plan limits');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const existingCount = await prisma.containerVolume.count({
      where: { workspaceId, applicationId: app.id, status: { not: 'DELETED' } },
    });
    if (existingCount >= 1) {
      throw new ConflictException('FREE plan allows at most 1 persistent volume per trusted application');
    }

    const tempId = randomBytes(6).toString('hex');
    const dockerVolumeName = deriveManagedVolumeName(workspaceId, tempId);
    const agent = new RuntimeAgentClient();
    await agent.createVolume({ workspaceId, volumeId: tempId, dockerVolumeName });

    const volume = await prisma.$transaction(async (tx) => {
      const created = await tx.containerVolume.create({
        data: {
          workspaceId,
          applicationId: app.id,
          name: rawName,
          dockerVolumeName,
          mountPath,
          sizeMb,
          status: 'ATTACHED',
        },
      });
      await tx.containerApplication.update({
        where: { id: app.id },
        data: { configVersion: { increment: 1 } },
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'container_app.volume_created',
        targetType: 'container_volume',
        targetId: created.id,
        metadata: { name: rawName, mountPath, sizeMb },
      });
      return created;
    });

    return {
      id: volume.id,
      name: volume.name,
      mountPath: volume.mountPath,
      sizeMb: volume.sizeMb,
      usageBytes: Number(volume.usageBytes),
      status: volume.status,
      createdAt: volume.createdAt,
      redeployRequired: true,
    };
  }

  async attachVolume(
    userId: string,
    workspaceId: string,
    appId: string,
    volumeId: string,
    body: { mountPath?: unknown },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { app } = await this.resolveAuthorizedApp(workspaceId, appId);
    if (!app) throw new NotFoundException('Container application not found');
    const prisma = await this.databaseService.getVerifiedClient();
    const vol = await prisma.containerVolume.findFirst({
      where: { id: volumeId, workspaceId, status: { not: 'DELETED' } },
    });
    if (!vol) throw new NotFoundException('Volume not found');
    const mountPath = validateContainerMountPath(
      typeof body?.mountPath === 'string' && body.mountPath.trim() ? body.mountPath : vol.mountPath,
    );
    await prisma.$transaction(async (tx) => {
      await tx.containerVolume.update({
        where: { id: vol.id },
        data: { applicationId: app.id, mountPath, status: 'ATTACHED' },
      });
      await tx.containerApplication.update({
        where: { id: app.id },
        data: { configVersion: { increment: 1 } },
      });
    });
    return { attached: true, mountPath, redeployRequired: true };
  }

  async detachVolume(userId: string, workspaceId: string, appId: string, volumeId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { app } = await this.resolveAuthorizedApp(workspaceId, appId);
    if (!app) throw new NotFoundException('Container application not found');
    const prisma = await this.databaseService.getVerifiedClient();
    const vol = await prisma.containerVolume.findFirst({
      where: { id: volumeId, workspaceId, applicationId: app.id, status: { not: 'DELETED' } },
    });
    if (!vol) throw new NotFoundException('Volume not found on this application');
    await prisma.$transaction(async (tx) => {
      await tx.containerVolume.update({
        where: { id: vol.id },
        data: { status: 'AVAILABLE' },
      });
      await tx.containerApplication.update({
        where: { id: app.id },
        data: { configVersion: { increment: 1 } },
      });
    });
    return { detached: true, redeployRequired: true };
  }

  async deleteVolume(
    userId: string,
    workspaceId: string,
    appId: string,
    volumeId: string,
    confirmName: unknown,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { app } = await this.resolveAuthorizedApp(workspaceId, appId);
    if (!app) throw new NotFoundException('Container application not found');
    const prisma = await this.databaseService.getVerifiedClient();
    const vol = await prisma.containerVolume.findFirst({
      where: { id: volumeId, workspaceId, status: { not: 'DELETED' } },
    });
    if (!vol) throw new NotFoundException('Volume not found');
    if (typeof confirmName !== 'string' || confirmName.trim() !== vol.name) {
      throw new BadRequestException(`confirmName must match volume name "${vol.name}"`);
    }
    if (vol.status === 'ATTACHED' && app.runtimeState === 'RUNNING') {
      throw new ConflictException('Stop or detach the volume before deleting while application is running');
    }
    const agent = new RuntimeAgentClient();
    await agent.removeVolume(vol.dockerVolumeName);
    await prisma.containerVolume.update({
      where: { id: vol.id },
      data: { status: 'DELETED', applicationId: null },
    });
    return { deleted: true };
  }

  async addCustomDomain(
    userId: string,
    workspaceId: string,
    appId: string,
    body: { hostname?: unknown },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { app } = await this.resolveAuthorizedApp(workspaceId, appId);
    if (!app) throw new NotFoundException('Container application not found');
    const rawHost = typeof body.hostname === 'string' ? body.hostname.trim().toLowerCase() : '';
    if (
      !rawHost ||
      rawHost.length > 120 ||
      !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(rawHost)
    ) {
      throw new BadRequestException('Invalid custom domain hostname');
    }
    const prisma = await this.databaseService.getVerifiedClient();
    const existing = await prisma.containerDomain.findUnique({ where: { hostname: rawHost } });
    if (existing) {
      throw new ConflictException(`Hostname "${rawHost}" is already registered`);
    }
    const verificationToken = `dc-verify-${randomBytes(12).toString('hex')}`;
    const domain = await prisma.containerDomain.create({
      data: {
        workspaceId,
        applicationId: app.id,
        hostname: rawHost,
        isPrimary: false,
        isCustom: true,
        verificationToken,
        status: 'INACTIVE',
      },
    });
    return {
      ...domain,
      txtRecordName: `_devcloud-verify.${rawHost}`,
      txtRecordValue: verificationToken,
    };
  }

  async verifyCustomDomain(
    userId: string,
    workspaceId: string,
    appId: string,
    domainId: string,
    token?: unknown,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { app, resource } = await this.resolveAuthorizedApp(workspaceId, appId);
    if (!app) throw new NotFoundException('Container application not found');
    const prisma = await this.databaseService.getVerifiedClient();
    const domain = await prisma.containerDomain.findFirst({
      where: { id: domainId, workspaceId, applicationId: app.id, isCustom: true },
    });
    if (!domain) throw new NotFoundException('Custom domain not found');
    const isLocalFixture = domain.hostname.endsWith('.devcloud.test');
    let verificationMethod: 'LOCAL_FIXTURE' | 'DNS_TXT' = 'LOCAL_FIXTURE';
    let certificateStatus = 'LOCAL_SELF_SIGNED';
    let certificateIssuer = 'Developer Cloud Local CA';
    let certificateExpiresAt: Date | null = new Date(Date.now() + 90 * 86_400_000);

    if (isLocalFixture) {
      if (typeof token !== 'string' || token.trim() !== domain.verificationToken) {
        throw new BadRequestException('Verification token does not match expected local fixture TXT token');
      }
    } else {
      // Real DNS TXT verification required for non-local domains; local token matching cannot authorize public domains
      verificationMethod = 'DNS_TXT';
      certificateStatus = 'PENDING_ACME_INFRASTRUCTURE';
      certificateIssuer = 'Pending ACME Qualification';
      certificateExpiresAt = null;
      const txtHost = `_devcloud-verify.${domain.hostname}`;
      let txtRecords: string[][] = [];
      try {
        txtRecords = await dnsPromises.resolveTxt(txtHost);
      } catch {
        throw new BadRequestException(
          `DNS TXT lookup failed for "${txtHost}". Publish TXT record with value "${domain.verificationToken}" and retry.`,
        );
      }
      const flat = txtRecords.map((chunks) => chunks.join(''));
      if (!domain.verificationToken || !flat.includes(domain.verificationToken)) {
        throw new BadRequestException(
          `DNS TXT record at "${txtHost}" does not match expected verification token.`,
        );
      }
    }

    const updated = await prisma.containerDomain.update({
      where: { id: domain.id },
      data: {
        status: 'ACTIVE',
        verifiedAt: new Date(),
        verificationMethod,
        certificateStatus,
        certificateIssuer,
        certificateExpiresAt,
      },
    });
    if (app.activeContainerName && app.runtimeState === 'RUNNING') {
      const allDomains = await prisma.containerDomain.findMany({
        where: { applicationId: app.id, status: 'ACTIVE' },
      });
      const extraHostnames = allDomains
        .filter((d) => !d.isPrimary && d.isCustom && d.verifiedAt)
        .map((d) => d.hostname);
      const agent = new RuntimeAgentClient();
      await agent.publishRoute({
        resourceId: resource.id,
        hostname: app.defaultHostname,
        extraHostnames,
        containerName: app.activeContainerName,
        containerPort: app.containerPort,
        healthCheckPath: app.healthCheckPath,
      });
    }
    return updated;
  }

  async removeCustomDomain(userId: string, workspaceId: string, appId: string, domainId: string) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { app, resource } = await this.resolveAuthorizedApp(workspaceId, appId);
    if (!app) throw new NotFoundException('Container application not found');
    const prisma = await this.databaseService.getVerifiedClient();
    const domain = await prisma.containerDomain.findFirst({
      where: { id: domainId, workspaceId, applicationId: app.id },
    });
    if (!domain) throw new NotFoundException('Domain not found');
    if (domain.isPrimary) {
      throw new BadRequestException('Primary platform subdomain cannot be removed');
    }
    await prisma.containerDomain.delete({ where: { id: domain.id } });
    if (app.activeContainerName && app.runtimeState === 'RUNNING') {
      const allDomains = await prisma.containerDomain.findMany({
        where: { applicationId: app.id, status: 'ACTIVE' },
      });
      const extraHostnames = allDomains
        .filter((d) => !d.isPrimary && d.isCustom && d.verifiedAt)
        .map((d) => d.hostname);
      const agent = new RuntimeAgentClient();
      await agent.publishRoute({
        resourceId: resource.id,
        hostname: app.defaultHostname,
        extraHostnames,
        containerName: app.activeContainerName,
        containerPort: app.containerPort,
        healthCheckPath: app.healthCheckPath,
      });
    }
    return { deleted: true };
  }

  async renewCustomDomainCertificate(
    userId: string,
    workspaceId: string,
    appId: string,
    domainId: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { app } = await this.resolveAuthorizedApp(workspaceId, appId);
    if (!app) throw new NotFoundException('Container application not found');
    const prisma = await this.databaseService.getVerifiedClient();
    const domain = await prisma.containerDomain.findFirst({
      where: { id: domainId, workspaceId, applicationId: app.id },
    });
    if (!domain) throw new NotFoundException('Domain not found');
    if (!domain.verifiedAt && !domain.isPrimary) {
      throw new ConflictException('Domain must be verified before certificate issuance/renewal');
    }
    if (domain.hostname.endsWith('.devcloud.test')) {
      return prisma.containerDomain.update({
        where: { id: domain.id },
        data: {
          certificateStatus: 'LOCAL_SELF_SIGNED',
          certificateIssuer: 'Developer Cloud Local CA',
          certificateExpiresAt: new Date(Date.now() + 90 * 86_400_000),
        },
      });
    }
    return {
      ...domain,
      certificateStatus: 'PENDING_ACME_INFRASTRUCTURE',
      notice: 'Public ACME certificate issuance requires approved public DNS & ingress infrastructure.',
    };
  }

  async listServiceBindings(userId: string, workspaceId: string, appId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const { app } = await this.resolveAuthorizedApp(workspaceId, appId);
    if (!app) throw new NotFoundException('Container application not found');
    const prisma = await this.databaseService.getVerifiedClient();
    return prisma.containerServiceBinding.findMany({
      where: { workspaceId, applicationId: app.id },
      orderBy: { createdAt: 'asc' },
    });
  }

  async bindServiceResource(
    userId: string,
    workspaceId: string,
    appId: string,
    body: { resourceId?: unknown; envVarPrefix?: unknown },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { app } = await this.resolveAuthorizedApp(workspaceId, appId);
    if (!app) throw new NotFoundException('Container application not found');

    const targetResourceId = typeof body.resourceId === 'string' ? body.resourceId.trim() : '';
    if (!targetResourceId) throw new BadRequestException('resourceId is required');

    const prisma = await this.databaseService.getVerifiedClient();
    const targetRes = await prisma.resource.findFirst({
      where: { id: targetResourceId, workspaceId, status: 'READY' },
    });
    if (!targetRes) {
      throw new NotFoundException('Authorized READY resource not found in this workspace');
    }
    const allowedTypes = new Set(['POSTGRESQL', 'OBJECT_STORAGE', 'CACHE_INSTANCE', 'MESSAGE_QUEUE', 'APP_AUTH']);
    if (!allowedTypes.has(targetRes.type)) {
      throw new BadRequestException(`Resource type "${targetRes.type}" cannot be bound to an application`);
    }

    const defaultPrefixMap: Record<string, string> = {
      POSTGRESQL: 'DEVCLOUD_DB',
      OBJECT_STORAGE: 'DEVCLOUD_STORAGE',
      CACHE_INSTANCE: 'DEVCLOUD_CACHE',
      MESSAGE_QUEUE: 'DEVCLOUD_QUEUE',
      APP_AUTH: 'DEVCLOUD_AUTH',
    };
    const rawPrefix =
      typeof body.envVarPrefix === 'string' && body.envVarPrefix.trim()
        ? body.envVarPrefix.trim().toUpperCase()
        : (defaultPrefixMap[targetRes.type] ?? 'DEVCLOUD_SVC');
    const finalPrefix = rawPrefix.startsWith('DEVCLOUD_') ? rawPrefix : `DEVCLOUD_${rawPrefix}`;
    if (!/^DEVCLOUD_[A-Z0-9_]{1,24}$/.test(finalPrefix)) {
      throw new BadRequestException('Invalid envVarPrefix');
    }

    const binding = await prisma.$transaction(async (tx) => {
      const b = await tx.containerServiceBinding.upsert({
        where: { applicationId_resourceId: { applicationId: app.id, resourceId: targetRes.id } },
        update: { envVarPrefix: finalPrefix, status: 'ACTIVE' },
        create: {
          workspaceId,
          applicationId: app.id,
          resourceId: targetRes.id,
          resourceType: targetRes.type,
          envVarPrefix: finalPrefix,
          status: 'ACTIVE',
        },
      });
      await tx.containerApplication.update({
        where: { id: app.id },
        data: { configVersion: { increment: 1 } },
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'container_app.service_bound',
        targetType: 'container_service_binding',
        targetId: b.id,
        metadata: { resourceId: targetRes.id, resourceType: targetRes.type, envVarPrefix: finalPrefix },
      });
      return b;
    });

    return { ...binding, redeployRequired: true };
  }

  async unbindServiceResource(
    userId: string,
    workspaceId: string,
    appId: string,
    bindingId: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { app } = await this.resolveAuthorizedApp(workspaceId, appId);
    if (!app) throw new NotFoundException('Container application not found');
    const prisma = await this.databaseService.getVerifiedClient();
    const binding = await prisma.containerServiceBinding.findFirst({
      where: { id: bindingId, workspaceId, applicationId: app.id },
    });
    if (!binding) throw new NotFoundException('Service binding not found');
    await prisma.$transaction(async (tx) => {
      await tx.containerServiceBinding.delete({ where: { id: binding.id } });
      await tx.containerApplication.update({
        where: { id: app.id },
        data: { configVersion: { increment: 1 } },
      });
    });
    return { deleted: true, redeployRequired: true };
  }

  async getRecoveryEvents(userId: string, workspaceId: string, appId: string) {
    await this.authz.requireMembership(userId, workspaceId);
    const { app } = await this.resolveAuthorizedApp(workspaceId, appId);
    if (!app) throw new NotFoundException('Container application not found');
    const prisma = await this.databaseService.getVerifiedClient();
    return prisma.containerRecoveryEvent.findMany({
      where: { workspaceId, applicationId: app.id },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
  }

  async connectGitRepository(
    userId: string,
    workspaceId: string,
    appId: string,
    body: {
      repositoryId?: unknown;
      branch?: unknown;
      sourceDir?: unknown;
      dockerfilePath?: unknown;
      autoDeployEnabled?: unknown;
      rotateWebhookSecret?: unknown;
    },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { app, resource } = await this.resolveAuthorizedApp(workspaceId, appId);
    if (!app || resource.isSimulation) {
      throw new BadRequestException('Git connection requires a provisioned container application');
    }
    const repositoryId = typeof body.repositoryId === 'string' ? body.repositoryId.trim() : '';
    if (!repositoryId) throw new BadRequestException('repositoryId is required');

    const prisma = await this.databaseService.getVerifiedClient();
    const repo = await prisma.repository.findFirst({
      where: { id: repositoryId, workspaceId, status: 'ACTIVE' },
    });
    if (!repo) throw new NotFoundException('Authorized workspace repository not found');

    const branch =
      typeof body.branch === 'string' && body.branch.trim()
        ? body.branch.trim()
        : repo.defaultBranch;
    if (!/^[a-zA-Z0-9._/-]{1,64}$/.test(branch)) {
      throw new BadRequestException('Invalid branch name');
    }
    const sourceDir =
      typeof body.sourceDir === 'string' && body.sourceDir.trim()
        ? body.sourceDir.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') || '.'
        : '.';
    if (sourceDir.includes('..') || sourceDir.startsWith('.git')) {
      throw new BadRequestException('Invalid sourceDir path');
    }
    const dockerfilePath =
      typeof body.dockerfilePath === 'string' && body.dockerfilePath.trim()
        ? body.dockerfilePath.trim().replace(/\\/g, '/').replace(/^\/+/, '')
        : 'Dockerfile';
    if (dockerfilePath.includes('..') || dockerfilePath.startsWith('.git')) {
      throw new BadRequestException('Invalid dockerfilePath');
    }

    const autoDeployEnabled =
      body.autoDeployEnabled !== undefined ? Boolean(body.autoDeployEnabled) : app.autoDeployEnabled;
    const shouldGenerateSecret = !app.webhookSecretCiphertext || Boolean(body.rotateWebhookSecret);
    let plainWebhookSecret: string | undefined;
    let webhookSecretCiphertext = app.webhookSecretCiphertext;
    if (shouldGenerateSecret) {
      plainWebhookSecret = `dwh_${randomBytes(24).toString('hex')}`;
      webhookSecretCiphertext = encryptScopedSecret(
        plainWebhookSecret,
        CONTAINER_ENV_KEY_NAME,
        `container-webhook:${workspaceId}:${app.id}`,
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.containerApplication.update({
        where: { id: app.id },
        data: {
          repositoryId: repo.id,
          gitBranch: branch,
          gitSourceDir: sourceDir,
          gitDockerfilePath: dockerfilePath,
          autoDeployEnabled,
          webhookSecretCiphertext,
          // Reset trusted approval whenever repo/dir/Dockerfile changes so unreviewed sources cannot execute
          ...(app.repositoryId !== repo.id ||
          app.gitSourceDir !== sourceDir ||
          app.gitDockerfilePath !== dockerfilePath
            ? { trustedSourceApproved: false, trustedApprovedByUserId: null, trustedApprovedCommitSha: null }
            : {}),
        },
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'container_app.git_connected',
        targetType: 'container_application',
        targetId: app.id,
        metadata: { repositoryId: repo.id, branch, sourceDir, dockerfilePath, autoDeployEnabled },
      });
    });

    const updated = await this.getApplication(userId, workspaceId, app.id);
    return {
      ...updated,
      ...(plainWebhookSecret ? { webhookSecret: plainWebhookSecret } : {}),
    };
  }

  async authorizeTrustedSource(
    userId: string,
    workspaceId: string,
    appId: string,
    body: { approved?: unknown; commitSha?: unknown },
  ) {
    // Explicit platform-level authorization required; workspace OWNER alone cannot self-authorize
    const prisma = await this.databaseService.getVerifiedClient();
    const admin = await prisma.platformAdminMember.findUnique({ where: { userId } });
    if (!admin || !admin.isActive) {
      throw new ForbiddenException(
        'Platform-level trusted execution authorization (PlatformAdmin) is required; workspace OWNER role alone cannot authorize arbitrary source execution.',
      );
    }

    const { app } = await this.resolveAuthorizedApp(workspaceId, appId);
    if (!app) throw new NotFoundException('Container application not found');
    const approved = Boolean(body.approved);
    const commitSha =
      typeof body.commitSha === 'string' && /^[0-9a-f]{40}$/i.test(body.commitSha.trim())
        ? body.commitSha.trim().toLowerCase()
        : null;

    await prisma.$transaction(async (tx) => {
      await tx.containerApplication.update({
        where: { id: app.id },
        data: {
          trustedSourceApproved: approved,
          trustedApprovedByUserId: approved ? userId : null,
          trustedApprovedCommitSha: approved ? commitSha : null,
        },
      });
      await this.audit.record(tx, {
        workspaceId,
        actorUserId: userId,
        action: 'container_app.trusted_source_updated',
        targetType: 'container_application',
        targetId: app.id,
        metadata: { approved, commitSha },
      });
    });

    return {
      authorized: true,
      applicationId: app.id,
      trustedSourceApproved: approved,
      trustedApprovedCommitSha: approved ? commitSha : null,
    };
  }

  private async executeGitBuildAndDeploy(params: {
    userId: string;
    workspaceId: string;
    app: {
      id: string;
      resourceId: string;
      projectId: string;
      environmentId: string;
      slug: string;
      repositoryId: string | null;
      gitBranch: string | null;
      gitSourceDir: string;
      gitDockerfilePath: string;
      trustedSourceApproved: boolean;
      trustedApprovedCommitSha: string | null;
      containerPort: number;
      healthCheckPath: string;
    };
    branch?: string;
    commitSha?: string;
    triggerSource: 'MANUAL' | 'WEBHOOK_PUSH';
    webhookDeliveryId?: string;
  }) {
    const { app, workspaceId, userId } = params;
    if (!app.repositoryId) {
      throw new BadRequestException('No Git repository is connected to this application');
    }
    const targetBranch = (params.branch || app.gitBranch || 'main').trim();
    const prisma = await this.databaseService.getVerifiedClient();
    const [workspace, control, actorControl] = await Promise.all([
      prisma.workspace.findUnique({ where: { id: workspaceId }, select: { status: true } }),
      prisma.workspaceAdminControl.findUnique({ where: { workspaceId }, select: { status: true } }),
      prisma.userAccountControl.findUnique({ where: { userId }, select: { status: true } }),
    ]);
    if (workspace?.status !== 'ACTIVE' || control?.status === 'SUSPENDED' || actorControl?.status === 'SUSPENDED') {
      throw new ForbiddenException('Git deployment is unavailable for this workspace or actor.');
    }
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const repo = await prisma.repository.findFirst({
      where: { id: app.repositoryId, workspaceId, status: 'ACTIVE' },
    });
    if (!repo) throw new NotFoundException('Connected repository not found');

    const refToResolve = params.commitSha?.trim() || targetBranch;
    const commit = await this.gitProvider.resolveCommit(repo.storagePath, refToResolve);

    if (!app.trustedSourceApproved) {
      throw new ForbiddenException(
        'Trusted execution authorization required: this repository is not approved by platform policy for build execution.',
      );
    }
    if (app.trustedApprovedCommitSha && app.trustedApprovedCommitSha !== commit.sha) {
      throw new ForbiddenException(
        `Commit ${commit.shortSha} is not covered by the pinned trusted-source commit policy (${app.trustedApprovedCommitSha.slice(0, 7)}).`,
      );
    }

    const exported = await this.gitProvider.exportCommitSourceToZip(
      repo.storagePath,
      commit.sha,
      app.gitSourceDir || '.',
    );

    if (!this.buildsService) {
      throw new ConflictException('BuildsService is not available');
    }
    const build = await this.buildsService.submitAndAwaitGitBuild({
      userId,
      workspaceId,
      projectId: app.projectId,
      environmentId: app.environmentId,
      applicationId: app.id,
      repositoryId: repo.id,
      repoName: app.slug,
      gitBranch: targetBranch,
      gitCommitSha: commit.sha,
      gitCommitMessage: commit.message,
      gitSourceDir: app.gitSourceDir || '.',
      dockerfilePath: app.gitDockerfilePath || 'Dockerfile',
      triggerSource: params.triggerSource,
      webhookDeliveryId: params.webhookDeliveryId,
      zipBuffer: exported.zipBuffer,
      sourceSha256: exported.sourceSha256,
    });

    return this.createDeployment(userId, workspaceId, app.id, {
      buildId: build.id,
      containerPort: app.containerPort,
      healthCheckPath: app.healthCheckPath,
    });
  }

  async deployFromGit(
    userId: string,
    workspaceId: string,
    appId: string,
    body: { branch?: unknown; commitSha?: unknown },
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN', 'DEVELOPER']);
    const { app, resource } = await this.resolveAuthorizedApp(workspaceId, appId);
    if (!app) throw new NotFoundException('Container application not found');
    return this.executeGitBuildAndDeploy({
      userId,
      workspaceId,
      app: { ...app, slug: resource.slug },
      branch: typeof body.branch === 'string' ? body.branch : undefined,
      commitSha: typeof body.commitSha === 'string' ? body.commitSha : undefined,
      triggerSource: 'MANUAL',
    });
  }

  async handleGitPushWebhook(
    appId: string,
    headers: { signature?: string; timestamp?: string; deliveryId?: string },
    body: { repositoryId?: unknown; branch?: unknown; commitSha?: unknown; eventType?: unknown },
  ) {
    const deliveryId = headers.deliveryId?.trim() ?? '';
    const signature = headers.signature?.trim() ?? '';
    const timestampRaw = headers.timestamp?.trim() ?? '';
    if (!/^[a-z0-9._:-]{1,128}$/i.test(deliveryId) || !/^sha256=[a-f0-9]{64}$/.test(signature) ||
        !/^\d{13}$/.test(timestampRaw) || !body || typeof body !== 'object' || Array.isArray(body)) {
      throw new BadRequestException('Invalid webhook authentication headers or payload.');
    }
    const tsMs = Number(timestampRaw);
    if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > 300_000) {
      throw new BadRequestException('Webhook timestamp expired or invalid (replay protection)');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const app = await prisma.containerApplication.findUnique({ where: { id: appId } });
    if (!app || !app.webhookSecretCiphertext) {
      throw new NotFoundException('Webhook target application not found or not configured');
    }

    const secret = decryptScopedSecret(
      app.webhookSecretCiphertext,
      CONTAINER_ENV_KEY_NAME,
      `container-webhook:${app.workspaceId}:${app.id}`,
    );
    const payloadString = `${timestampRaw}.${deliveryId}.${JSON.stringify(body)}`;
    const expectedSig = `sha256=${createHmac('sha256', secret).update(payloadString).digest('hex')}`;
    const sigBuf = Buffer.from(signature, 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
      throw new ForbiddenException('Invalid webhook HMAC signature');
    }

    if (!app.autoDeployEnabled) {
      return { ignored: true, reason: 'Automatic deployment is disabled for this application' };
    }
    const repositoryId = typeof body.repositoryId === 'string' ? body.repositoryId.trim() : '';
    const branch = typeof body.branch === 'string' ? body.branch.trim() : '';
    const commitSha = typeof body.commitSha === 'string' ? body.commitSha.trim() : '';
    if (!repositoryId || repositoryId !== app.repositoryId) {
      throw new ForbiddenException('Webhook repository mismatch');
    }
    if (!branch || branch !== (app.gitBranch || 'main')) {
      return { ignored: true, reason: `Branch "${branch}" does not match configured "${app.gitBranch}"` };
    }

    const ownerMember = await prisma.workspaceMember.findFirst({
      where: {
        workspaceId: app.workspaceId,
        role: 'OWNER',
        user: { OR: [{ accountControl: null }, { accountControl: { status: { not: 'SUSPENDED' } } }] },
      },
      select: { userId: true },
    });
    if (!ownerMember) throw new ForbiddenException('No active workspace owner can authorize this deployment.');

    const claimed = await prisma.containerWebhookDelivery.createMany({
      skipDuplicates: true,
      data: {
        workspaceId: app.workspaceId,
        applicationId: app.id,
        repositoryId,
        deliveryId,
        eventType: body.eventType === 'push' || body.eventType === undefined ? 'push' : 'unsupported',
        branch,
        commitSha: commitSha || 'HEAD',
        status: 'ACCEPTED',
      },
    });
    const delivery = { applicationId_deliveryId: { applicationId: app.id, deliveryId } };
    if (!claimed.count) {
      const existing = await prisma.containerWebhookDelivery.findUniqueOrThrow({ where: delivery, select: { status: true } });
      return { deduplicated: true, deliveryId, status: existing.status };
    }
    if (body.eventType !== undefined && body.eventType !== 'push') {
      await prisma.containerWebhookDelivery.update({ where: delivery, data: { status: 'IGNORED' } });
      return { ignored: true, reason: 'Only push events trigger deployments' };
    }
    let updatedApp: Awaited<ReturnType<ContainerHostingService['executeGitBuildAndDeploy']>>;
    try {
      updatedApp = await this.executeGitBuildAndDeploy({
        userId: ownerMember.userId,
        workspaceId: app.workspaceId,
        app: { ...app, slug: app.subdomainLabel },
        branch,
        commitSha: commitSha || undefined,
        triggerSource: 'WEBHOOK_PUSH',
        webhookDeliveryId: deliveryId,
      });
    } catch (error) {
      await prisma.containerWebhookDelivery.update({ where: delivery, data: { status: 'FAILED' } }).catch(() => undefined);
      throw error;
    }
    await prisma.containerWebhookDelivery.update({ where: delivery, data: { status: 'SUCCEEDED' } });

    return {
      accepted: true,
      deliveryId,
      activeDeploymentId: updatedApp.activeDeploymentId,
    };
  }

  async deleteApplication(
    userId: string,
    workspaceId: string,
    appId: string,
    confirmName: unknown,
    idempotencyKey?: string,
  ) {
    await this.authz.requireMembership(userId, workspaceId, ['OWNER', 'ADMIN']);
    const { resource } = await this.resolveAuthorizedApp(workspaceId, appId);
    if (typeof confirmName !== 'string' || confirmName.trim() !== resource.name) {
      throw new BadRequestException(`confirmName must match application name "${resource.name}"`);
    }
    return this.resourcesService.deleteResource(userId, workspaceId, resource.id, idempotencyKey);
  }
}
