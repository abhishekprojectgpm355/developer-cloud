export interface StorageBucketItem {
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
  physicalBucket: string | null;
  accessMode: string;
  allocatedBytes: number;
  usedBytes: number;
  reservedBytes: number;
  availableBytes: number;
  objectCount: number;
  lastReconciledAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  environment?: {
    id: string;
    name: string;
    slug: string;
    project?: { id: string; name: string; slug: string };
  } | null;
  createdAt: string;
  updatedAt: string;
}

export interface StorageBucketDetail extends StorageBucketItem {
  integration: {
    bucketName: string;
    physicalBucket: string | null;
    accessMode: string;
    apiBasePath: string;
    directS3Enabled: boolean;
    directS3Status: string;
    directS3Reason: string;
    maxObjectSizeBytes: number;
    supportedOperations: string[];
  };
}

export interface StorageFolderItem {
  prefix: string;
  name: string;
}

export interface StorageObjectItem {
  id: string;
  key: string;
  name: string;
  sizeBytes: number;
  contentType: string;
  etag: string | null;
  sha256: string | null;
  customMetadata?: Record<string, string> | null;
  createdAt?: string;
  updatedAt: string;
}

export interface ListObjectsResponse {
  bucketId: string;
  prefix: string;
  folders: StorageFolderItem[];
  objects: StorageObjectItem[];
  nextCursor: string | null;
  boundedScanLimitReached?: boolean;
}

export interface StorageShareLinkItem {
  id: string;
  objectKey: string;
  label: string | null;
  expiresAt: string;
  revokedAt: string | null;
  downloadCount: number;
  lastAccessedAt: string | null;
  createdAt: string;
}

