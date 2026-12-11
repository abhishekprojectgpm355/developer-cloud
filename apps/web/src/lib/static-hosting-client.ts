export interface SiteDomainItem {
  id: string;
  hostname: string;
  isPrimary: boolean;
  isCustom: boolean;
  status: 'PENDING_VERIFICATION' | 'VERIFIED' | 'ACTIVE' | 'FAILED';
  verificationTxtName: string | null;
  verificationTxtValue: string | null;
  verifiedAt: string | null;
}

export interface SiteDeploymentItem {
  id: string;
  versionNumber: number;
  status: 'UPLOADED' | 'VALIDATING' | 'READY' | 'ACTIVE' | 'SUPERSEDED' | 'INACTIVE' | 'FAILED';
  compressedBytes: number;
  extractedBytes: number;
  fileCount: number;
  artifactSha256: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  publishedAt: string | null;
  createdAt: string;
  previewEnabled?: boolean;
  previewHostname?: string | null;
  previewExpiresAt?: string | null;
  previewUrl?: string | null;
}

export interface StaticHostingStructuredConfig {
  indexDocument: string;
  redirects: Array<{ from: string; to: string; status: 301 | 302 }>;
  responseHeadersPreset: 'STANDARD' | 'STRICT_SECURITY' | 'CORS_PUBLIC';
  cacheControlPreset: 'BALANCED' | 'NO_CACHE' | 'IMMUTABLE_ASSETS';
}

