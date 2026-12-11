export type PlatformAdminRole =
  | 'PLATFORM_OWNER'
  | 'PLATFORM_ADMIN'
  | 'PLATFORM_OPERATOR'
  | 'PLATFORM_AUDITOR';

export interface AdminProfile {
  id: string;
  userId: string;
  role: PlatformAdminRole;
  user: { id: string; name: string; email: string };
  mfaEnforced: boolean;
  mfaEnabled: boolean;
  mfaVerified: boolean;
}

export interface AdminOverview {
  observedAt: string;
  users: { total: number; active: number; suspended: number };
  workspaces: { total: number; active: number; suspended: number };
  resourcesByService: Array<{ type: string; count: number }>;
  resourcesByStatus: Array<{ status: string; count: number }>;
  failedOperationsCount: number;
  recentOperations: Array<{
    id: string;
    type: string;
    status: string;
    errorMessage: string | null;
    createdAt: string;
    workspace: { id: string; name: string; slug: string };
    resource: { id: string; name: string; type: string; status: string };
  }>;
  recentAdminAudits: Array<{
    id: string;
    action: string;
    actorRole: PlatformAdminRole;
    targetType: string;
    targetId: string;
    reason: string;
    createdAt: string;
    actor: { id: string; name: string; email: string };
  }>;
}

export interface AdminUserItem {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  createdAt: string;
  accountControl: {
    status: 'ACTIVE' | 'SUSPENDED';
    suspensionReason: string | null;
    suspendedAt: string | null;
  } | null;
  platformAdminMember: { role: PlatformAdminRole; isActive: boolean } | null;
  _count: { memberships: number; sessions: number };
}

export interface AdminWorkspaceItem {
  id: string;
  name: string;
  slug: string;
  status: string;
  createdAt: string;
  adminControl: {
    status: 'ACTIVE' | 'SUSPENDED';
    suspensionReason: string | null;
  } | null;
  entitlement: { tier: string; maxTotalResources: number } | null;
  planAssignment: {
    plan: { code: string; name: string };
    planVersion: { versionNumber: number };
  } | null;
  _count: { members: number; projects: number; environments: number; resources: number };
}

export interface AdminPlanItem {
  id: string;
  code: string;
  name: string;
  description: string;
  isActive: boolean;
  versions: Array<{
    id: string;
    versionNumber: number;
    maxTotalResources: number;
    quotasJson: Record<
      string,
      { maxCount: number; maxStorageMb: number; maxMemoryMb: number; maxCpuMillicores: number }
    >;
    isDefault: boolean;
  }>;
  _count: { assignments: number };
}

export interface ServiceAvailabilityItem {
  id: string;
  resourceType: string;
  state: 'AVAILABLE' | 'MAINTENANCE' | 'DISABLED_FOR_NEW_RESOURCES';
  message: string | null;
  updatedAt: string;
}

export interface CapacityOverview {
  observedAt: string;
  pendingOperationsCount: number;
  observedBytes: { objectStorageBytes: number; staticHostingBytes: number };
  services: Array<{
    resourceType: string;
    limits: {
      maxGlobalCount: number;
      maxGlobalStorageMb: number;
      maxGlobalMemoryMb: number;
      maxGlobalCpuMillicores: number;
    };
    reserved: {
      count: number;
      storageMb: number;
      memoryMb: number;
      cpuMillicores: number;
    };
    available: {
      count: number;
      storageMb: number;
      memoryMb: number;
      cpuMillicores: number;
    };
    utilizationPct: number;
    updatedAt: string;
  }>;
  note: string;
}

export interface ServiceHealthResponse {
  observedAt: string;
  items: Array<{
    key: string;
    name: string;
    status: 'HEALTHY' | 'DEGRADED' | 'UNAVAILABLE' | 'MAINTENANCE' | 'UNKNOWN';
    latencyMs: number | null;
    detail: string;
    observedAt: string;
  }>;
}

export interface AdminOperationItem {
  id: string;
  type: string;
  status: string;
  attemptCount: number;
  maxAttempts: number;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  finishedAt: string | null;
  workspace: { id: string; name: string; slug: string };
  resource: { id: string; name: string; type: string; status: string; provider: string };
}

