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

export interface CacheInstanceItem {
  id: string;
  resourceId: string;
  workspaceId: string;
  name: string;
  slug: string;
  status: string;
  maxKeys: number;
  maxMemoryBytes: number;
  defaultTtlSeconds: number;
  evictionPolicy: string;
  keyCount: number;
  usedBytes: number;
  hitCount: number;
  missCount: number;
  opCount: number;
  expiredCount: number;
  evictedCount: number;
  dataPlaneNote: string;
  environment?: { id: string; name: string; project?: { id: string; name: string } } | null;
  createdAt: string;
}

export interface CacheKeySummary {
  id: string;
  key: string;
  valueType: string;
  sizeBytes: number;
  ttlSeconds: number | null;
  expiresAt: string | null;
  updatedAt: string;
}

export interface MessageQueueItem {
  id: string;
  resourceId: string;
  workspaceId: string;
  name: string;
  slug: string;
  status: string;
  isPaused: boolean;
  maxDepth: number;
  maxPayloadBytes: number;
  defaultMaxAttempts: number;
  defaultBackoffMs: number;
  defaultLeaseSeconds: number;
  retentionHours: number;
  counts: {
    waiting: number;
    delayed: number;
    active: number;
    completed: number;
    failed: number;
    cancelled: number;
  };
  deliveryModel: string;
  environment?: { id: string; name: string; project?: { id: string; name: string } } | null;
  createdAt: string;
}