export interface StaticSiteItem {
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
  spaMode: boolean;
  config?: StaticHostingStructuredConfig;
  activeDeploymentId: string | null;
  retainedBytes: number;
  maxRetainedDeployments: number;
  domains: SiteDomainItem[];
  deployments: SiteDeploymentItem[];
  hostingEndpoints: {
    baseDomain: string;
    httpPort: number;
    httpsPort: number;
    dnsPort: number;
    httpUrl: string | null;
    httpsUrl: string | null;
    httpsMode: string;
    httpsNotice: string;
  };
  environment?: {
    id: string;
    name: string;
    slug: string;
    project?: { id: string; name: string; slug: string };
  } | null;
  operations?: Array<{
    id: string;
    type: string;
    status: string;
    errorMessage: string | null;
    createdAt: string;
  }>;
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
      // ignore parse errors
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export function listStaticSites(workspaceId: string): Promise<StaticSiteItem[]> {
  return requestJson<StaticSiteItem[]>(`/api/v1/workspaces/${workspaceId}/static-sites`);
}

export function getStaticSite(workspaceId: string, siteId: string): Promise<StaticSiteItem> {
  return requestJson<StaticSiteItem>(`/api/v1/workspaces/${workspaceId}/static-sites/${siteId}`);
}

export function createStaticSite(
  workspaceId: string,
  payload: {
    projectId: string;
    environmentId: string;
    name: string;
    subdomain?: string;
  },
  idempotencyKey?: string,
): Promise<StaticSiteItem> {
  return requestJson<StaticSiteItem>(`/api/v1/workspaces/${workspaceId}/static-sites`, {
    method: 'POST',
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
    body: JSON.stringify(payload),
  });
}

export function updateStaticSite(
  workspaceId: string,
  siteId: string,
  payload: { spaMode: boolean },
): Promise<StaticSiteItem> {
  return requestJson<StaticSiteItem>(`/api/v1/workspaces/${workspaceId}/static-sites/${siteId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function deleteStaticSite(
  workspaceId: string,
  siteId: string,
  confirmName: string,
  idempotencyKey?: string,
): Promise<{ status: string; operationId: string }> {
  return requestJson<{ status: string; operationId: string }>(
    `/api/v1/workspaces/${workspaceId}/static-sites/${siteId}`,
    {
      method: 'DELETE',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify({ confirmName }),
    },
  );
}

export function listSiteDeployments(
  workspaceId: string,
  siteId: string,
): Promise<SiteDeploymentItem[]> {
  return requestJson<SiteDeploymentItem[]>(
    `/api/v1/workspaces/${workspaceId}/static-sites/${siteId}/deployments`,
  );
}

export function uploadSiteDeploymentZip(
  workspaceId: string,
  siteId: string,
  file: File,
  onProgress?: (percent: number) => void,
): Promise<{ deployment: SiteDeploymentItem }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(
      'POST',
      `/api/v1/workspaces/${workspaceId}/static-sites/${siteId}/deployments/upload`,
      true,
    );
    xhr.withCredentials = true;
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}') as SiteDeploymentItem & {
          message?: string | string[];
        };
        if (xhr.status >= 200 && xhr.status < 300 && parsed.id) {
          resolve({ deployment: parsed });
        } else {
          const msg = Array.isArray(parsed.message)
            ? parsed.message.join(', ')
            : parsed.message || `Upload failed (${xhr.status})`;
          reject(new Error(msg));
        }
      } catch {
        reject(new Error(`Upload failed (${xhr.status})`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during ZIP upload'));
    xhr.send(file);
  });
}

export function activateSiteDeployment(
  workspaceId: string,
  siteId: string,
  deploymentId: string,
): Promise<StaticSiteItem> {
  return requestJson<StaticSiteItem>(
    `/api/v1/workspaces/${workspaceId}/static-sites/${siteId}/deployments/${deploymentId}/activate`,
    { method: 'POST' },
  );
}

export function deleteSiteDeployment(
  workspaceId: string,
  siteId: string,
  deploymentId: string,
): Promise<{ deleted: boolean; retainedBytes: number }> {
  return requestJson<{ deleted: boolean; retainedBytes: number }>(
    `/api/v1/workspaces/${workspaceId}/static-sites/${siteId}/deployments/${deploymentId}`,
    { method: 'DELETE' },
  );
}

export function requestCustomDomain(
  workspaceId: string,
  siteId: string,
  hostname: string,
): Promise<SiteDomainItem> {
  return requestJson<SiteDomainItem>(
    `/api/v1/workspaces/${workspaceId}/static-sites/${siteId}/domains`,
    {
      method: 'POST',
      body: JSON.stringify({ hostname }),
    },
  );
}

export function verifyCustomDomain(
  workspaceId: string,
  siteId: string,
  domainId: string,
): Promise<SiteDomainItem> {
  return requestJson<SiteDomainItem>(
    `/api/v1/workspaces/${workspaceId}/static-sites/${siteId}/domains/${domainId}/verify`,
    { method: 'POST' },
  );
}

export function removeCustomDomain(
  workspaceId: string,
  siteId: string,
  domainId: string,
): Promise<{ removed: boolean }> {
  return requestJson<{ removed: boolean }>(
    `/api/v1/workspaces/${workspaceId}/static-sites/${siteId}/domains/${domainId}`,
    { method: 'DELETE' },
  );
}

export function updateStaticSiteConfig(
  workspaceId: string,
  siteId: string,
  payload: { spaMode?: boolean; config?: StaticHostingStructuredConfig },
): Promise<{ id: string; spaMode: boolean; config: StaticHostingStructuredConfig }> {
  return requestJson(
    `/api/v1/workspaces/${workspaceId}/static-sites/${siteId}`,
    { method: 'PATCH', body: JSON.stringify(payload) },
  );
}

export function setPrimarySiteDomain(
  workspaceId: string,
  siteId: string,
  domainId: string,
): Promise<{ id: string; hostname: string; isPrimary: boolean }> {
  return requestJson(
    `/api/v1/workspaces/${workspaceId}/static-sites/${siteId}/domains/${domainId}/primary`,
    { method: 'POST', body: '{}' },
  );
}

export function enableSitePreview(
  workspaceId: string,
  siteId: string,
  deploymentId: string,
): Promise<{
  deploymentId: string;
  previewEnabled: boolean;
  previewHostname: string;
  previewUrl: string;
  previewExpiresAt: string;
  publicAccessNotice: string;
}> {
  return requestJson(
    `/api/v1/workspaces/${workspaceId}/static-sites/${siteId}/deployments/${deploymentId}/preview`,
    { method: 'POST', body: '{}' },
  );
}

export function disableSitePreview(
  workspaceId: string,
  siteId: string,
  deploymentId: string,
): Promise<{ deploymentId: string; previewEnabled: boolean }> {
  return requestJson(
    `/api/v1/workspaces/${workspaceId}/static-sites/${siteId}/deployments/${deploymentId}/preview`,
    { method: 'DELETE' },
  );
}

export function listSiteDeploymentFiles(
  workspaceId: string,
  siteId: string,
  deploymentId: string,
): Promise<{ deploymentId: string; files: Array<{ path: string; sizeBytes: number }> }> {
  return requestJson(
    `/api/v1/workspaces/${workspaceId}/static-sites/${siteId}/deployments/${deploymentId}/files`,
  );
}

export function getSiteBackendRoutes(
  workspaceId: string,
  siteId: string,
): Promise<{
  siteId: string;
  resourceId: string;
  backendRoutes: {
    targetContainerAppId: string;
    targetResourceId?: string;
    targetHostname: string;
    pathPrefixes: string[];
    updatedAt?: string;
  } | null;
}> {
  return requestJson(`/api/v1/workspaces/${workspaceId}/static-sites/${siteId}/backend-routes`);
}

export function setSiteBackendRoutes(
  workspaceId: string,
  siteId: string,
  payload: { targetContainerAppId: string; pathPrefixes: string[] },
): Promise<{
  siteId: string;
  resourceId: string;
  targetContainerAppId: string;
  targetHostname: string;
  pathPrefixes: string[];
}> {
  return requestJson(`/api/v1/workspaces/${workspaceId}/static-sites/${siteId}/backend-routes`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function clearSiteBackendRoutes(
  workspaceId: string,
  siteId: string,
): Promise<{ siteId: string; resourceId: string; cleared: boolean }> {
  return requestJson(`/api/v1/workspaces/${workspaceId}/static-sites/${siteId}/backend-routes`, {
    method: 'DELETE',
  });
}