async function requestAdminJson<T>(url: string, init?: RequestInit): Promise<T> {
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
    let message = `Admin request failed (${res.status})`;
    try {
      const data = (await res.json()) as { message?: string | string[] };
      if (Array.isArray(data.message)) message = data.message.join(', ');
      else if (data.message) message = data.message;
    } catch {
      // ignore
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export const getAdminProfile = () => requestAdminJson<AdminProfile>('/api/v1/admin/me');
export const enrollAdminMfa = () => requestAdminJson<{ secretBase32: string; recoveryCodes: string[] }>('/api/v1/admin/mfa/enroll', { method: 'POST' });
export const verifyAdminMfa = (code: string) => requestAdminJson<{ mfaEnabled: boolean }>('/api/v1/admin/mfa/verify', { method: 'POST', body: JSON.stringify({ code }) });
export const getAdminOverview = () => requestAdminJson<AdminOverview>('/api/v1/admin/overview');

export const listAdminUsers = (q = '', page = 1) =>
  requestAdminJson<{ total: number; pageSize: number; items: AdminUserItem[] }>(
    `/api/v1/admin/users?q=${encodeURIComponent(q)}&page=${page}&pageSize=20`,
  );

export interface AdminUserUsage {
  user: { id: string; name: string; email: string };
  periodStart: string;
  workspaces: Array<{
    id: string;
    name: string;
    status: string;
    role: string;
    services: Array<{
      type: string;
      resources: number;
      createdByUser: number;
      reservedStorageMiB: number;
      reservedMemoryMiB: number;
      reservedCpuMillicores: number;
    }>;
    storage: { usedBytes: string; objects: number } | null;
    actions: Array<{ action: string; count: number; lastAt: string | null }>;
    observed: Array<{ metricId: string; description: string | null; unit: string; quantity: string | null; missingSamples: number }>;
  }>;
}

export const getAdminUserUsage = (userId: string) =>
  requestAdminJson<AdminUserUsage>(`/api/v1/admin/users/${encodeURIComponent(userId)}/usage`);

export const suspendAdminUser = (userId: string, reason: string) =>
  requestAdminJson(`/api/v1/admin/users/${userId}/suspend`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });

export const restoreAdminUser = (userId: string, reason: string) =>
  requestAdminJson(`/api/v1/admin/users/${userId}/restore`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });

export const revokeAdminUserSessions = (userId: string, reason: string) =>
  requestAdminJson<{ revokedCount: number }>(`/api/v1/admin/users/${userId}/revoke-sessions`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });

export const listAdminWorkspaces = (q = '', page = 1) =>
  requestAdminJson<{ total: number; items: AdminWorkspaceItem[] }>(
    `/api/v1/admin/workspaces?q=${encodeURIComponent(q)}&page=${page}&pageSize=20`,
  );

export const suspendAdminWorkspace = (workspaceId: string, reason: string) =>
  requestAdminJson(`/api/v1/admin/workspaces/${workspaceId}/suspend`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });

export const restoreAdminWorkspace = (workspaceId: string, reason: string) =>
  requestAdminJson(`/api/v1/admin/workspaces/${workspaceId}/restore`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });

export const listAdminPlans = () => requestAdminJson<AdminPlanItem[]>('/api/v1/admin/plans');

export const assignWorkspacePlan = (workspaceId: string, planCode: string, reason: string) =>
  requestAdminJson(`/api/v1/admin/workspaces/${workspaceId}/plan`, {
    method: 'PUT',
    body: JSON.stringify({ planCode, reason }),
  });

export const createEntitlementOverride = (
  workspaceId: string,
  payload: {
    resourceType?: string;
    maxTotalResources?: number;
    maxCount?: number;
    reason: string;
  },
) =>
  requestAdminJson(`/api/v1/admin/workspaces/${workspaceId}/overrides`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const listServiceAvailability = () =>
  requestAdminJson<ServiceAvailabilityItem[]>('/api/v1/admin/service-availability');

export const updateServiceAvailability = (
  resourceType: string,
  state: ServiceAvailabilityItem['state'],
  message: string,
  reason: string,
) =>
  requestAdminJson(`/api/v1/admin/service-availability/${resourceType}`, {
    method: 'PUT',
    body: JSON.stringify({ state, message, reason }),
  });

export const getCapacityOverview = () => requestAdminJson<CapacityOverview>('/api/v1/admin/capacity');

export const updateCapacityConfig = (
  resourceType: string,
  payload: {
    maxGlobalCount: number;
    maxGlobalStorageMb: number;
    maxGlobalMemoryMb: number;
    maxGlobalCpuMillicores: number;
    reason: string;
  },
) =>
  requestAdminJson(`/api/v1/admin/capacity/${resourceType}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });

export const getServiceHealth = () => requestAdminJson<ServiceHealthResponse>('/api/v1/admin/health');

export const listAdminOperations = (params: { status?: string; resourceType?: string; page?: number }) => {
  const qs = new URLSearchParams();
  if (params.status) qs.set('status', params.status);
  if (params.resourceType) qs.set('resourceType', params.resourceType);
  qs.set('page', String(params.page ?? 1));
  return requestAdminJson<{ total: number; items: AdminOperationItem[] }>(
    `/api/v1/admin/operations?${qs.toString()}`,
  );
};

export const retryAdminOperation = (operationId: string, reason: string) =>
  requestAdminJson(`/api/v1/admin/operations/${operationId}/retry`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });

export const listAdminAuditEvents = (page = 1) =>
  requestAdminJson<{
    total: number;
    items: Array<{
      id: string;
      action: string;
      actorRole: PlatformAdminRole;
      targetType: string;
      targetId: string;
      reason: string;
      outcome: string;
      createdAt: string;
      actor: { id: string; name: string; email: string };
    }>;
  }>(`/api/v1/admin/audit?page=${page}&pageSize=25`);

export const listAdminMembers = () =>
  requestAdminJson<
    Array<{
      id: string;
      role: PlatformAdminRole;
      isActive: boolean;
      createdAt: string;
      user: { id: string; name: string; email: string; emailVerified: boolean };
    }>
  >('/api/v1/admin/roles');
