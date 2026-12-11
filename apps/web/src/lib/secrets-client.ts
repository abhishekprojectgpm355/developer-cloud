async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    credentials: 'include',
    cache: 'no-store',
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const d = (await res.json()) as { message?: string | string[] };
      if (Array.isArray(d.message)) msg = d.message.join(', ');
      else if (d.message) msg = d.message;
    } catch {}
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

export interface SecretSummaryItem {
  id: string;
  workspaceId: string;
  projectId: string;
  environmentId: string;
  name: string;
  description: string | null;
  backend: string;
  status: 'ACTIVE' | 'REVOKED';
  currentVersion: number;
  maskedPreview: string;
  rotationIntervalDays: number | null;
  lastRotatedAt: string;
  nextRotationDueAt: string | null;
  rotationDue: boolean;
  versionCount: number;
  bindingCount: number;
  environment?: { id: string; name: string; slug: string; project?: { id: string; name: string } } | null;
  createdAt: string;
  updatedAt: string;
}

export interface SecretDetailItem extends SecretSummaryItem {
  versions: Array<{
    id: string;
    version: number;
    keyVersion: string;
    checksumSha256: string;
    createdByUserId: string | null;
    createdAt: string;
  }>;
  bindings: Array<{
    id: string;
    targetType: string;
    targetId: string;
    envVarName: string;
    pinnedVersion: number | null;
    appliedVersion: number | null;
    redeployRequired: boolean;
    createdAt: string;
  }>;
  accessLogs: Array<{
    id: string;
    actorType: string;
    actorId: string;
    action: string;
    version: number | null;
    createdAt: string;
  }>;
}

export const listSecrets = (wsId: string, projectId?: string, environmentId?: string) => {
  const qs = new URLSearchParams();
  if (projectId) qs.set('projectId', projectId);
  if (environmentId) qs.set('environmentId', environmentId);
  const q = qs.toString();
  return requestJson<{ backend: string; keyVersion: string; items: SecretSummaryItem[] }>(
    `/api/v1/workspaces/${wsId}/secrets${q ? `?${q}` : ''}`,
  );
};

export const createSecret = (
  wsId: string,
  body: {
    projectId: string;
    environmentId: string;
    name: string;
    value: string;
    description?: string;
    rotationIntervalDays?: number;
  },
) =>
  requestJson<SecretSummaryItem>(`/api/v1/workspaces/${wsId}/secrets`, {
    method: 'POST',
    body: JSON.stringify(body),
  });

export const getSecretDetail = (wsId: string, secretId: string) =>
  requestJson<SecretDetailItem>(`/api/v1/workspaces/${wsId}/secrets/${secretId}`);

export const updateSecret = (
  wsId: string,
  secretId: string,
  body: { value?: string; description?: string; rotationIntervalDays?: number | null },
) =>
  requestJson<SecretDetailItem>(`/api/v1/workspaces/${wsId}/secrets/${secretId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });

export const retrieveSecretValue = (wsId: string, secretId: string, version?: number) =>
  requestJson<{ secretId: string; name: string; version: number; value: string }>(
    `/api/v1/workspaces/${wsId}/secrets/${secretId}/retrieve`,
    { method: 'POST', body: JSON.stringify(version !== undefined ? { version } : {}) },
  );

export const restoreSecretVersion = (wsId: string, secretId: string, version: number) =>
  requestJson<SecretDetailItem>(
    `/api/v1/workspaces/${wsId}/secrets/${secretId}/versions/${version}/restore`,
    { method: 'POST', body: '{}' },
  );

export const bindSecretToTarget = (
  wsId: string,
  secretId: string,
  body: { targetType: 'CONTAINER_APP' | 'APPLICATION'; targetId: string; envVarName: string; pinnedVersion?: number },
) =>
  requestJson(`/api/v1/workspaces/${wsId}/secrets/${secretId}/bindings`, {
    method: 'POST',
    body: JSON.stringify(body),
  });

export const revokeSecret = (wsId: string, secretId: string) =>
  requestJson<SecretDetailItem>(`/api/v1/workspaces/${wsId}/secrets/${secretId}/revoke`, {
    method: 'POST',
    body: '{}',
  });

export const deleteSecret = (wsId: string, secretId: string, confirmName: string) =>
  requestJson(`/api/v1/workspaces/${wsId}/secrets/${secretId}`, {
    method: 'DELETE',
    body: JSON.stringify({ confirmName }),
  });
