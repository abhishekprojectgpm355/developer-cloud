import { ProvisionableResourceType, ResourceSpecInput } from './types';

export interface ResourceTypeQuotaDefault {
  resourceType: ProvisionableResourceType;
  label: string;
  maxCount: number;
  maxStorageMb: number;
  maxMemoryMb: number;
  maxCpuMillicores: number;
  defaultSpec: {
    storageMb: number;
    memoryMb: number;
    cpuMillicores: number;
  };
}

export const FREE_TIER_MAX_TOTAL_RESOURCES = 10;

export const FREE_TIER_QUOTA_DEFAULTS: Record<ProvisionableResourceType, ResourceTypeQuotaDefault> = {
  OBJECT_STORAGE: {
    resourceType: 'OBJECT_STORAGE',
    label: 'Object Storage',
    maxCount: 3,
    maxStorageMb: 1024,
    maxMemoryMb: 0,
    maxCpuMillicores: 0,
    defaultSpec: { storageMb: 256, memoryMb: 0, cpuMillicores: 0 },
  },
  POSTGRESQL: {
    resourceType: 'POSTGRESQL',
    label: 'PostgreSQL',
    maxCount: 2,
    maxStorageMb: 512,
    maxMemoryMb: 512,
    maxCpuMillicores: 0,
    defaultSpec: { storageMb: 256, memoryMb: 256, cpuMillicores: 0 },
  },
  APP_AUTH: {
    resourceType: 'APP_AUTH',
    label: 'App Auth',
    maxCount: 1,
    maxStorageMb: 0,
    maxMemoryMb: 0,
    maxCpuMillicores: 0,
    defaultSpec: { storageMb: 0, memoryMb: 0, cpuMillicores: 0 },
  },
  STATIC_SITE: {
    resourceType: 'STATIC_SITE',
    label: 'Static Site',
    maxCount: 3,
    maxStorageMb: 0,
    maxMemoryMb: 0,
    maxCpuMillicores: 0,
    defaultSpec: { storageMb: 0, memoryMb: 0, cpuMillicores: 0 },
  },
  CONTAINER_APP: {
    resourceType: 'CONTAINER_APP',
    label: 'Container App',
    maxCount: 1,
    maxStorageMb: 0,
    maxMemoryMb: 256,
    maxCpuMillicores: 250,
    defaultSpec: { storageMb: 0, memoryMb: 256, cpuMillicores: 250 },
  },
  CACHE_INSTANCE: {
    resourceType: 'CACHE_INSTANCE',
    label: 'Cache Instance',
    maxCount: 2,
    maxStorageMb: 0,
    maxMemoryMb: 0,
    maxCpuMillicores: 0,
    defaultSpec: { storageMb: 0, memoryMb: 0, cpuMillicores: 0 },
  },
  MESSAGE_QUEUE: {
    resourceType: 'MESSAGE_QUEUE',
    label: 'Message Queue',
    maxCount: 2,
    maxStorageMb: 0,
    maxMemoryMb: 0,
    maxCpuMillicores: 0,
    defaultSpec: { storageMb: 0, memoryMb: 0, cpuMillicores: 0 },
  },
  SCHEDULED_JOB: {
    resourceType: 'SCHEDULED_JOB',
    label: 'Scheduled Job',
    maxCount: 3,
    maxStorageMb: 0,
    maxMemoryMb: 0,
    maxCpuMillicores: 0,
    defaultSpec: { storageMb: 0, memoryMb: 0, cpuMillicores: 0 },
  },
};

export const ALL_RESOURCE_TYPES: readonly ProvisionableResourceType[] = [
  'OBJECT_STORAGE',
  'POSTGRESQL',
  'APP_AUTH',
  'STATIC_SITE',
  'CONTAINER_APP',
  'CACHE_INSTANCE',
  'MESSAGE_QUEUE',
  'SCHEDULED_JOB',
];

export function normalizeResourceSpec(
  type: ProvisionableResourceType,
  input?: ResourceSpecInput,
): {
  storageMb: number;
  memoryMb: number;
  cpuMillicores: number;
  region: string;
  simulateFailure?: boolean;
  simulateTransientFailures?: number;
  simulateDeleteFailure?: boolean;
} {
  const defaults = FREE_TIER_QUOTA_DEFAULTS[type].defaultSpec;

  const storageMb =
    FREE_TIER_QUOTA_DEFAULTS[type].maxStorageMb > 0
      ? clampNonNegativeInt(input?.storageMb ?? defaults.storageMb)
      : 0;
  const memoryMb =
    FREE_TIER_QUOTA_DEFAULTS[type].maxMemoryMb > 0
      ? clampNonNegativeInt(input?.memoryMb ?? defaults.memoryMb)
      : 0;
  const cpuMillicores =
    FREE_TIER_QUOTA_DEFAULTS[type].maxCpuMillicores > 0
      ? clampNonNegativeInt(input?.cpuMillicores ?? defaults.cpuMillicores)
      : 0;

  return {
    storageMb,
    memoryMb,
    cpuMillicores,
    region: input?.region?.trim() || 'local-sim-1',
    ...(input?.simulateFailure !== undefined ? { simulateFailure: Boolean(input.simulateFailure) } : {}),
    ...(input?.simulateTransientFailures !== undefined
      ? { simulateTransientFailures: clampNonNegativeInt(input.simulateTransientFailures) }
      : {}),
    ...(input?.simulateDeleteFailure !== undefined
      ? { simulateDeleteFailure: Boolean(input.simulateDeleteFailure) }
      : {}),
    ...(type === 'SCHEDULED_JOB' && input
      ? {
          cronExpression: (input as Record<string, unknown>).cronExpression,
          timezone: (input as Record<string, unknown>).timezone,
          targetQueueId: (input as Record<string, unknown>).targetQueueId,
          targetJobName: (input as Record<string, unknown>).targetJobName,
          targetPayloadJson: (input as Record<string, unknown>).targetPayloadJson,
          nextRunAt: (input as Record<string, unknown>).nextRunAt,
        }
      : {}),
  };
}

function clampNonNegativeInt(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.floor(value);
}
