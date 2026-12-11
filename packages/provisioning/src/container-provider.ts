import { request as httpRequest } from 'node:http';
import {
  DeprovisionInput,
  DeprovisionResult,
  ProvisionInput,
  ProvisionResult,
  ProvisioningError,
  ReconcileInput,
  ReconcileResult,
  ResourceProviderAdapter,
} from './types';

export interface ApprovedContainerImageSpec {
  key: string;
  name: string;
  version: string;
  reference: string;
  digest: string;
  license: string;
  defaultPort: number;
  healthCheckPath: string;
  runAsUser: string;
  description: string;
}

export const APPROVED_CONTAINER_IMAGES: readonly ApprovedContainerImageSpec[] = [
  {
    key: 'whoami-http',
    name: 'HTTP Echo Service',
    version: 'v1.10.3',
    reference:
      'traefik/whoami:v1.10.3@sha256:43a68d10b9dfcfc3ffbfe4dd42100dc9aeaf29b3a5636c856337a5940f1b4f1c',
    digest: 'sha256:43a68d10b9dfcfc3ffbfe4dd42100dc9aeaf29b3a5636c856337a5940f1b4f1c',
    license: 'Apache-2.0',
    defaultPort: 8080,
    healthCheckPath: '/health',
    runAsUser: '65534:65534',
    description: 'Lightweight Go HTTP echo service running as non-root nobody (UID 65534).',
  },
  {
    key: 'nginx-unprivileged',
    name: 'NGINX Unprivileged Alpine',
    version: '1.27.4-alpine',
    reference:
      'nginxinc/nginx-unprivileged:1.27.4-alpine@sha256:62a904036bfc0e4a4f2b556e34cbf17bc136b47fde8cdb4628762725f48c5782',
    digest: 'sha256:62a904036bfc0e4a4f2b556e34cbf17bc136b47fde8cdb4628762725f48c5782',
    license: 'Apache-2.0',
    defaultPort: 8080,
    healthCheckPath: '/',
    runAsUser: '101:101',
    description: 'Unprivileged NGINX HTTP server running as UID 101 on read-only rootfs.',
  },
];

export function resolveApprovedContainerImage(
  imageKeyOrRef: string,
): ApprovedContainerImageSpec {
  const trimmed = imageKeyOrRef.trim();
  if (!trimmed || /:latest(?:@|$)/i.test(trimmed)) {
    throw new ProvisioningError(
      'IMAGE_NOT_APPROVED',
      'Mutable :latest tags and unapproved images are rejected.',
    );
  }
  const found = APPROVED_CONTAINER_IMAGES.find(
    (img) => img.key === trimmed || img.reference === trimmed,
  );
  if (!found) {
    throw new ProvisioningError(
      'IMAGE_NOT_APPROVED',
      `Image "${trimmed}" is not in the approved container allowlist.`,
    );
  }
  return found;
}

export function loadContainerHostingConfigFromEnv() {
  return {
    baseDomain: process.env.CONTAINER_HOSTING_BASE_DOMAIN?.trim() || 'apps.devcloud.test',
    httpPort: Number(process.env.CONTAINER_HOSTING_HTTP_PORT || '8090'),
    httpsPort: Number(process.env.CONTAINER_HOSTING_HTTPS_PORT || '8444'),
    dnsPort: Number(process.env.STATIC_HOSTING_DNS_PORT || '15353'),
    runtimeAgentUrl: process.env.RUNTIME_AGENT_URL?.trim() || 'http://127.0.0.1:4010',
    runtimeAgentToken: process.env.RUNTIME_AGENT_TOKEN?.trim() || '',
  };
}

