import { execFile } from 'node:child_process';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import {
  APPROVED_CONTAINER_IMAGES,
  resolveApprovedImage,
  validateManagedVolumeName,
  validateContainerMountPath,
  type ApprovedContainerImage,
  type ContainerVolumeMountSpec,
} from './allowlist.js';

const execFileAsync = promisify(execFile);

const DOCKER_TIMEOUT_MS = 25_000;
const PULL_TIMEOUT_MS = 120_000;
const CONTAINER_NAME_RE = /^dc-app-[a-z0-9]+-[a-z0-9]+$/;

export interface ManagedContainerSpec {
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
}

export interface ManagedContainerInspect {
  containerId: string;
  containerName: string;
  running: boolean;
  status: string;
  exitCode: number;
  restartCount: number;
  startedAt: string | null;
  finishedAt: string | null;
  labels: Record<string, string>;
}

export interface ManagedContainerStats {
  containerName: string;
  cpuPercent: number;
  memoryUsageBytes: number;
  memoryLimitBytes: number;
  pidsCurrent: number;
}

export function deriveContainerName(resourceId: string, deploymentId: string): string {
  const cleanRes = resourceId.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24);
  const cleanDep = deploymentId.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24);
  if (!cleanRes || !cleanDep) {
    throw new Error('Invalid resourceId or deploymentId for container name');
  }
  return `dc-app-${cleanRes}-${cleanDep}`;
}

export function assertValidManagedContainerName(name: string): void {
  if (!CONTAINER_NAME_RE.test(name)) {
    throw new Error(`Invalid managed container name: ${name}`);
  }
}

async function runDocker(
  args: string[],
  timeoutMs = DOCKER_TIMEOUT_MS,
): Promise<{ stdout: string; stderr: string }> {
  return execFileAsync('docker', args, {
    timeout: timeoutMs,
    maxBuffer: 4 * 1024 * 1024,
  });
}

export function getRuntimeConfig() {
  return {
    runtimeNetwork:
      process.env.CONTAINER_RUNTIME_NETWORK?.trim() || 'developer-cloud_apps_runtime_internal',
    containerHostingRoot:
      process.env.CONTAINER_HOSTING_ROOT?.trim() || 'd:\\developer-cloud\\.data\\container-hosting',
    traefikHttpPort: Number(process.env.CONTAINER_HOSTING_HTTP_PORT || '8090'),
    traefikHttpsPort: Number(process.env.CONTAINER_HOSTING_HTTPS_PORT || '8444'),
    baseDomain: process.env.CONTAINER_HOSTING_BASE_DOMAIN?.trim() || 'apps.devcloud.test',
  };
}

export async function inspectApprovedImage(imageKeyOrRef: string) {
  const approved = resolveApprovedImage(imageKeyOrRef);
  if (!approved) {
    throw new Error(`Image is not in the approved allowlist: ${imageKeyOrRef}`);
  }
  try {
    const { stdout } = await runDocker([
      'image',
      'inspect',
      approved.reference,
      '--format',
      '{{json .}}',
    ]);
    const parsed = JSON.parse(stdout) as {
      Id?: string;
      Os?: string;
      Architecture?: string;
      Size?: number;
      RepoDigests?: string[];
    };
    if (parsed.Os !== 'linux' || parsed.Architecture !== 'amd64') {
      throw new Error(`Unsupported image platform: ${parsed.Os}/${parsed.Architecture}`);
    }
    return {
      approved,
      presentLocally: true,
      os: parsed.Os,
      architecture: parsed.Architecture,
      sizeBytes: parsed.Size ?? 0,
      repoDigests: parsed.RepoDigests ?? [],
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/no such image/i.test(message)) {
      return {
        approved,
        presentLocally: false,
        os: 'linux',
        architecture: 'amd64',
        sizeBytes: 0,
        repoDigests: [],
      };
    }
    throw err;
  }
}

export async function pullApprovedImage(imageKeyOrRef: string): Promise<ApprovedContainerImage> {
  const approved = resolveApprovedImage(imageKeyOrRef);
  if (!approved) {
    throw new Error(`Image is not in the approved allowlist: ${imageKeyOrRef}`);
  }
  await runDocker(['pull', '--platform', 'linux/amd64', approved.reference], PULL_TIMEOUT_MS);
  const inspected = await inspectApprovedImage(approved.key);
  if (!inspected.presentLocally || inspected.os !== 'linux' || inspected.architecture !== 'amd64') {
    throw new Error('Pulled image failed linux/amd64 verification');
  }
  return approved;
}

