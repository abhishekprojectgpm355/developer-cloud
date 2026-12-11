export type ResourceType =
  | 'OBJECT_STORAGE'
  | 'POSTGRESQL'
  | 'APP_AUTH'
  | 'STATIC_SITE'
  | 'CONTAINER_APP'
  | 'CACHE_INSTANCE'
  | 'MESSAGE_QUEUE'
  | 'SCHEDULED_JOB';

export type ResourceStatus =
  | 'PROVISIONING'
  | 'READY'
  | 'FAILED'
  | 'DELETING'
  | 'DELETED'
  | 'DELETION_FAILED';

export type OperationStatus = 'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';

export interface ResourceOperationItem {
  id: string;
  workspaceId: string;
  resourceId: string;
  type: 'PROVISION' | 'DEPROVISION' | 'RETRY_PROVISION' | 'RETRY_DEPROVISION' | 'RECONCILE';
  status: OperationStatus;
  attemptCount: number;
  maxAttempts: number;
  errorCode: string | null;
  errorMessage: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ResourceAllocationItem {
  id: string;
  count: number;
  storageMb: number;
  memoryMb: number;
  cpuMillicores: number;
  active: boolean;
  reservedAt: string;
  releasedAt: string | null;
}

export interface ResourceItem {
  id: string;
  workspaceId: string;
  projectId: string;
  environmentId: string;
  name: string;
  slug: string;
  type: ResourceType;
  provider: string;
  isSimulation: boolean;
  status: ResourceStatus;
  spec: Record<string, unknown>;
  metadata: Record<string, unknown> | null;
  providerRef: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  environment?: {
    id: string;
    name: string;
    slug: string;
    status?: string;
    project?: {
      id: string;
      name: string;
      slug: string;
      status?: string;
    };
  };
  allocation?: ResourceAllocationItem | null;
  operations?: ResourceOperationItem[];
}

export interface QuotaSummaryItem {
  resourceType: ResourceType;
  label: string;
  limits: {
    maxCount: number;
    maxStorageMb: number;
    maxMemoryMb: number;
    maxCpuMillicores: number;
  };
  reserved: {
    count: number;
    storageMb: number;
    memoryMb: number;
    cpuMillicores: number;
  };
  remaining: {
    count: number;
    storageMb: number;
    memoryMb: number;
    cpuMillicores: number;
  };
}

export interface WorkspaceQuotasResponse {
  tier: string;
  simulationOnly: boolean;
  totalResources: {
    reserved: number;
    limit: number;
    remaining: number;
  };
  quotas: QuotaSummaryItem[];
}

export interface UsageEventItem {
  id: string;
  resourceId: string | null;
  resourceType: ResourceType;
  eventType: string;
  metricId?: string | null;
  quantity?: string | null;
  unit?: string | null;
  countDelta: number;
  storageMbDelta: number;
  memoryMbDelta: number;
  cpuMillicoresDelta: number;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface WorkspaceUsageResponse {
  usageBasis: string;
  isSimulation: boolean;
  simulationNotice: string;
  summary: WorkspaceQuotasResponse;
  events: UsageEventItem[];
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    credentials: 'include',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as { message?: string | string[] };
      if (Array.isArray(data.message)) {
        message = data.message.join(', ');
      } else if (data.message) {
        message = data.message;
      }
    } catch {
      // ignore parse errors
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export function statusBadgeVariant(
  status: ResourceStatus,
): 'success' | 'warning' | 'secondary' | 'default' {
  switch (status) {
    case 'READY':
      return 'success';
    case 'PROVISIONING':
    case 'DELETING':
      return 'warning';
    case 'FAILED':
    case 'DELETION_FAILED':
    case 'DELETED':
      return 'secondary';
  }
}

export function listWorkspaceResources(
  workspaceId: string,
  includeDeleted = false,
): Promise<ResourceItem[]> {
  const q = includeDeleted ? '?includeDeleted=true' : '';
  return requestJson<ResourceItem[]>(`/api/v1/workspaces/${workspaceId}/resources${q}`);
}

export function getResourceDetail(workspaceId: string, resourceId: string): Promise<ResourceItem> {
  return requestJson<ResourceItem>(`/api/v1/workspaces/${workspaceId}/resources/${resourceId}`);
}

export function createResource(
  workspaceId: string,
  projectId: string,
  environmentId: string,
  payload: {
    name: string;
    slug?: string;
    type: ResourceType;
    provider?: string;
    spec?: Record<string, unknown>;
  },
  idempotencyKey?: string,
): Promise<{ resource: ResourceItem; operation: ResourceOperationItem }> {
  return requestJson<{ resource: ResourceItem; operation: ResourceOperationItem }>(
    `/api/v1/workspaces/${workspaceId}/projects/${projectId}/environments/${environmentId}/resources`,
    {
      method: 'POST',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify(payload),
    },
  );
}

export function retryResource(
  workspaceId: string,
  resourceId: string,
): Promise<{ resource: ResourceItem; operation: ResourceOperationItem }> {
  return requestJson<{ resource: ResourceItem; operation: ResourceOperationItem }>(
    `/api/v1/workspaces/${workspaceId}/resources/${resourceId}/retry`,
    { method: 'POST' },
  );
}

export function deleteResource(
  workspaceId: string,
  resourceId: string,
): Promise<{ resource: ResourceItem; operation?: ResourceOperationItem }> {
  return requestJson<{ resource: ResourceItem; operation?: ResourceOperationItem }>(
    `/api/v1/workspaces/${workspaceId}/resources/${resourceId}`,
    { method: 'DELETE' },
  );
}

export function getWorkspaceQuotas(workspaceId: string): Promise<WorkspaceQuotasResponse> {
  return requestJson<WorkspaceQuotasResponse>(`/api/v1/workspaces/${workspaceId}/quotas`);
}

export function getWorkspaceUsage(workspaceId: string): Promise<WorkspaceUsageResponse> {
  return requestJson<WorkspaceUsageResponse>(`/api/v1/workspaces/${workspaceId}/usage`);
}
