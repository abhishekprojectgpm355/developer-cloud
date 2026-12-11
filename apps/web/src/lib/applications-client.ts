export interface ApplicationTemplateItem {
  id: string;
  slug: string;
  version: string;
  name: string;
  description: string;
  stack: string;
  backendHostingMode: 'NONE' | 'LOCAL_ONLY' | 'TRUSTED_CONTAINER_ONLY';
  frontendDeploySupported: boolean;
  resourceSlots: Array<{
    slotKey: string;
    label: string;
    resourceType: string;
    required: boolean;
    defaultSpec?: Record<string, unknown>;
  }>;
  limitations: string[];
  pinnedDependencies: Record<string, string>;
}

export interface ApplicationResourceBindingItem {
  id: string;
  slotKey: string;
  resourceType: string;
  bindingMode: 'CREATE_NEW' | 'ATTACH_EXISTING';
  resourceId: string | null;
  createdByApp: boolean;
  status: string;
  lastError: string | null;
  resource?: {
    id: string;
    name: string;
    type: string;
    status: string;
    provider: string;
    database?: {
      id: string;
      host: string;
      port: number;
      physicalDatabase: string | null;
      loginRole: string | null;
    } | null;
    storage?: {
      id: string;
      physicalBucket: string;
      usedBytes: number;
      allocatedBytes: number;
    } | null;
    auth?: {
      id: string;
      realmName: string;
      issuerUrl: string;
      clients: Array<{ clientId: string; clientType: string }>;
    } | null;
    staticSite?: {
      id: string;
      subdomain: string | null;
      primaryUrl: string | null;
      activeDeploymentId: string | null;
    } | null;
    containerApp?: {
      id: string;
      subdomain: string | null;
      primaryUrl: string | null;
    } | null;
  } | null;
}

export interface ApplicationItem {
  id: string;
  workspaceId: string;
  projectId: string;
  environmentId: string;
  name: string;
  slug: string;
  status: 'DRAFT' | 'PROVISIONING' | 'READY' | 'PARTIAL_FAILURE' | 'FAILED' | 'ARCHIVED';
  createdAt: string;
  updatedAt: string;
  templateVersion: {
    id: string;
    templateSlug: string;
    version: string;
    name: string;
    description: string;
  };
  bindings: ApplicationResourceBindingItem[];
  runs: Array<{
    id: string;
    status: string;
    startedAt: string;
    finishedAt: string | null;
    steps?: Array<{
      id: string;
      stepOrder: number;
      stepKey: string;
      resourceType: string | null;
      status: string;
      attemptCount: number;
      errorMessage: string | null;
    }>;
  }>;
  definition?: ApplicationTemplateItem | null;
  activity?: Array<{
    id: string;
    action: string;
    createdAt: string;
    metadata?: Record<string, unknown> | null;
  }>;
}

export interface ApplicationPreflightResponse {
  templateSlug: string;
  templateVersion: string;
  canProceed: boolean;
  workspaceLimits: {
    activeResourceCount: number;
    maxTotalResources: number;
    newResourcesRequested: number;
  };
  clusterNotes: {
    postgresReservedRamMb: number;
    containerReservedRamMb: number;
  };
  slotChecks: Array<{
    slotKey: string;
    label: string;
    resourceType: string;
    required: boolean;
    mode: 'CREATE_NEW' | 'ATTACH_EXISTING' | 'EXCLUDED';
    eligible: boolean;
    reason: string | null;
  }>;
  eligibleExistingResources: Array<{
    id: string;
    name: string;
    slug: string;
    type: string;
    provider: string;
  }>;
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
      if (Array.isArray(data.message)) message = data.message.join(', ');
      else if (data.message) message = data.message;
    } catch {}
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export function listApplicationTemplates() {
  return requestJson<ApplicationTemplateItem[]>('/api/v1/application-templates');
}

export function listApplications(workspaceId: string) {
  return requestJson<ApplicationItem[]>(`/api/v1/workspaces/${workspaceId}/applications`);
}

export function getApplicationDetail(workspaceId: string, appId: string) {
  return requestJson<ApplicationItem>(`/api/v1/workspaces/${workspaceId}/applications/${appId}`);
}

export function preflightApplication(
  workspaceId: string,
  payload: {
    templateSlug: string;
    projectId: string;
    environmentId: string;
    slots?: Array<{
      slotKey: string;
      bindingMode: 'CREATE_NEW' | 'ATTACH_EXISTING';
      existingResourceId?: string;
      excluded?: boolean;
    }>;
  },
) {
  return requestJson<ApplicationPreflightResponse>(
    `/api/v1/workspaces/${workspaceId}/applications/preflight`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

export function createApplication(
  workspaceId: string,
  payload: {
    templateSlug: string;
    projectId: string;
    environmentId: string;
    name: string;
    slug?: string;
    slots?: Array<{
      slotKey: string;
      bindingMode: 'CREATE_NEW' | 'ATTACH_EXISTING';
      existingResourceId?: string;
      excluded?: boolean;
    }>;
    confirmProvisioning: boolean;
  },
  idempotencyKey?: string,
) {
  return requestJson<ApplicationItem>(`/api/v1/workspaces/${workspaceId}/applications`, {
    method: 'POST',
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
    body: JSON.stringify(payload),
  });
}

export function retryApplicationProvisioning(workspaceId: string, appId: string) {
  return requestJson<ApplicationItem>(
    `/api/v1/workspaces/${workspaceId}/applications/${appId}/retry`,
    { method: 'POST', body: '{}' },
  );
}

export function deployApplicationStaticFrontend(workspaceId: string, appId: string) {
  return requestJson<Record<string, unknown>>(
    `/api/v1/workspaces/${workspaceId}/applications/${appId}/deploy-static`,
    { method: 'POST', body: '{}' },
  );
}

export function archiveApplication(workspaceId: string, appId: string) {
  return requestJson<ApplicationItem>(
    `/api/v1/workspaces/${workspaceId}/applications/${appId}/archive`,
    { method: 'POST', body: '{}' },
  );
}

export function cleanupApplicationResources(
  workspaceId: string,
  appId: string,
  confirmName: string,
) {
  return requestJson<{ deletedResourceIds: string[]; preservedExistingIds: string[] }>(
    `/api/v1/workspaces/${workspaceId}/applications/${appId}/cleanup`,
    { method: 'POST', body: JSON.stringify({ confirmCleanup: true, confirmName }) },
  );
}

export function getApplicationStarterUrl(workspaceId: string, appId: string): string {
  return `/api/v1/workspaces/${workspaceId}/applications/${appId}/starter.zip`;
}