export async function checkHostCapacityForMemoryMb(requestedMb: number): Promise<void> {
  const { stdout } = await runDocker(['info', '--format', '{{.MemTotal}}']);
  const memTotalBytes = Number(stdout.trim());
  const { stdout: statsOut } = await runDocker([
    'ps',
    '-q',
    '--filter',
    'label=devcloud.managed=true',
  ]);
  const runningIds = statsOut.trim().split(/\r?\n/).filter(Boolean);
  let reservedManagedMb = 0;
  for (const id of runningIds) {
    const { stdout: memOut } = await runDocker([
      'inspect',
      id,
      '--format',
      '{{.HostConfig.Memory}}',
    ]);
    reservedManagedMb += Math.round(Number(memOut.trim() || 0) / (1024 * 1024));
  }
  const dockerVmMb = Math.round(memTotalBytes / (1024 * 1024));
  // Reserve at least 1536 MiB for existing platform services & OS overhead
  const availableForAppsMb = Math.max(0, dockerVmMb - 1536 - reservedManagedMb);
  if (requestedMb > availableForAppsMb) {
    throw new Error(
      `Insufficient runtime memory capacity: requested ${requestedMb} MiB, available ${availableForAppsMb} MiB (Docker VM ${dockerVmMb} MiB)`,
    );
  }
}

export async function inspectManagedContainer(
  containerName: string,
  expectedResourceId?: string,
): Promise<ManagedContainerInspect | null> {
  assertValidManagedContainerName(containerName);
  try {
    const { stdout } = await runDocker([
      'inspect',
      containerName,
      '--format',
      '{{json .}}',
    ]);
    const parsed = JSON.parse(stdout) as {
      Id: string;
      Name: string;
      RestartCount?: number;
      State?: {
        Running?: boolean;
        Status?: string;
        ExitCode?: number;
        StartedAt?: string;
        FinishedAt?: string;
      };
      Config?: {
        Labels?: Record<string, string>;
      };
    };
    const labels = parsed.Config?.Labels ?? {};
    if (labels['devcloud.managed'] !== 'true') {
      throw new Error(`Container ${containerName} is not managed by Developer Cloud`);
    }
    if (expectedResourceId && labels['devcloud.resource_id'] !== expectedResourceId) {
      throw new Error(
        `Container ${containerName} ownership mismatch (expected ${expectedResourceId})`,
      );
    }
    return {
      containerId: parsed.Id,
      containerName: parsed.Name.replace(/^\//, ''),
      running: Boolean(parsed.State?.Running),
      status: parsed.State?.Status ?? 'unknown',
      exitCode: parsed.State?.ExitCode ?? 0,
      restartCount: parsed.RestartCount ?? 0,
      startedAt: parsed.State?.StartedAt ?? null,
      finishedAt: parsed.State?.FinishedAt ?? null,
      labels,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/no such object/i.test(msg)) {
      return null;
    }
    throw err;
  }
}

export function deriveWorkspaceNetworkName(workspaceId: string): string {
  const cleanWs = workspaceId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanWs) throw new Error('Invalid workspaceId for runtime network');
  return `dc-net-${cleanWs}`;
}

export async function ensureWorkspaceRuntimeNetwork(workspaceId: string): Promise<string> {
  const netName = deriveWorkspaceNetworkName(workspaceId);
  try {
    await runDocker(['network', 'inspect', netName]);
  } catch {
    await runDocker([
      'network',
      'create',
      '--driver',
      'bridge',
      '--internal',
      '--label',
      'devcloud.managed=true',
      '--label',
      `devcloud.workspace_id=${workspaceId}`,
      netName,
    ]);
  }
  for (const [infraContainer, alias] of [
    ['developer-cloud-traefik-1', 'traefik'],
    ['developer-cloud-customer-postgres-1', 'customer-postgres'],
  ] as const) {
    try {
      await runDocker(['network', 'connect', '--alias', alias, netName, infraContainer]);
    } catch {
      // Already connected or container absent in minimal test environment
    }
  }
  return netName;
}

let runtimeExercisedAt: string | null = null;

export interface RuntimeCapabilitiesReport {
  platform: NodeJS.Platform;
  configured: boolean;
  configuredRuntime: string;
  available: boolean;
  exercised: boolean;
  exercisedAt: string | null;
  qualified: boolean;
  qualificationReason: string;
  untrustedWorkloadsAllowed: boolean;
}

