export interface ApprovedContainerImageItem {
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

export interface ContainerDeploymentItem {
  id: string;
  versionNumber: number;
  status:
    | 'QUEUED'
    | 'BUILDING'
    | 'PULLING'
    | 'DEPLOYING'
    | 'STARTING'
    | 'HEALTH_CHECKING'
    | 'READY'
    | 'FAILED'
    | 'STOPPED'
    | 'SUPERSEDED';
  approvedImageKey: string;
  imageReference: string;
  imageDigest: string;
  containerPort: number;
  healthCheckPath: string;
  containerName: string | null;
  configVersion?: number;
  buildId?: string | null;
  gitCommitSha?: string | null;
  gitBranch?: string | null;
  gitCommitMessage?: string | null;
  rollbackFromDeploymentId?: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  startedAt: string | null;
  readyAt: string | null;
  stoppedAt: string | null;
  createdAt: string;
}

export interface ContainerEnvVarItem {
  id: string;
  key: string;
  isSecret: boolean;
  isRequired?: boolean;
  secretId?: string | null;
  value: string;
  updatedAt: string;
}

export interface ContainerVolumeItem {
  id: string;
  name: string;
  mountPath: string;
  sizeMb: number;
  usageBytes: number;
  status: 'AVAILABLE' | 'ATTACHED' | 'DELETING' | 'DELETED';
  createdAt: string;
  quotaEnforcementNotice?: string;
}

export interface ContainerObservationItem {
  id: string;
  runtimeState: 'STOPPED' | 'STARTING' | 'RUNNING' | 'FAILED' | 'REMOVED';
  healthStatus: 'UNKNOWN' | 'STARTING' | 'HEALTHY' | 'DEGRADED' | 'STALLED' | 'UNHEALTHY' | 'STOPPED' | 'FAILED' | 'RECOVERING';
  cpuPercent: number;
  memoryUsageBytes: number;
  memoryLimitBytes: number;
  pidsCurrent: number;
  restartCount: number;
  observedAt: string;
}

export interface ContainerRecoveryEventItem {
  id: string;
  eventType: string;
  previousState: string;
  targetState: string;
  containerName: string | null;
  status: string;
  message: string;
  createdAt: string;
}

export interface ContainerServiceBindingItem {
  id: string;
  resourceId: string;
  resourceType: string;
  envVarPrefix: string;
  status: string;
  createdAt: string;
}

export interface ContainerAppItem {
  id: string;
  resourceId: string;
  workspaceId: string;
  projectId: string;
  environmentId: string;
  name: string;
  slug: string;
  provider: string;
  isSimulation: boolean;
  status: 'PROVISIONING' | 'READY' | 'FAILED' | 'DELETING' | 'DELETED' | 'DELETION_FAILED';
  subdomainLabel: string;
  defaultHostname: string;
  workloadType?: 'WEB_SERVICE' | 'BACKGROUND_WORKER';
  approvedImageKey: string;
  imageReference: string;
  imageDigest: string;
  containerPort: number;
  healthCheckPath: string;
  healthCheck?: {
    path: string;
    port: number;
    intervalSeconds: number;
    timeoutSeconds: number;
    retries: number;
    startPeriodSeconds: number;
    startupTimeoutSeconds?: number;
  };
  configVersion?: number;
  runtimeState: 'STOPPED' | 'STARTING' | 'RUNNING' | 'FAILED' | 'REMOVED';
  healthStatus: 'UNKNOWN' | 'STARTING' | 'HEALTHY' | 'DEGRADED' | 'STALLED' | 'UNHEALTHY' | 'STOPPED' | 'FAILED' | 'RECOVERING';
  activeDeploymentId: string | null;
  activeContainerId: string | null;
  activeContainerName: string | null;
  limits: {
    cpuMillicores: number;
    memoryMb: number;
    pids: number;
    tmpfsMb: number;
    maxRetainedDeployments: number;
  };
  domains: Array<{
    id: string;
    hostname: string;
    isPrimary: boolean;
    isCustom?: boolean;
    verificationToken?: string | null;
    verificationMethod?: string;
    verifiedAt?: string | null;
    certificateStatus?: string;
    certificateIssuer?: string | null;
    certificateExpiresAt?: string | null;
    status: string;
  }>;
  volumes?: ContainerVolumeItem[];
  deployments: ContainerDeploymentItem[];
  recoveryEvents?: ContainerRecoveryEventItem[];
  serviceBindings?: ContainerServiceBindingItem[];
  gitConfig?: {
    repositoryId: string | null;
    branch: string | null;
    sourceDir: string;
    dockerfilePath: string;
    autoDeployEnabled: boolean;
    trustedSourceApproved: boolean;
    trustedApprovedCommitSha: string | null;
    hasWebhookSecret: boolean;
  };
  envVars: ContainerEnvVarItem[];
  observations: ContainerObservationItem[];
  hostingEndpoints: {
    baseDomain: string;
    httpPort: number;
    httpsPort: number;
    dnsPort: number;
    httpUrl: string | null;
    httpsUrl: string | null;
    httpsNotice: string;
  };
  environment?: {
    id: string;
    name: string;
    slug: string;
    project?: { id: string; name: string; slug: string };
  } | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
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
    } catch {
      // ignore
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export function listApprovedImages(workspaceId: string): Promise<ApprovedContainerImageItem[]> {
  return requestJson<ApprovedContainerImageItem[]>(
    `/api/v1/workspaces/${workspaceId}/container-apps/images`,
  );
}

export function listContainerApps(workspaceId: string): Promise<ContainerAppItem[]> {
  return requestJson<ContainerAppItem[]>(`/api/v1/workspaces/${workspaceId}/container-apps`);
}

export function getContainerApp(workspaceId: string, appId: string): Promise<ContainerAppItem> {
  return requestJson<ContainerAppItem>(
    `/api/v1/workspaces/${workspaceId}/container-apps/${appId}`,
  );
}

export function createContainerApp(
  workspaceId: string,
  payload: {
    projectId: string;
    environmentId: string;
    name: string;
    subdomain?: string;
    workloadType?: 'WEB_SERVICE' | 'BACKGROUND_WORKER';
    approvedImageKey: string;
    containerPort?: number;
    healthCheckPath?: string;
  },
  idempotencyKey?: string,
) {
  return requestJson<Record<string, unknown>>(
    `/api/v1/workspaces/${workspaceId}/container-apps`,
    {
      method: 'POST',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify(payload),
    },
  );
}

export function deployContainerVersion(
  workspaceId: string,
  appId: string,
  payload: {
    approvedImageKey?: string;
    buildId?: string;
    containerPort?: number;
    healthCheckPath?: string;
  },
): Promise<ContainerAppItem> {
  return requestJson<ContainerAppItem>(
    `/api/v1/workspaces/${workspaceId}/container-apps/${appId}/deployments`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export function activateContainerDeployment(
  workspaceId: string,
  appId: string,
  deploymentId: string,
): Promise<ContainerAppItem> {
  return requestJson<ContainerAppItem>(
    `/api/v1/workspaces/${workspaceId}/container-apps/${appId}/deployments/${deploymentId}/activate`,
    { method: 'POST' },
  );
}

export function startContainerApp(workspaceId: string, appId: string): Promise<ContainerAppItem> {
  return requestJson<ContainerAppItem>(
    `/api/v1/workspaces/${workspaceId}/container-apps/${appId}/start`,
    { method: 'POST' },
  );
}

export function stopContainerApp(workspaceId: string, appId: string): Promise<ContainerAppItem> {
  return requestJson<ContainerAppItem>(
    `/api/v1/workspaces/${workspaceId}/container-apps/${appId}/stop`,
    { method: 'POST' },
  );
}

export function restartContainerApp(workspaceId: string, appId: string): Promise<ContainerAppItem> {
  return requestJson<ContainerAppItem>(
    `/api/v1/workspaces/${workspaceId}/container-apps/${appId}/restart`,
    { method: 'POST' },
  );
}

export function getContainerLogs(
  workspaceId: string,
  appId: string,
  tail = 100,
  search?: string,
): Promise<{
  lines: string[];
  redacted?: boolean;
  truncated?: boolean;
  retrievedAt?: string;
  notice?: string;
}> {
  const qs = new URLSearchParams({ tail: String(tail) });
  if (search && search.trim()) qs.set('search', search.trim());
  return requestJson(
    `/api/v1/workspaces/${workspaceId}/container-apps/${appId}/logs?${qs.toString()}`,
  );
}

export function getContainerStats(
  workspaceId: string,
  appId: string,
): Promise<{
  available?: boolean;
  unavailableReason?: string | null;
  observedAt?: string;
  uptimeSeconds?: number | null;
  restartCount?: number;
  limits?: { cpuMillicores: number; memoryMb: number };
  stats: {
    containerName: string;
    cpuPercent: number;
    memoryUsageBytes: number;
    memoryLimitBytes: number;
    pidsCurrent: number;
  };
  runtimeState?: string;
  healthStatus?: string;
  observations: ContainerObservationItem[];
}> {
  return requestJson(
    `/api/v1/workspaces/${workspaceId}/container-apps/${appId}/stats`,
  );
}

export function updateContainerHealthConfig(
  workspaceId: string,
  appId: string,
  payload: {
    containerPort: number;
    healthCheckPath: string;
    healthIntervalSeconds: number;
    healthTimeoutSeconds: number;
    healthRetries: number;
    healthStartPeriodSeconds: number;
    startupTimeoutSeconds?: number;
    cpuMillicoresLimit?: number;
    memoryMbLimit?: number;
  },
): Promise<ContainerAppItem> {
  return requestJson<ContainerAppItem>(
    `/api/v1/workspaces/${workspaceId}/container-apps/${appId}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  );
}

export function bulkImportContainerEnvVars(
  workspaceId: string,
  appId: string,
  rawText: string,
  isSecret: boolean,
): Promise<ContainerAppItem> {
  return requestJson<ContainerAppItem>(
    `/api/v1/workspaces/${workspaceId}/container-apps/${appId}/env/bulk`,
    {
      method: 'POST',
      body: JSON.stringify({ rawText, isSecret }),
    },
  );
}

export function setContainerEnvVars(
  workspaceId: string,
  appId: string,
  variables: Array<{
    key: string;
    value?: string;
    isSecret: boolean;
    isRequired?: boolean;
    secretId?: string | null;
  }>,
): Promise<ContainerAppItem> {
  return requestJson<ContainerAppItem>(
    `/api/v1/workspaces/${workspaceId}/container-apps/${appId}/env`,
    {
      method: 'PUT',
      body: JSON.stringify({ variables }),
    },
  );
}

export function deleteContainerEnvVar(
  workspaceId: string,
  appId: string,
  key: string,
): Promise<{ deleted: boolean }> {
  return requestJson<{ deleted: boolean }>(
    `/api/v1/workspaces/${workspaceId}/container-apps/${appId}/env/${encodeURIComponent(key)}`,
    { method: 'DELETE' },
  );
}

export function listContainerVolumes(
  workspaceId: string,
  appId: string,
): Promise<ContainerVolumeItem[]> {
  return requestJson<ContainerVolumeItem[]>(
    `/api/v1/workspaces/${workspaceId}/container-apps/${appId}/volumes`,
  );
}

export function createContainerVolume(
  workspaceId: string,
  appId: string,
  payload: { name: string; mountPath: string; sizeMb: number },
): Promise<ContainerVolumeItem> {
  return requestJson<ContainerVolumeItem>(
    `/api/v1/workspaces/${workspaceId}/container-apps/${appId}/volumes`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

export function attachContainerVolume(
  workspaceId: string,
  appId: string,
  volumeId: string,
  mountPath?: string,
): Promise<{ attached: boolean; mountPath: string; redeployRequired: boolean }> {
  return requestJson(
    `/api/v1/workspaces/${workspaceId}/container-apps/${appId}/volumes/${volumeId}/attach`,
    { method: 'POST', body: JSON.stringify({ mountPath }) },
  );
}

export function detachContainerVolume(
  workspaceId: string,
  appId: string,
  volumeId: string,
): Promise<{ detached: boolean; redeployRequired: boolean }> {
  return requestJson(
    `/api/v1/workspaces/${workspaceId}/container-apps/${appId}/volumes/${volumeId}/detach`,
    { method: 'POST' },
  );
}

export function deleteContainerVolume(
  workspaceId: string,
  appId: string,
  volumeId: string,
  confirmName: string,
): Promise<{ deleted: boolean }> {
  return requestJson(
    `/api/v1/workspaces/${workspaceId}/container-apps/${appId}/volumes/${volumeId}`,
    { method: 'DELETE', body: JSON.stringify({ confirmName }) },
  );
}

export function addCustomDomain(
  workspaceId: string,
  appId: string,
  hostname: string,
): Promise<{
  id: string;
  hostname: string;
  verificationToken: string;
  txtRecordName: string;
  txtRecordValue: string;
}> {
  return requestJson(
    `/api/v1/workspaces/${workspaceId}/container-apps/${appId}/domains`,
    { method: 'POST', body: JSON.stringify({ hostname }) },
  );
}

export function verifyCustomDomain(
  workspaceId: string,
  appId: string,
  domainId: string,
  token: string,
): Promise<{ id: string; status: string; verifiedAt: string }> {
  return requestJson(
    `/api/v1/workspaces/${workspaceId}/container-apps/${appId}/domains/${domainId}/verify`,
    { method: 'POST', body: JSON.stringify({ token }) },
  );
}

export function removeCustomDomain(
  workspaceId: string,
  appId: string,
  domainId: string,
): Promise<{ deleted: boolean }> {
  return requestJson(
    `/api/v1/workspaces/${workspaceId}/container-apps/${appId}/domains/${domainId}`,
    { method: 'DELETE' },
  );
}

export function renewDomainCertificate(
  workspaceId: string,
  appId: string,
  domainId: string,
): Promise<{ id: string; certificateStatus: string; certificateExpiresAt?: string | null }> {
  return requestJson(
    `/api/v1/workspaces/${workspaceId}/container-apps/${appId}/domains/${domainId}/renew-cert`,
    { method: 'POST' },
  );
}

export function bindContainerService(
  workspaceId: string,
  appId: string,
  payload: { resourceId: string; envVarPrefix?: string },
): Promise<ContainerServiceBindingItem & { redeployRequired?: boolean }> {
  return requestJson(
    `/api/v1/workspaces/${workspaceId}/container-apps/${appId}/service-bindings`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

export function unbindContainerService(
  workspaceId: string,
  appId: string,
  bindingId: string,
): Promise<{ deleted: boolean }> {
  return requestJson(
    `/api/v1/workspaces/${workspaceId}/container-apps/${appId}/service-bindings/${bindingId}`,
    { method: 'DELETE' },
  );
}

export function connectContainerGit(
  workspaceId: string,
  appId: string,
  payload: {
    repositoryId: string;
    branch?: string;
    sourceDir?: string;
    dockerfilePath?: string;
    autoDeployEnabled?: boolean;
    rotateWebhookSecret?: boolean;
  },
): Promise<ContainerAppItem & { webhookSecret?: string }> {
  return requestJson(
    `/api/v1/workspaces/${workspaceId}/container-apps/${appId}/git/connect`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

export function deployContainerFromGit(
  workspaceId: string,
  appId: string,
  payload?: { branch?: string; commitSha?: string },
): Promise<ContainerAppItem> {
  return requestJson<ContainerAppItem>(
    `/api/v1/workspaces/${workspaceId}/container-apps/${appId}/git/deploy`,
    { method: 'POST', body: JSON.stringify(payload ?? {}) },
  );
}

export function deleteContainerApp(
  workspaceId: string,
  appId: string,
  confirmName: string,
  idempotencyKey?: string,
): Promise<{ status: string; operationId: string }> {
  return requestJson<{ status: string; operationId: string }>(
    `/api/v1/workspaces/${workspaceId}/container-apps/${appId}`,
    {
      method: 'DELETE',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify({ confirmName }),
    },
  );
}