export function validateContainerEnvKey(key: string): string {
  const trimmed = key.trim();
  if (!/^[A-Z_][A-Z0-9_]{0,63}$/.test(trimmed)) {
    throw new ProvisioningError(
      'INVALID_ENV_KEY',
      `Invalid environment variable key "${key}". Use uppercase letters, digits, and underscores.`,
    );
  }
  const reserved = new Set([
    'PATH',
    'HOME',
    'LD_PRELOAD',
    'LD_LIBRARY_PATH',
    'DOCKER_HOST',
    'WHOAMI_PORT_NUMBER',
    'PORT',
    'HOST',
    'HOSTNAME',
    'HTTP_PROXY',
    'HTTPS_PROXY',
    'NO_PROXY',
    'NODE_OPTIONS',
  ]);
  if (reserved.has(trimmed) || trimmed.startsWith('DEVCLOUD_') || trimmed.startsWith('TRAEFIK_')) {
    throw new ProvisioningError(
      'RESERVED_ENV_KEY',
      `Platform-managed environment variable "${trimmed}" cannot be overridden.`,
    );
  }
  return trimmed;
}

const PRIVATE_REGISTRY_IMMUTABLE_RE =
  /^127\.0\.0\.1:5000\/ws-[a-z0-9]+\/[a-z0-9-]+@sha256:[a-f0-9]{64}$/;

export function isPrivateRegistryImmutableRef(ref: string): boolean {
  return PRIVATE_REGISTRY_IMMUTABLE_RE.test(ref.trim());
}

const FORBIDDEN_MOUNT_PREFIXES = [
  '/',
  '/bin',
  '/boot',
  '/dev',
  '/etc',
  '/lib',
  '/lib64',
  '/proc',
  '/root',
  '/run',
  '/sbin',
  '/sys',
  '/tmp',
  '/usr',
  '/var/run',
  '/var/log',
  '/var/lib/docker',
];

export function validateContainerMountPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (
    !/^\/(?:[a-zA-Z0-9._-]+\/)*[a-zA-Z0-9._-]+\/?$/.test(trimmed) ||
    trimmed.includes('..') ||
    trimmed.split('/').includes('.') ||
    trimmed.length < 2 ||
    trimmed.length > 120
  ) {
    throw new ProvisioningError(
      'INVALID_MOUNT_PATH',
      'Mount path must be a clean absolute container path (e.g. /data or /app/storage).',
    );
  }
  const normalized = trimmed.replace(/\/+$/, '') || '/';
  if (
    normalized === '/' ||
    FORBIDDEN_MOUNT_PREFIXES.some(
      (prefix) => prefix !== '/' && (normalized === prefix || normalized.startsWith(`${prefix}/`)),
    )
  ) {
    throw new ProvisioningError(
      'FORBIDDEN_MOUNT_PATH',
      `System path "${normalized}" cannot be used as a persistent volume mount path.`,
    );
  }
  return normalized;
}

export function deriveManagedVolumeName(workspaceId: string, volumeId: string): string {
  const cleanWs = workspaceId.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16);
  const cleanVol = volumeId.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24);
  return `dc-vol-${cleanWs}-${cleanVol}`;
}

export function validateContainerEnvValue(value: string): string {
  if (/[\r\n\0]/.test(value) || value.length > 4096) {
    throw new ProvisioningError(
      'INVALID_ENV_VALUE',
      'Environment variable value exceeds 4096 chars or contains control characters.',
    );
  }
  return value;
}

export function deriveManagedContainerName(resourceId: string, deploymentId: string): string {
  const cleanRes = resourceId.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24);
  const cleanDep = deploymentId.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24);
  return `dc-app-${cleanRes}-${cleanDep}`;
}

export interface AgentContainerInfo {
  containerId: string;
  containerName: string;
  running: boolean;
  status: string;
  exitCode: number;
  restartCount: number;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface AgentContainerStats {
  containerName: string;
  cpuPercent: number;
  memoryUsageBytes: number;
  memoryLimitBytes: number;
  pidsCurrent: number;
}

export interface ContainerVolumeMountSpec {
  dockerVolumeName: string;
  mountPath: string;
}

export interface AgentVolumeUsage {
  dockerVolumeName: string;
  exists: boolean;
  usageBytes: number;
}

export class RuntimeAgentClient {
  private readonly baseUrl: string;
  private readonly token: string;