export interface QueueJobItem {
  id: string;
  name: string;
  status: string;
  priority: number;
  attempts: number;
  maxAttempts: number;
  payloadBytes: number;
  payloadJson?: unknown;
  availableAt: string;
  leaseOwner: string | null;
  leaseToken?: string | null;
  leaseExpiresAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  failedAt: string | null;
  durationMs: number | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface ScheduledJobItem {
  id: string;
  resourceId: string;
  workspaceId: string;
  name: string;
  slug: string;
  status: string;
  cronExpression: string;
  timezone: string;
  enabled: boolean;
  targetType: string;
  targetQueueId: string | null;
  targetJobName: string;
  targetPayloadJson?: unknown;
  overlapPolicy: string;
  missedPolicy: string;
  maxRetries: number;
  timeoutSeconds: number;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastStatus: string | null;
  timezoneNote?: string;
  runs?: Array<{
    id: string;
    occurrenceKey: string;
    status: string;
    targetQueueJobId: string | null;
    triggeredBy: string;
    errorMessage: string | null;
    durationMs: number | null;
    startedAt: string;
    finishedAt: string | null;
  }>;
  environment?: { id: string; name: string; project?: { id: string; name: string } } | null;
  createdAt: string;
}

// Cache API
export const listCaches = (wsId: string) =>
  requestJson<CacheInstanceItem[]>(`/api/v1/workspaces/${wsId}/caches`);
export const createCache = (wsId: string, body: { projectId: string; environmentId: string; name: string; memoryMb?: number }) =>
  requestJson<{ resource: { id: string }; operation: { id: string } }>(`/api/v1/workspaces/${wsId}/caches`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
export const getCache = (wsId: string, cacheId: string) =>
  requestJson<CacheInstanceItem>(`/api/v1/workspaces/${wsId}/caches/${cacheId}`);
export const updateCacheConfig = (wsId: string, cacheId: string, body: { defaultTtlSeconds?: number; maxKeys?: number; evictionPolicy?: string }) =>
  requestJson<CacheInstanceItem>(`/api/v1/workspaces/${wsId}/caches/${cacheId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
export const listCacheKeys = (wsId: string, cacheId: string, prefix = '', page = 1) =>
  requestJson<{ items: CacheKeySummary[]; pagination: { page: number; total: number; totalPages: number } }>(
    `/api/v1/workspaces/${wsId}/caches/${cacheId}/keys?page=${page}&limit=20&prefix=${encodeURIComponent(prefix)}`,
  );
export const getCacheEntry = (wsId: string, cacheId: string, key: string) =>
  requestJson<{ found: boolean; key: string; value: unknown; valueType?: string; ttlSeconds: number | null }>(
    `/api/v1/workspaces/${wsId}/caches/${cacheId}/entries?key=${encodeURIComponent(key)}`,
  );
export const setCacheEntry = (wsId: string, cacheId: string, body: { key: string; value: unknown; ttlSeconds?: number | null }) =>
  requestJson(`/api/v1/workspaces/${wsId}/caches/${cacheId}/entries`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
export const deleteCacheEntry = (wsId: string, cacheId: string, key: string) =>
  requestJson(`/api/v1/workspaces/${wsId}/caches/${cacheId}/entries?key=${encodeURIComponent(key)}`, {
    method: 'DELETE',
  });
export const deleteCache = (wsId: string, cacheId: string, confirmName: string) =>
  requestJson(`/api/v1/workspaces/${wsId}/caches/${cacheId}`, {
    method: 'DELETE',
    body: JSON.stringify({ confirmName }),
  });

// Queues API
export const listQueues = (wsId: string) =>
  requestJson<MessageQueueItem[]>(`/api/v1/workspaces/${wsId}/queues`);
export const createQueue = (wsId: string, body: { projectId: string; environmentId: string; name: string }) =>
  requestJson<{ resource: { id: string }; operation: { id: string } }>(`/api/v1/workspaces/${wsId}/queues`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
export const getQueue = (wsId: string, queueId: string) =>
  requestJson<MessageQueueItem>(`/api/v1/workspaces/${wsId}/queues/${queueId}`);
export const pauseQueue = (wsId: string, queueId: string) =>
  requestJson<MessageQueueItem>(`/api/v1/workspaces/${wsId}/queues/${queueId}/pause`, { method: 'POST', body: '{}' });
export const resumeQueue = (wsId: string, queueId: string) =>
  requestJson<MessageQueueItem>(`/api/v1/workspaces/${wsId}/queues/${queueId}/resume`, { method: 'POST', body: '{}' });
export const listQueueJobs = (
  wsId: string,
  queueId: string,
  status = 'ALL',
  page = 1,
  name?: string,
  olderThanHours?: number,
) => {
  const q = new URLSearchParams({ status, page: String(page), limit: '20' });
  if (name && name.trim()) q.set('name', name.trim());
  if (olderThanHours && olderThanHours > 0) q.set('olderThanHours', String(olderThanHours));
  return requestJson<{ items: QueueJobItem[]; pagination: { page: number; total: number; totalPages: number } }>(
    `/api/v1/workspaces/${wsId}/queues/${queueId}/jobs?${q.toString()}`,
  );
};
export const cancelQueueBacklog = (
  wsId: string,
  queueId: string,
  body: { name?: string; status?: 'WAITING' | 'DELAYED' | 'FAILED'; olderThanHours?: number; confirm: true; reason?: string },
) =>
  requestJson<{ queueId: string; cancelledCount: number }>(`/api/v1/workspaces/${wsId}/queues/${queueId}/backlog/cancel`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
export const enqueueQueueJob = (wsId: string, queueId: string, body: { name: string; payload: unknown; delaySeconds?: number; priority?: number }) =>
  requestJson<QueueJobItem>(`/api/v1/workspaces/${wsId}/queues/${queueId}/jobs`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
export const retryQueueJob = (wsId: string, queueId: string, jobId: string) =>
  requestJson<QueueJobItem>(`/api/v1/workspaces/${wsId}/queues/${queueId}/jobs/${jobId}/retry`, { method: 'POST', body: '{}' });
export const cancelQueueJob = (wsId: string, queueId: string, jobId: string) =>
  requestJson<QueueJobItem>(`/api/v1/workspaces/${wsId}/queues/${queueId}/jobs/${jobId}/cancel`, { method: 'POST', body: '{}' });
export const deleteQueue = (wsId: string, queueId: string, confirmName: string) =>
  requestJson(`/api/v1/workspaces/${wsId}/queues/${queueId}`, {
    method: 'DELETE',
    body: JSON.stringify({ confirmName }),
  });

// Schedules API
export const listSchedulePresets = (wsId: string) =>
  requestJson<Array<{ key: string; cronExpression: string }>>(`/api/v1/workspaces/${wsId}/schedules/presets`);
export const listSchedules = (wsId: string) =>
  requestJson<ScheduledJobItem[]>(`/api/v1/workspaces/${wsId}/schedules`);
export const createSchedule = (
  wsId: string,
  body: {
    projectId: string;
    environmentId: string;
    name: string;
    preset?: string;
    cronExpression?: string;
    timezone?: string;
    targetQueueId?: string;
    targetJobName?: string;
    targetPayload?: unknown;
  },
) =>
  requestJson<{ resource: { id: string }; operation: { id: string } }>(`/api/v1/workspaces/${wsId}/schedules`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
export const getSchedule = (wsId: string, scheduleId: string) =>
  requestJson<ScheduledJobItem>(`/api/v1/workspaces/${wsId}/schedules/${scheduleId}`);
export const enableSchedule = (wsId: string, scheduleId: string) =>
  requestJson<ScheduledJobItem>(`/api/v1/workspaces/${wsId}/schedules/${scheduleId}/enable`, { method: 'POST', body: '{}' });
export const disableSchedule = (wsId: string, scheduleId: string) =>
  requestJson<ScheduledJobItem>(`/api/v1/workspaces/${wsId}/schedules/${scheduleId}/disable`, { method: 'POST', body: '{}' });
export const runScheduleNow = (wsId: string, scheduleId: string) =>
  requestJson<{ jobId: string }>(`/api/v1/workspaces/${wsId}/schedules/${scheduleId}/run-now`, { method: 'POST', body: '{}' });
export const deleteSchedule = (wsId: string, scheduleId: string, confirmName: string) =>
  requestJson(`/api/v1/workspaces/${wsId}/schedules/${scheduleId}`, {
    method: 'DELETE',
    body: JSON.stringify({ confirmName }),
  });