export async function getRuntimeCapabilities(): Promise<RuntimeCapabilitiesReport> {
  const configured = process.env.REQUIRE_GVISOR === 'true';
  const configuredRuntime = (process.env.CONTAINER_RUNTIME || 'runsc').trim();
  let available = false;
  try {
    const { stdout } = await execFileAsync('docker', ['info', '--format', '{{json .Runtimes}}'], {
      timeout: DOCKER_TIMEOUT_MS,
    });
    available = stdout.includes(`"${configuredRuntime}"`);
  } catch {
    available = false;
  }

  let qualified = false;
  let qualificationReason = 'Not qualified on non-Linux host or missing qualification attestation.';
  if (process.platform === 'linux' && available && configuredRuntime === 'runsc') {
    const qualPath = process.env.GVISOR_QUALIFICATION_PATH?.trim() || '/etc/developer-cloud/runsc-qualification.json';
    try {
      const { readFileSync } = await import('node:fs');
      const { createHash } = await import('node:crypto');
      const raw = JSON.parse(readFileSync(qualPath, 'utf8')) as {
        platform?: string;
        runtime?: string;
        runscVersion?: string;
        kernelRelease?: string;
        daemonConfigSha256?: string;
      };
      const { stdout: verOut } = await execFileAsync('runsc', ['--version'], { timeout: 5_000 });
      const { stdout: kernOut } = await execFileAsync('uname', ['-r'], { timeout: 5_000 });
      const daemonSha = createHash('sha256')
        .update(readFileSync('/etc/docker/daemon.json', 'utf8'))
        .digest('hex');
      if (
        raw.platform === 'linux' &&
        raw.runtime === 'runsc' &&
        raw.runscVersion === verOut.trim() &&
        raw.kernelRelease === kernOut.trim() &&
        raw.daemonConfigSha256 === daemonSha
      ) {
        qualified = true;
        qualificationReason = 'Verified runsc version, kernel release, and Docker daemon config.';
      } else {
        qualificationReason = 'Qualification invalidated: host kernel, runsc version, or daemon.json changed.';
      }
    } catch {
      qualificationReason = `Missing or unreadable qualification record (${qualPath}).`;
    }
  }

  return {
    platform: process.platform,
    configured,
    configuredRuntime,
    available,
    exercised: runtimeExercisedAt !== null,
    exercisedAt: runtimeExercisedAt,
    qualified,
    qualificationReason,
    untrustedWorkloadsAllowed: qualified && process.env.ALLOW_UNTRUSTED_PUBLIC_WORKLOADS === 'true',
  };
}