export interface StorageAnalyticsResponse {
  bucketId: string;
  allocatedBytes: number;
  usedBytes: number;
  reservedBytes: number;
  availableBytes: number;
  objectCount: number;
  lastReconciledAt: string | null;
  activeShareLinksCount: number;
  typeDistribution: Array<{ category: string; count: number; bytes: number }>;
  largestObjects: Array<{
    key: string;
    contentType: string;
    sizeBytes: number;
    updatedAt: string;
  }>;
  bandwidthNote: string;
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

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KiB', 'MiB', 'GiB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val < 10 && idx > 0 ? val.toFixed(2) : Math.round(val * 10) / 10} ${units[idx]}`;
}

export function listBuckets(workspaceId: string): Promise<StorageBucketItem[]> {
  return requestJson<StorageBucketItem[]>(
    `/api/v1/workspaces/${workspaceId}/storage/buckets`,
  );
}

export function createBucket(
  workspaceId: string,
  payload: {
    projectId: string;
    environmentId: string;
    name: string;
    slug?: string;
    storageMb: number;
    provider?: string;
  },
  idempotencyKey?: string,
) {
  return requestJson<{ resource: { id: string }; operation: { id: string } }>(
    `/api/v1/workspaces/${workspaceId}/storage/buckets`,
    {
      method: 'POST',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify(payload),
    },
  );
}

export function getBucketDetail(
  workspaceId: string,
  bucketId: string,
): Promise<StorageBucketDetail> {
  return requestJson<StorageBucketDetail>(
    `/api/v1/workspaces/${workspaceId}/storage/buckets/${bucketId}`,
  );
}

export function deleteBucket(workspaceId: string, bucketId: string) {
  return requestJson<{ resource: { id: string; status: string } }>(
    `/api/v1/workspaces/${workspaceId}/storage/buckets/${bucketId}`,
    { method: 'DELETE' },
  );
}

export function listObjects(
  workspaceId: string,
  bucketId: string,
  prefix = '',
  cursor?: string,
): Promise<ListObjectsResponse> {
  const params = new URLSearchParams();
  if (prefix) params.set('prefix', prefix);
  if (cursor) params.set('cursor', cursor);
  const qs = params.toString();
  return requestJson<ListObjectsResponse>(
    `/api/v1/workspaces/${workspaceId}/storage/buckets/${bucketId}/objects${qs ? `?${qs}` : ''}`,
  );
}

export function createFolder(workspaceId: string, bucketId: string, prefix: string) {
  return requestJson<{ id: string; key: string }>(
    `/api/v1/workspaces/${workspaceId}/storage/buckets/${bucketId}/folders`,
    {
      method: 'POST',
      body: JSON.stringify({ prefix }),
    },
  );
}

export function deleteObject(workspaceId: string, bucketId: string, key: string) {
  const params = new URLSearchParams({ key });
  return requestJson<{ deleted: boolean; key: string }>(
    `/api/v1/workspaces/${workspaceId}/storage/buckets/${bucketId}/objects?${params.toString()}`,
    { method: 'DELETE' },
  );
}

export function reconcileBucket(workspaceId: string, bucketId: string) {
  return requestJson<{ bucketId: string; usedBytes: number; objectCount: number }>(
    `/api/v1/workspaces/${workspaceId}/storage/buckets/${bucketId}/reconcile`,
    { method: 'POST' },
  );
}

export function getObjectDownloadUrl(
  workspaceId: string,
  bucketId: string,
  key: string,
): string {
  const params = new URLSearchParams({ key });
  return `/api/v1/workspaces/${workspaceId}/storage/buckets/${bucketId}/objects/download?${params.toString()}`;
}

export function uploadObjectWithProgress(
  workspaceId: string,
  bucketId: string,
  key: string,
  file: File,
  onProgress: (pct: number) => void,
  signal?: AbortSignal,
): Promise<StorageObjectItem> {
  return new Promise((resolve, reject) => {
    const params = new URLSearchParams({ key });
    const xhr = new XMLHttpRequest();
    xhr.open(
      'POST',
      `/api/v1/workspaces/${workspaceId}/storage/buckets/${bucketId}/objects/upload?${params.toString()}`,
    );
    xhr.withCredentials = true;
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('x-file-content-type', file.type || 'application/octet-stream');

    const onAbort = () => {
      xhr.abort();
    };
    if (signal) {
      if (signal.aborted) {
        reject(new Error('Upload cancelled'));
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        onProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    };

    xhr.onabort = () => {
      signal?.removeEventListener('abort', onAbort);
      reject(new Error('Upload cancelled'));
    };

    xhr.onload = () => {
      signal?.removeEventListener('abort', onAbort);
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as StorageObjectItem);
        } catch {
          reject(new Error('Invalid upload response'));
        }
      } else {
        let msg = `Upload failed (${xhr.status})`;
        try {
          const parsed = JSON.parse(xhr.responseText) as { message?: string | string[] };
          if (Array.isArray(parsed.message)) msg = parsed.message.join(', ');
          else if (parsed.message) msg = parsed.message;
        } catch {
          // ignore
        }
        reject(new Error(msg));
      }
    };

    xhr.onerror = () => {
      signal?.removeEventListener('abort', onAbort);
      reject(new Error('Network error during upload'));
    };
    xhr.send(file);
  });
}

export function listExplorerObjects(
  workspaceId: string,
  bucketId: string,
  params: {
    prefix?: string;
    search?: string;
    sortBy?: 'name' | 'size' | 'updatedAt';
    sortDir?: 'asc' | 'desc';
    cursor?: string;
    limit?: number;
  },
): Promise<ListObjectsResponse> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') qs.set(k, String(v));
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return requestJson<ListObjectsResponse>(
    `/api/v1/workspaces/${workspaceId}/storage/buckets/${bucketId}/explorer/objects${suffix}`,
  );
}

export function getObjectPreviewUrl(workspaceId: string, bucketId: string, key: string, variant?: 'thumbnail' | 'preview'): string {
  const params = new URLSearchParams({ key });
  if (variant) params.set('variant', variant);
  return `/api/v1/workspaces/${workspaceId}/storage/buckets/${bucketId}/explorer/preview?${params.toString()}`;
}

export function updateObjectMetadata(
  workspaceId: string,
  bucketId: string,
  key: string,
  customMetadata: Record<string, string>,
) {
  return requestJson<{ id: string; objectKey: string; customMetadata: Record<string, string> }>(
    `/api/v1/workspaces/${workspaceId}/storage/buckets/${bucketId}/explorer/metadata`,
    { method: 'PATCH', body: JSON.stringify({ key, customMetadata }) },
  );
}

export function copyExplorerObject(
  workspaceId: string,
  bucketId: string,
  payload: {
    sourceKey: string;
    destinationKey: string;
    destinationBucketId?: string;
    overwrite?: boolean;
  },
) {
  return requestJson<{
    operation: string;
    sourceKey: string;
    destinationKey: string;
    sourceDeleted: boolean;
  }>(`/api/v1/workspaces/${workspaceId}/storage/buckets/${bucketId}/explorer/copy`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function moveExplorerObject(
  workspaceId: string,
  bucketId: string,
  payload: {
    sourceKey: string;
    destinationKey: string;
    destinationBucketId?: string;
    overwrite?: boolean;
  },
) {
  return requestJson<{
    operation: string;
    sourceKey: string;
    destinationKey: string;
    sourceDeleted: boolean;
  }>(`/api/v1/workspaces/${workspaceId}/storage/buckets/${bucketId}/explorer/move`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteExplorerBatch(workspaceId: string, bucketId: string, keys: string[]) {
  return requestJson<{ deleted: string[]; failed: Array<{ key: string; error: string }> }>(
    `/api/v1/workspaces/${workspaceId}/storage/buckets/${bucketId}/explorer/delete-batch`,
    { method: 'POST', body: JSON.stringify({ keys, confirmDelete: true }) },
  );
}

export function getBucketAnalytics(workspaceId: string, bucketId: string) {
  return requestJson<StorageAnalyticsResponse>(
    `/api/v1/workspaces/${workspaceId}/storage/buckets/${bucketId}/explorer/analytics`,
  );
}

export function listBucketShareLinks(workspaceId: string, bucketId: string) {
  return requestJson<StorageShareLinkItem[]>(
    `/api/v1/workspaces/${workspaceId}/storage/buckets/${bucketId}/shares`,
  );
}

export function createBucketShareLink(
  workspaceId: string,
  bucketId: string,
  payload: { key: string; expiresInSeconds: number; label?: string },
) {
  return requestJson<{
    share: StorageShareLinkItem;
    shareUrl: string;
    oneTimeTokenNotice: string;
  }>(`/api/v1/workspaces/${workspaceId}/storage/buckets/${bucketId}/shares`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function revokeBucketShareLink(workspaceId: string, bucketId: string, shareId: string) {
  return requestJson<{ id: string; objectKey: string; revokedAt: string }>(
    `/api/v1/workspaces/${workspaceId}/storage/buckets/${bucketId}/shares/${encodeURIComponent(shareId)}/revoke`,
    { method: 'POST' },
  );
}