  constructor(cfg = loadContainerHostingConfigFromEnv()) {
    this.baseUrl = cfg.runtimeAgentUrl.replace(/\/+$/, '');
    this.token = cfg.runtimeAgentToken;
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    if (!this.token) {
      throw new ProvisioningError(
        'RUNTIME_AGENT_MISCONFIGURED',
        'RUNTIME_AGENT_TOKEN is not configured.',
      );
    }
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      // ignore non-json
    }
    if (!res.ok) {
      const msg = typeof parsed.error === 'string' ? parsed.error : `Runtime agent error (${res.status})`;
      throw new ProvisioningError('RUNTIME_AGENT_ERROR', msg, res.status >= 500);
    }
    return parsed as T;
  }

  pullApprovedImage(image: string) {
    return this.request<{ image: ApprovedContainerImageSpec }>('/v1/images/pull', {
      method: 'POST',
      body: JSON.stringify({ image }),
    });
  }

  createContainer(payload: {
    workspaceId: string;
    resourceId: string;
    applicationId: string;
    deploymentId: string;
    imageKeyOrRef: string;
    containerPort: number;
    cpuMillicoresLimit: number;
    memoryMbLimit: number;
    pidsLimit: number;
    tmpfsMbLimit: number;
    envVars: Record<string, string>;
    managedVolumes?: ContainerVolumeMountSpec[];
    entrypoint?: string[];
    command?: string[];
  }) {
    return this.request<{ container: AgentContainerInfo }>('/v1/containers/create', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  createVolume(payload: {
    workspaceId: string;
    volumeId: string;
    dockerVolumeName: string;
  }) {
    return this.request<{ volume: { dockerVolumeName: string; created: boolean } }>(
      '/v1/volumes/create',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  }

  inspectVolumeUsage(dockerVolumeName: string) {
    return this.request<{ usage: AgentVolumeUsage }>(
      `/v1/volumes/${encodeURIComponent(dockerVolumeName)}/usage`,
    );
  }

  removeVolume(dockerVolumeName: string) {
    return this.request<{ removed: boolean }>(
      `/v1/volumes/${encodeURIComponent(dockerVolumeName)}`,
      {
        method: 'DELETE',
      },
    );
  }

  startContainer(containerName: string, resourceId: string) {
    return this.request<{ container: AgentContainerInfo }>(
      `/v1/containers/${encodeURIComponent(containerName)}/start`,
      {
        method: 'POST',
        body: JSON.stringify({ resourceId }),
      },
    );
  }

  stopContainer(containerName: string, resourceId: string) {
    return this.request<{ container: AgentContainerInfo | null }>(
      `/v1/containers/${encodeURIComponent(containerName)}/stop`,
      {
        method: 'POST',
        body: JSON.stringify({ resourceId }),
      },
    );
  }

  restartContainer(containerName: string, resourceId: string) {
    return this.request<{ container: AgentContainerInfo }>(
      `/v1/containers/${encodeURIComponent(containerName)}/restart`,
      {
        method: 'POST',
        body: JSON.stringify({ resourceId }),
      },
    );
  }

  inspectContainer(containerName: string, resourceId: string) {
    return this.request<{ container: AgentContainerInfo }>(
      `/v1/containers/${encodeURIComponent(containerName)}?resourceId=${encodeURIComponent(resourceId)}`,
    );
  }

  readLogs(containerName: string, resourceId: string, tail = 100) {
    return this.request<{ lines: string[] }>(
      `/v1/containers/${encodeURIComponent(containerName)}/logs?resourceId=${encodeURIComponent(resourceId)}&tail=${tail}`,
    );
  }

  readStats(containerName: string, resourceId: string) {
    return this.request<{ stats: AgentContainerStats }>(
      `/v1/containers/${encodeURIComponent(containerName)}/stats?resourceId=${encodeURIComponent(resourceId)}`,
    );
  }

  removeContainer(containerName: string, resourceId: string) {
    return this.request<{ removed: boolean }>(
      `/v1/containers/${encodeURIComponent(containerName)}?resourceId=${encodeURIComponent(resourceId)}`,
      {
        method: 'DELETE',
        body: JSON.stringify({ resourceId }),
      },
    );
  }

  publishRoute(payload: {
    resourceId: string;
    hostname: string;
    extraHostnames?: string[];
    containerName: string;
    containerPort: number;
    healthCheckPath: string;
  }) {
    return this.request<{ published: boolean }>('/v1/routes/publish', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  removeRoute(resourceId: string) {
    return this.request<{ removed: boolean }>(`/v1/routes/${encodeURIComponent(resourceId)}`, {
      method: 'DELETE',
    });
  }

  reconcile() {
    return this.request<{ managedCount: number; containers: AgentContainerInfo[] }>('/v1/reconcile', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  probeContainerHealth(
    containerName: string,
    resourceId: string,
    containerPort: number,
    healthCheckPath: string,
  ) {
    return this.request<{ healthy: boolean; statusCode: number }>(
      `/v1/containers/${encodeURIComponent(containerName)}/probe`,
      {
        method: 'POST',
        body: JSON.stringify({ resourceId, containerPort, healthCheckPath }),
      },
    );
  }

  probeWorkerHeartbeat(
    containerName: string,
    resourceId: string,
    heartbeatPath?: string | null,
    maxAgeSec = 120,
  ) {
    return this.request<{
      state: 'STARTING' | 'HEALTHY' | 'DEGRADED' | 'STALLED' | 'STOPPED';
      running: boolean;
      ageSec?: number;
      lastHeartbeatAt?: string;
      reason: string;
      heartbeat?: Record<string, unknown>;
    }>(`/v1/containers/${encodeURIComponent(containerName)}/worker-heartbeat`, {
      method: 'POST',
      body: JSON.stringify({ resourceId, heartbeatPath, maxAgeSec }),
    });
  }
}

export async function waitForIngressHealth(
  hostname: string,
  healthCheckPath: string,
  httpPort: number,
  attempts = 15,
): Promise<void> {
  const path = healthCheckPath.startsWith('/') ? healthCheckPath : `/${healthCheckPath}`;
  for (let i = 0; i < attempts; i += 1) {
    const status = await new Promise<number>((resolve) => {
      const req = httpRequest(
        {
          host: '127.0.0.1',
          port: httpPort,
          path,
          method: 'GET',
          headers: { Host: hostname },
          timeout: 2500,
        },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on('error', () => resolve(0));
      req.on('timeout', () => {
        req.destroy();
        resolve(0);
      });
      req.end();
    });
    if (status >= 200 && status < 400) {
      return;
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  throw new ProvisioningError(
    'HEALTH_CHECK_FAILED',
    `Container application did not pass HTTP health check on ${hostname}${path}`,
    false,
  );
}

export class ContainerProviderAdapter implements ResourceProviderAdapter {
  readonly providerKey = 'CONTAINER_HOSTING';
  readonly displayName = 'Docker Container Hosting (Traefik + CoreDNS)';
  readonly supportedTypes = ['CONTAINER_APP' as const];
  readonly isSimulation = false;

  async provision(input: ProvisionInput): Promise<ProvisionResult> {
    const cfg = loadContainerHostingConfigFromEnv();
    const agent = new RuntimeAgentClient(cfg);
    const meta = input.spec;

    const image = resolveApprovedContainerImage(meta.approvedImageKey ?? 'whoami-http');
    const subdomainLabel =
      meta.subdomainLabel ?? input.slug.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
    const defaultHostname = meta.defaultHostname ?? `${subdomainLabel}.${cfg.baseDomain}`;
    const containerPort = Number(meta.containerPort ?? image.defaultPort);
    const healthCheckPath = meta.healthCheckPath ?? image.healthCheckPath;
    const deploymentId = `init${input.resourceId.slice(-8)}`;
    const applicationId = input.resourceId;

    const rawEntrypoint = (meta as { entrypointJson?: unknown }).entrypointJson;
    const rawCommand = (meta as { commandJson?: unknown }).commandJson;
    const entrypoint = Array.isArray(rawEntrypoint) ? rawEntrypoint.map(String) : undefined;
    const command = Array.isArray(rawCommand) ? rawCommand.map(String) : undefined;

    await agent.pullApprovedImage(image.key);
    const { container } = await agent.createContainer({
      workspaceId: input.workspaceId,
      resourceId: input.resourceId,
      applicationId,
      deploymentId,
      imageKeyOrRef: image.key,
      containerPort,
      cpuMillicoresLimit: meta.cpuMillicores ?? 250,
      memoryMbLimit: meta.memoryMb ?? 256,
      pidsLimit: 64,
      tmpfsMbLimit: 32,
      envVars: {},
      entrypoint,
      command,
    });

    try {
      const started = await agent.startContainer(container.containerName, input.resourceId);
      const rawWorkloadType = (meta as { workloadType?: unknown }).workloadType;
      const workloadType = rawWorkloadType === 'BACKGROUND_WORKER' ? 'BACKGROUND_WORKER' : 'WEB_SERVICE';
      if (workloadType !== 'BACKGROUND_WORKER') {
        await agent.publishRoute({
          resourceId: input.resourceId,
          hostname: defaultHostname,
          containerName: container.containerName,
          containerPort,
          healthCheckPath,
        });
        await waitForIngressHealth(defaultHostname, healthCheckPath, cfg.httpPort, 15);
      }

      return {
        provider: this.providerKey,
        isSimulation: false,
        providerRef: started.container.containerName,
        metadata: {
          subdomainLabel,
          defaultHostname,
          workloadType,
          ...(entrypoint ? { entrypointJson: entrypoint } : {}),
          ...(command ? { commandJson: command } : {}),
          ...(typeof (meta as { healthHeartbeatPath?: unknown }).healthHeartbeatPath === 'string'
            ? { healthHeartbeatPath: (meta as { healthHeartbeatPath: string }).healthHeartbeatPath }
            : {}),
          ...(typeof (meta as { healthHeartbeatMaxAgeSec?: unknown }).healthHeartbeatMaxAgeSec === 'number'
            ? { healthHeartbeatMaxAgeSec: (meta as { healthHeartbeatMaxAgeSec: number }).healthHeartbeatMaxAgeSec }
            : {}),
          approvedImageKey: image.key,
          imageReference: image.reference,
          imageDigest: image.digest,
          containerPort,
          healthCheckPath,
          deploymentId,
          containerId: started.container.containerId,
          containerName: started.container.containerName,
        },
      };
    } catch (err) {
      await agent.removeRoute(input.resourceId).catch(() => undefined);
      await agent.removeContainer(container.containerName, input.resourceId).catch(() => undefined);
      throw err;
    }
  }

  async deprovision(input: DeprovisionInput): Promise<DeprovisionResult> {
    const cfg = loadContainerHostingConfigFromEnv();
    const agent = new RuntimeAgentClient(cfg);
    await agent.removeRoute(input.resourceId);

    const { containers } = await agent.reconcile();
    const prefix = `dc-app-${input.resourceId.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24)}-`;
    const matching = containers.filter((c) => c.containerName.startsWith(prefix));
    for (const c of matching) {
      await agent.removeContainer(c.containerName, input.resourceId);
    }

    return {
      confirmedDeleted: true,
      metadata: {
        removedContainers: matching.map((c) => c.containerName),
      },
    };
  }

  async reconcile(input: ReconcileInput): Promise<ReconcileResult> {
    if (!input.providerRef) {
      return { observedState: 'ABSENT' };
    }
    try {
      const agent = new RuntimeAgentClient();
      const { container } = await agent.inspectContainer(input.providerRef, input.resourceId);
      return {
        observedState: container.running ? 'READY' : 'UNKNOWN',
        metadata: {
          status: container.status,
          running: container.running,
        },
      };
    } catch {
      return { observedState: 'ABSENT' };
    }
  }
}