export async function createManagedContainer(
  spec: ManagedContainerSpec,
): Promise<ManagedContainerInspect> {
  const approved = resolveApprovedImage(spec.imageKeyOrRef);
  if (!approved) {
    throw new Error(`Unauthorized image rejected: ${spec.imageKeyOrRef}`);
  }
  if (spec.command?.length || spec.entrypoint?.length) {
    throw new Error('Managed workloads use the command and entrypoint from the approved image.');
  }
  if (!Number.isInteger(spec.containerPort) || spec.containerPort < 1 || spec.containerPort > 65535) {
    throw new Error(`Invalid containerPort: ${spec.containerPort}`);
  }

  const containerName = deriveContainerName(spec.resourceId, spec.deploymentId);
  const existing = await inspectManagedContainer(containerName, spec.resourceId);
  if (existing) {
    return existing;
  }

  await checkHostCapacityForMemoryMb(spec.memoryMbLimit);

  const cfg = getRuntimeConfig();
  const cpus = Math.min(0.25, Math.max(0.05, spec.cpuMillicoresLimit / 1000)).toFixed(2);
  const memMb = Math.min(256, Math.max(32, spec.memoryMbLimit));
  const pids = Math.min(64, Math.max(16, spec.pidsLimit));
  const tmpfsMb = Math.min(32, Math.max(8, spec.tmpfsMbLimit));

  const requireGvisor = process.env.REQUIRE_GVISOR === 'true';
  const containerRuntime = (process.env.CONTAINER_RUNTIME || 'runsc').trim();
  if (requireGvisor) {
    const { stdout: runtimesJson } = await execFileAsync('docker', ['info', '--format', '{{json .Runtimes}}'], {
      timeout: DOCKER_TIMEOUT_MS,
    });
    if (!runtimesJson.includes(`"${containerRuntime}"`)) {
      throw new Error(`Required sandbox runtime "${containerRuntime}" is not available on this host (refusing runc fallback).`);
    }
  }

  let runAsUser = approved.runAsUser;
  let tmpfsPaths = approved.tmpfsPaths;
  if (approved.key === 'private-registry-trusted-build') {
    await runDocker(['pull', '--platform', 'linux/amd64', approved.reference], PULL_TIMEOUT_MS).catch(() => undefined);
    const { stdout: imgUserOut } = await runDocker([
      'image',
      'inspect',
      approved.reference,
      '--format',
      '{{.Config.User}}',
    ]);
    const imgUser = imgUserOut.trim();
    if (!imgUser || imgUser === '0' || imgUser === 'root' || /^0:|^root:/i.test(imgUser)) {
      throw new Error(
        `Trusted build image ${approved.reference} must define a non-root USER (found "${imgUser || 'empty'}")`,
      );
    }
    runAsUser = imgUser;
    tmpfsPaths = ['/tmp'];
  }

  const args: string[] = [
    'create',
    ...(requireGvisor ? ['--runtime', containerRuntime] : []),
    '--name',
    containerName,
    '--user',
    runAsUser,
    '--read-only',
    '--cap-drop=ALL',
    '--security-opt',
    'no-new-privileges:true',
    '--pids-limit',
    String(pids),
    '--memory',
    `${memMb}m`,
    '--memory-swap',
    `${memMb}m`,
    '--cpus',
    cpus,
    '--network',
    await ensureWorkspaceRuntimeNetwork(spec.workspaceId),
    '--restart',
    'no',
    '--stop-timeout',
    '10',
    '--log-driver',
    'json-file',
    '--log-opt',
    'max-size=5m',
    '--log-opt',
    'max-file=2',
    '--label',
    'devcloud.managed=true',
    '--label',
    `devcloud.workspace_id=${spec.workspaceId}`,
    '--label',
    `devcloud.resource_id=${spec.resourceId}`,
    '--label',
    `devcloud.application_id=${spec.applicationId}`,
    '--label',
    `devcloud.deployment_id=${spec.deploymentId}`,
  ];

  for (const tmpPath of tmpfsPaths) {
    args.push('--tmpfs', `${tmpPath}:rw,noexec,nosuid,nodev,size=${tmpfsMb}m`);
  }

  for (const vol of spec.managedVolumes ?? []) {
    validateManagedVolumeName(vol.dockerVolumeName);
    const mountPath = validateContainerMountPath(vol.mountPath);
    const { stdout: volLabelOut } = await runDocker([
      'volume',
      'inspect',
      vol.dockerVolumeName,
      '--format',
      '{{index .Labels "devcloud.managed"}}|{{index .Labels "devcloud.workspace_id"}}',
    ]);
    const [managedFlag, volWs] = volLabelOut.trim().split('|');
    if (managedFlag !== 'true' || volWs !== spec.workspaceId) {
      throw new Error(`Managed volume ${vol.dockerVolumeName} ownership mismatch`);
    }
    args.push('--mount', `type=volume,source=${vol.dockerVolumeName},target=${mountPath}`);
  }

  const mergedEnv: Record<string, string> = {
    ...spec.envVars,
    ...approved.requiredEnv,
    PORT: String(spec.containerPort),
  };

  for (const [k, v] of Object.entries(mergedEnv)) {
    if (!/^[A-Z_][A-Z0-9_]{0,63}$/.test(k)) {
      throw new Error(`Invalid environment variable key: ${k}`);
    }
    if (/[\r\n\0]/.test(v) || v.length > 4096) {
      throw new Error(`Invalid environment variable value for ${k}`);
    }
    args.push('-e', `${k}=${v}`);
  }

  const cleanEntrypoint = validateRuntimeArgs(spec.entrypoint, 'entrypoint');
  const cleanCommand = validateRuntimeArgs(spec.command, 'command');
  if (cleanEntrypoint && cleanEntrypoint.length > 0) {
    args.push('--entrypoint', cleanEntrypoint[0]!);
  }

  args.push(approved.reference);

  if (cleanEntrypoint && cleanEntrypoint.length > 1) {
    args.push(...cleanEntrypoint.slice(1));
  }
  if (cleanCommand && cleanCommand.length > 0) {
    args.push(...cleanCommand);
  }

  try {
    await runDocker(args);
  } catch {
    // execFile errors include argv, which carries the deployment environment.
    throw new Error('Docker could not create the managed container.');
  }
  if (requireGvisor) {
    runtimeExercisedAt = new Date().toISOString();
  }
  const created = await inspectManagedContainer(containerName, spec.resourceId);
  if (!created) {
    throw new Error(`Created container ${containerName} could not be inspected`);
  }
  return created;
}

export async function startManagedContainer(
  containerName: string,
  expectedResourceId: string,
): Promise<ManagedContainerInspect> {
  const existing = await inspectManagedContainer(containerName, expectedResourceId);
  if (!existing) {
    throw new Error(`Managed container not found: ${containerName}`);
  }
  const wsId = existing.labels['devcloud.workspace_id'];
  if (wsId) {
    await ensureWorkspaceRuntimeNetwork(wsId);
  }
  if (!existing.running) {
    await runDocker(['start', containerName]);
  }
  const updated = await inspectManagedContainer(containerName, expectedResourceId);
  if (!updated) throw new Error(`Container vanished after start: ${containerName}`);
  return updated;
}

export async function stopManagedContainer(
  containerName: string,
  expectedResourceId: string,
): Promise<ManagedContainerInspect | null> {
  const existing = await inspectManagedContainer(containerName, expectedResourceId);
  if (!existing) return null;
  if (existing.running) {
    await runDocker(['stop', '-t', '10', containerName]);
  }
  return inspectManagedContainer(containerName, expectedResourceId);
}

