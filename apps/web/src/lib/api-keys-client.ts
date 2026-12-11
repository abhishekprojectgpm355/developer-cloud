export interface ApiKeyScopeOption {
  scope: string;
  description: string;
}

export interface DeveloperApiKeySummary {
  id: string;
  workspaceId: string;
  projectId: string | null;
  environmentId: string | null;
  createdByUserId: string;
  name: string;
  description: string | null;
  keyPrefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateDeveloperApiKeyInput {
  name: string;
  description?: string;
  projectId?: string;
  environmentId?: string;
  scopes: string[];
  expiresInDays?: number;
}

export interface CreateDeveloperApiKeyResponse {
  apiKey: DeveloperApiKeySummary;
  rawKey: string;
  warning: string;
}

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
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { message?: string | string[] };
      if (Array.isArray(body?.message)) message = body.message.join(', ');
      else if (typeof body?.message === 'string') message = body.message;
    } catch {
      // ignore parse failure
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export function listApiKeyScopes(workspaceId: string): Promise<ApiKeyScopeOption[]> {
  return requestJson<ApiKeyScopeOption[]>(`/api/v1/workspaces/${workspaceId}/api-keys/scopes`);
}

export function listDeveloperApiKeys(workspaceId: string): Promise<DeveloperApiKeySummary[]> {
  return requestJson<DeveloperApiKeySummary[]>(`/api/v1/workspaces/${workspaceId}/api-keys`);
}

export function createDeveloperApiKey(
  workspaceId: string,
  input: CreateDeveloperApiKeyInput,
): Promise<CreateDeveloperApiKeyResponse> {
  return requestJson<CreateDeveloperApiKeyResponse>(`/api/v1/workspaces/${workspaceId}/api-keys`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function revokeDeveloperApiKey(
  workspaceId: string,
  keyId: string,
): Promise<{ revoked: boolean; id: string }> {
  return requestJson<{ revoked: boolean; id: string }>(
    `/api/v1/workspaces/${workspaceId}/api-keys/${keyId}/revoke`,
    { method: 'POST' },
  );
}
