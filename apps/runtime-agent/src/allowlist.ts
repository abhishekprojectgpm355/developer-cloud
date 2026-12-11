export interface ContainerVolumeMountSpec {
  dockerVolumeName: string;
  mountPath: string;
}

export interface ApprovedContainerImage {
  key: string;
  name: string;
  version: string;
  reference: string;
  digest: string;
  license: string;
  defaultPort: number;
  healthCheckPath: string;
  runAsUser: string;
  requiredEnv: Record<string, string>;
  tmpfsPaths: string[];
  description: string;
}

export const APPROVED_CONTAINER_IMAGES: readonly ApprovedContainerImage[] = [
  {
    key: 'whoami-http',
    name: 'Traefik Whoami HTTP',
    version: 'v1.10.3',
    reference:
      'traefik/whoami:v1.10.3@sha256:43a68d10b9dfcfc3ffbfe4dd42100dc9aeaf29b3a5636c856337a5940f1b4f1c',
    digest: 'sha256:43a68d10b9dfcfc3ffbfe4dd42100dc9aeaf29b3a5636c856337a5940f1b4f1c',
    license: 'Apache-2.0',
    defaultPort: 8080,
    healthCheckPath: '/health',
    runAsUser: '65534:65534',
    requiredEnv: {
      WHOAMI_PORT_NUMBER: '8080',
    },
    tmpfsPaths: ['/tmp'],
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
    requiredEnv: {},
    tmpfsPaths: ['/tmp', '/var/cache/nginx', '/var/run'],
    description: 'Unprivileged NGINX HTTP server running as UID 101 on read-only rootfs.',
  },
];

const PRIVATE_REGISTRY_IMMUTABLE_RE =
  /^127\.0\.0\.1:5000\/ws-[a-z0-9]+\/[a-z0-9-]+@sha256:[a-f0-9]{64}$/;

export function resolveApprovedImage(
  imageKeyOrRef: string,
): ApprovedContainerImage | null {
  const trimmed = imageKeyOrRef.trim();
  if (!trimmed) return null;
  if (/:latest(?:@|$)/i.test(trimmed)) return null;
  const direct =
    APPROVED_CONTAINER_IMAGES.find(
      (img) => img.key === trimmed || img.reference === trimmed,
    ) ?? null;
  if (direct) return direct;

  if (PRIVATE_REGISTRY_IMMUTABLE_RE.test(trimmed)) {
    const digest = trimmed.split('@')[1]!;
    return {
      key: 'private-registry-trusted-build',
      name: 'Trusted Build Artifact (Private Registry)',
      version: digest.slice(0, 19),
      reference: trimmed,
      digest,
      license: 'Workspace-Artifact',
      defaultPort: 8080,
      healthCheckPath: '/',
      runAsUser: '101:101',
      requiredEnv: {},
      tmpfsPaths: ['/tmp', '/var/cache/nginx', '/var/run'],
      description: 'Verified immutable digest built from an approved trusted fixture in private registry.',
    };
  }
  return null;
}

export const FORBIDDEN_CONTAINER_REQUEST_FIELDS = new Set([
  'binds',
  'mounts',
  'volumes',
  'hostPath',
  'hostPaths',
  'devices',
  'deviceMappings',
  'privileged',
  'capAdd',
  'cap_add',
  'capabilities',
  'networkMode',
  'network_mode',
  'pidMode',
  'ipcMode',
  'entrypoint',
  'cmd',
  'securityOpt',
  'dockerSocket',
  'daemonOptions',
  'runtimeArgs',
]);

export function assertNoForbiddenFields(payload: Record<string, unknown>): void {
  for (const key of Object.keys(payload)) {
    if (FORBIDDEN_CONTAINER_REQUEST_FIELDS.has(key)) {
      throw new Error(`Forbidden runtime option rejected: ${key}`);
    }
  }
}

const MANAGED_VOLUME_NAME_RE = /^dc-vol-[a-z0-9]+-[a-z0-9]+$/;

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
    throw new Error('Mount path must be a clean absolute container path (e.g. /data or /app/storage).');
  }
  const normalized = trimmed.replace(/\/+$/, '') || '/';
  if (
    normalized === '/' ||
    FORBIDDEN_MOUNT_PREFIXES.some(
      (prefix) => prefix !== '/' && (normalized === prefix || normalized.startsWith(`${prefix}/`)),
    )
  ) {
    throw new Error(`System path "${normalized}" cannot be used as a persistent volume mount path.`);
  }
  return normalized;
}

export function validateManagedVolumeName(name: string): string {
  const trimmed = name.trim();
  if (!MANAGED_VOLUME_NAME_RE.test(trimmed)) {
    throw new Error(`Invalid managed volume name: ${name}`);
  }
  return trimmed;
}

export function validateManagedVolumeMounts(raw: unknown): ContainerVolumeMountSpec[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new Error('managedVolumes must be an array');
  }
  if (raw.length > 2) {
    throw new Error('At most 2 persistent volumes can be attached per container');
  }
  const seenPaths = new Set<string>();
  const out: ContainerVolumeMountSpec[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error('Invalid managed volume entry');
    }
    const obj = item as Record<string, unknown>;
    const dockerVolumeName = validateManagedVolumeName(String(obj.dockerVolumeName ?? ''));
    const mountPath = validateContainerMountPath(String(obj.mountPath ?? ''));
    if (seenPaths.has(mountPath)) {
      throw new Error(`Duplicate volume mountPath: ${mountPath}`);
    }
    seenPaths.add(mountPath);
    out.push({ dockerVolumeName, mountPath });
  }
  return out;
}