export async function restartManagedContainer(
  containerName: string,
  expectedResourceId: string,
): Promise<ManagedContainerInspect> {
  const existing = await inspectManagedContainer(containerName, expectedResourceId);
  if (!existing) {
    throw new Error(`Managed container not found: ${containerName}`);
  }
  await runDocker(['restart', '-t', '10', containerName]);
  const updated = await inspectManagedContainer(containerName, expectedResourceId);
  if (!updated) throw new Error(`Container vanished after restart: ${containerName}`);
  return updated;
}

export async function removeManagedContainer(
  containerName: string,
  expectedResourceId: string,
): Promise<boolean> {
  const existing = await inspectManagedContainer(containerName, expectedResourceId);
  if (!existing) return false;
  await runDocker(['rm', '-f', containerName]);
  return true;
}

const ANSI_ESCAPE_RE = /\x1b\[[0-9;]*[A-Za-z]/g;
const LOG_SECRET_RE = /((?:password|secret|token|api[_-]?key|authorization)\s*[:=]\s*)(?:Bearer\s+)?([^\s"',;]+)/gi;
const MAX_LOG_BYTES = 256 * 1024;

function sanitizeLogLine(line: string): string {
  return line
    .replace(ANSI_ESCAPE_RE, '')
    .replace(LOG_SECRET_RE, '$1[REDACTED]')
    .trimEnd();
}

export async function readManagedContainerLogs(
  containerName: string,
  expectedResourceId: string,
  tail = 100,
): Promise<string[]> {
  const existing = await inspectManagedContainer(containerName, expectedResourceId);
  if (!existing) {
    throw new Error(`Managed container not found: ${containerName}`);
  }
  const boundedTail = Math.min(500, Math.max(1, Math.floor(tail)));
  const { stdout, stderr } = await runDocker([
    'logs',
    '--timestamps',
    '--tail',
    String(boundedTail),
    containerName,
  ]);
  const combined = `${stdout}\n${stderr}`
    .split(/\r?\n/)
    .map(sanitizeLogLine)
    .filter(Boolean)
    .slice(-boundedTail);

  // Enforce 256 KiB total byte cap
  let totalBytes = 0;
  const bounded: string[] = [];
  for (let i = combined.length - 1; i >= 0; i--) {
    const line = combined[i]!;
    const bytes = Buffer.byteLength(line, 'utf8') + 1;
    if (totalBytes + bytes > MAX_LOG_BYTES) break;
    totalBytes += bytes;
    bounded.unshift(line);
  }
  return bounded;
}

function parseSizeToBytes(raw: string): number {
  const m = raw.trim().match(/^([\d.]+)\s*([KMGTP]?i?B)$/i);
  if (!m) return 0;
  const val = Number(m[1]);
  const unit = m[2]!.toLowerCase();
  const mult: Record<string, number> = {
    b: 1,
    kb: 1000,
    kib: 1024,
    mb: 1000 ** 2,
    mib: 1024 ** 2,
    gb: 1000 ** 3,
    gib: 1024 ** 3,
  };
  return Math.round(val * (mult[unit] ?? 1));
}

export async function readManagedContainerStats(
  containerName: string,
  expectedResourceId: string,
): Promise<ManagedContainerStats> {
  const existing = await inspectManagedContainer(containerName, expectedResourceId);
  if (!existing) {
    throw new Error(`Managed container not found: ${containerName}`);
  }
  const wsId = existing.labels['devcloud.workspace_id'];
  if (wsId) {
    await ensureWorkspaceRuntimeNetwork(wsId);
  }
  if (!existing.running) {
    return {
      containerName,
      cpuPercent: 0,
      memoryUsageBytes: 0,
      memoryLimitBytes: 0,
      pidsCurrent: 0,
    };
  }
  const { stdout } = await runDocker([
    'stats',
    '--no-stream',
    '--format',
    '{{json .}}',
    containerName,
  ]);
  const parsed = JSON.parse(stdout.trim()) as {
    CPUPerc?: string;
    MemUsage?: string;
    PIDs?: string;
  };
  const cpuPercent = Number((parsed.CPUPerc ?? '0%').replace('%', '')) || 0;
  const [usagePart = '0B', limitPart = '0B'] = (parsed.MemUsage ?? '').split('/');
  return {
    containerName,
    cpuPercent,
    memoryUsageBytes: parseSizeToBytes(usagePart),
    memoryLimitBytes: parseSizeToBytes(limitPart),
    pidsCurrent: Number(parsed.PIDs ?? 0) || 0,
  };
}

export async function readTraefikDynamicConfig(): Promise<Record<string, unknown>> {
  const cfg = getRuntimeConfig();
  const fragDir = join(cfg.containerHostingRoot, 'traefik-fragments');
  await mkdir(fragDir, { recursive: true });
  const { readdir, readFile } = await import('node:fs/promises');
  const files = (await readdir(fragDir)).filter(
    (f) => f.startsWith('app-') && f.endsWith('.json'),
  );

  const routers: Record<string, unknown> = {};
  const services: Record<string, unknown> = {};

  for (const file of files) {
    try {
      const raw = await readFile(join(fragDir, file), 'utf8');
      const parsed = JSON.parse(raw) as {
        routers?: Record<string, unknown>;
        services?: Record<string, unknown>;
      };
      if (parsed.routers) Object.assign(routers, parsed.routers);
      if (parsed.services) Object.assign(services, parsed.services);
    } catch {
      // ignore malformed route file
    }
  }

  const httpSection: Record<string, unknown> = {
    middlewares: {
      'container-sec-headers': {
        headers: {
          contentTypeNosniff: true,
          frameDeny: true,
          referrerPolicy: 'strict-origin-when-cross-origin',
        },
      },
    },
  };
  if (Object.keys(routers).length > 0) {
    httpSection.routers = routers;
  }
  if (Object.keys(services).length > 0) {
    httpSection.services = services;
  }

  return { http: httpSection };
}

export async function publishTraefikRoute(params: {
  resourceId: string;
  hostname: string;
  extraHostnames?: string[];
  containerName: string;
  containerPort: number;
  healthCheckPath: string;
}): Promise<void> {
  const cfg = getRuntimeConfig();
  const fragDir = join(cfg.containerHostingRoot, 'traefik-fragments');
  await mkdir(fragDir, { recursive: true });
  const cleanRes = params.resourceId.replace(/[^a-zA-Z0-9_-]/g, '');
  const filePath = join(fragDir, `app-${cleanRes}.json`);
  const tmpPath = `${filePath}.tmp`;
  const routerName = `app-${cleanRes}`;
  const serviceName = `svc-${cleanRes}`;
  const allHosts = Array.from(
    new Set([params.hostname, ...(params.extraHostnames ?? [])].map((h) => h.trim().toLowerCase()).filter(Boolean)),
  );
  const hostRule = allHosts.map((h) => `Host(\`${h}\`)`).join(' || ');

  const doc = {
    routers: {
      [`${routerName}-http`]: {
        entryPoints: ['web'],
        rule: hostRule,
        middlewares: ['container-sec-headers'],
        service: serviceName,
      },
      [`${routerName}-https`]: {
        entryPoints: ['websecure'],
        rule: hostRule,
        middlewares: ['container-sec-headers'],
        tls: {},
        service: serviceName,
      },
    },
    services: {
      [serviceName]: {
        loadBalancer: {
          servers: [{ url: `http://${params.containerName}:${params.containerPort}` }],
          healthCheck: {
            path: params.healthCheckPath,
            interval: '10s',
            timeout: '3s',
          },
        },
      },
    },
  };
  await writeFile(tmpPath, JSON.stringify(doc, null, 2), 'utf8');
  await rename(tmpPath, filePath);
  await writeTraefikRoutesBundle();
}

export async function writeTraefikRoutesBundle(): Promise<void> {
  const cfg = getRuntimeConfig();
  const dynamicDir = join(cfg.containerHostingRoot, 'traefik-dynamic');
  await mkdir(dynamicDir, { recursive: true });
  const bundle = await readTraefikDynamicConfig();
  const target = join(dynamicDir, 'routes.json');
  const tmp = `${target}.tmp`;
  await writeFile(tmp, JSON.stringify(bundle, null, 2), 'utf8');
  await rename(tmp, target);
}

export async function removeTraefikRoute(resourceId: string): Promise<void> {
  const cfg = getRuntimeConfig();
  const cleanRes = resourceId.replace(/[^a-zA-Z0-9_-]/g, '');
  await rm(join(cfg.containerHostingRoot, 'traefik-fragments', `app-${cleanRes}.json`), { force: true });
  await rm(join(cfg.containerHostingRoot, 'traefik-dynamic', `app-${cleanRes}.json`), { force: true });
  await rm(join(cfg.containerHostingRoot, 'traefik-dynamic', `app-${cleanRes}.yml`), { force: true });
  await writeTraefikRoutesBundle();
}

const LOCAL_VOLUME_HELPER_IMAGE =
  'alpine@sha256:1c4eef651f65e2f7daee7ee785882ac164b02b78fb74503052a26dc061c90474';

export async function createManagedVolume(params: {
  workspaceId: string;
  volumeId: string;
  dockerVolumeName: string;
}): Promise<{ dockerVolumeName: string; created: boolean }> {
  const cleanName = validateManagedVolumeName(params.dockerVolumeName);
  try {
    await runDocker(['volume', 'inspect', cleanName]);
    return { dockerVolumeName: cleanName, created: false };
  } catch {
    await runDocker([
      'volume',
      'create',
      '--label',
      'devcloud.managed=true',
      '--label',
      `devcloud.workspace_id=${params.workspaceId}`,
      '--label',
      `devcloud.volume_id=${params.volumeId}`,
      cleanName,
    ]);
    // Ensure non-root container UIDs can write to the newly initialized volume mount point
    await runDocker([
      'run',
      '--rm',
      '--cap-drop=ALL',
      '--security-opt',
      'no-new-privileges:true',
      '--network=none',
      '--mount',
      `type=volume,source=${cleanName},target=/vol`,
      LOCAL_VOLUME_HELPER_IMAGE,
      'chmod',
      '0777',
      '/vol',
    ]).catch(() => undefined);
    return { dockerVolumeName: cleanName, created: true };
  }
}

export async function inspectManagedVolumeUsage(dockerVolumeName: string): Promise<{
  dockerVolumeName: string;
  exists: boolean;
  usageBytes: number;
}> {
  const cleanName = validateManagedVolumeName(dockerVolumeName);
  try {
    await runDocker(['volume', 'inspect', cleanName]);
  } catch {
    return { dockerVolumeName: cleanName, exists: false, usageBytes: 0 };
  }
  try {
    const { stdout } = await runDocker([
      'run',
      '--rm',
      '--read-only',
      '--cap-drop=ALL',
      '--security-opt',
      'no-new-privileges:true',
      '--network=none',
      '--mount',
      `type=volume,source=${cleanName},target=/vol,readonly`,
      LOCAL_VOLUME_HELPER_IMAGE,
      'du',
      '-sb',
      '/vol',
    ]);
    const bytes = Number(stdout.trim().split(/\s+/)[0] ?? 0);
    return { dockerVolumeName: cleanName, exists: true, usageBytes: Number.isFinite(bytes) ? bytes : 0 };
  } catch {
    return { dockerVolumeName: cleanName, exists: true, usageBytes: 0 };
  }
}

export async function removeManagedVolume(dockerVolumeName: string): Promise<boolean> {
  const cleanName = validateManagedVolumeName(dockerVolumeName);
  try {
    const { stdout } = await runDocker([
      'volume',
      'inspect',
      cleanName,
      '--format',
      '{{index .Labels "devcloud.managed"}}',
    ]);
    if (stdout.trim() !== 'true') {
      throw new Error(`Volume ${cleanName} is not managed by Developer Cloud`);
    }
    await runDocker(['volume', 'rm', '-f', cleanName]);
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/no such volume/i.test(msg)) return false;
    throw err;
  }
}

export async function probeManagedContainerHealth(
  containerName: string,
  expectedResourceId: string,
  containerPort: number,
  healthCheckPath: string,
): Promise<{ healthy: boolean; statusCode: number }> {
  const existing = await inspectManagedContainer(containerName, expectedResourceId);
  if (!existing || !existing.running) {
    return { healthy: false, statusCode: 0 };
  }
  const cfg = getRuntimeConfig();
  const cleanPath = healthCheckPath.startsWith('/') ? healthCheckPath : `/${healthCheckPath}`;
  if (!Number.isInteger(containerPort) || containerPort < 1 || containerPort > 65535 || cleanPath.length > 2048 || /[\x00-\x20\x7f]/.test(cleanPath)) {
    throw new Error('Invalid health probe port or path');
  }
  let probeNetwork = cfg.runtimeNetwork;
  try {
    const { stdout: netOut } = await runDocker([
      'inspect',
      '--format',
      '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}',
      containerName,
    ]);
    const nets = netOut.trim().split(/\s+/).filter(Boolean);
    const isolated = nets.find((n) => n.startsWith('dc-net-'));
    if (isolated) probeNetwork = isolated;
    else if (nets[0]) probeNetwork = nets[0];
  } catch {
    // fallback to cfg.runtimeNetwork
  }
  try {
    await runDocker(
      [
        'run',
        '--rm',
        '--read-only',
        '--cap-drop=ALL',
        '--security-opt',
        'no-new-privileges:true',
        '--network',
        probeNetwork,
        LOCAL_VOLUME_HELPER_IMAGE,
        'wget', '-q', '-T', '3', '-O', '/dev/null',
        `http://${containerName}:${containerPort}${cleanPath}`,
      ],
      10_000,
    );
    return { healthy: true, statusCode: 200 };
  } catch {
    return { healthy: false, statusCode: 0 };
  }
}

export interface WorkerHeartbeatProbeResult {
  state: 'STARTING' | 'HEALTHY' | 'DEGRADED' | 'STALLED' | 'STOPPED';
  running: boolean;
  ageSec?: number;
  lastHeartbeatAt?: string;
  reason: string;
  heartbeat?: Record<string, unknown>;
}

function validateRuntimeArgs(raw: string[] | undefined, label: string): string[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || raw.length > 16) {
    throw new Error(`${label} must be an array of at most 16 strings`);
  }
  return raw.map((item) => {
    if (typeof item !== 'string' || item.length === 0 || item.length > 256 || /[\r\n\0]/.test(item)) {
      throw new Error(`Invalid ${label} argument`);
    }
    return item;
  });
}

export async function probeManagedWorkerHeartbeat(
  containerName: string,
  expectedResourceId: string,
  heartbeatPath?: string | null,
  maxAgeSec = 120,
): Promise<WorkerHeartbeatProbeResult> {
  const existing = await inspectManagedContainer(containerName, expectedResourceId);
  if (!existing || !existing.running) {
    return { state: 'STOPPED', running: false, reason: 'Container is not running' };
  }
  const cleanMaxAge = Number.isFinite(maxAgeSec) && maxAgeSec >= 15 ? Math.min(3600, maxAgeSec) : 120;
  const startedMs = existing.startedAt ? Date.parse(existing.startedAt) : Date.now();
  const uptimeSec = Math.max(0, Math.floor((Date.now() - (Number.isFinite(startedMs) ? startedMs : Date.now())) / 1000));

  if (!heartbeatPath || !heartbeatPath.trim()) {
    return {
      state: uptimeSec < 10 ? 'STARTING' : 'HEALTHY',
      running: true,
      reason: uptimeSec < 10 ? 'Worker starting' : 'Process running (no heartbeat path configured)',
    };
  }
  const cleanPath = heartbeatPath.trim();
  if (!/^\/tmp\/[a-zA-Z0-9._/-]{1,120}$/.test(cleanPath) || cleanPath.includes('..')) {
    throw new Error('heartbeatPath must be a safe path under /tmp/');
  }

  try {
    const { stdout } = await runDocker(['exec', containerName, 'cat', cleanPath], 5_000);
    if (stdout.length > 16_384) {
      return { state: 'DEGRADED', running: true, reason: 'Heartbeat payload exceeds 16 KiB limit' };
    }
    const parsed = JSON.parse(stdout) as Record<string, unknown>;
    const rawTs =
      (typeof parsed.lastPollAt === 'string' && parsed.lastPollAt) ||
      (typeof parsed.ts === 'string' && parsed.ts) ||
      (typeof parsed.updatedAt === 'string' && parsed.updatedAt) ||
      (typeof parsed.startedAt === 'string' && parsed.startedAt) ||
      null;
    const hbMs = rawTs ? Date.parse(rawTs) : NaN;
    if (!Number.isFinite(hbMs)) {
      return {
        state: uptimeSec < 20 ? 'STARTING' : 'DEGRADED',
        running: true,
        reason: 'Heartbeat file missing valid timestamp',
        heartbeat: parsed,
      };
    }
    const ageSec = Math.max(0, Math.floor((Date.now() - hbMs) / 1000));
    if (ageSec > cleanMaxAge) {
      return {
        state: 'STALLED',
        running: true,
        ageSec,
        lastHeartbeatAt: new Date(hbMs).toISOString(),
        reason: `Worker heartbeat stale (${ageSec}s > ${cleanMaxAge}s)`,
        heartbeat: parsed,
      };
    }
    if (typeof parsed.lastError === 'string' && parsed.lastError.trim().length > 0) {
      return {
        state: 'DEGRADED',
        running: true,
        ageSec,
        lastHeartbeatAt: new Date(hbMs).toISOString(),
        reason: parsed.lastError.trim().slice(0, 200),
        heartbeat: parsed,
      };
    }
    return {
      state: 'HEALTHY',
      running: true,
      ageSec,
      lastHeartbeatAt: new Date(hbMs).toISOString(),
      reason: 'Worker heartbeat fresh',
      heartbeat: parsed,
    };
  } catch {
    if (uptimeSec < Math.max(20, Math.min(45, cleanMaxAge))) {
      return { state: 'STARTING', running: true, reason: 'Worker starting; awaiting initial heartbeat' };
    }
    return {
      state: 'STALLED',
      running: true,
      reason: `Worker heartbeat file unavailable after ${uptimeSec}s`,
    };
  }
}

export async function reconcileManagedContainers() {
  const { stdout } = await runDocker([
    'ps',
    '-a',
    '--filter',
    'label=devcloud.managed=true',
    '--format',
    '{{.Names}}',
  ]);
  const names = stdout.trim().split(/\r?\n/).filter(Boolean);
  const items: ManagedContainerInspect[] = [];
  for (const name of names) {
    const info = await inspectManagedContainer(name);
    if (info) items.push(info);
  }
  return {
    managedCount: items.length,
    containers: items,
    approvedImages: APPROVED_CONTAINER_IMAGES.map((i) => i.key),
  };
}
