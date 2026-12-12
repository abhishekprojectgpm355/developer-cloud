import { randomUUID } from 'node:crypto';
import { DeveloperCloudError } from './errors';

export interface DeveloperCloudClientConfig {
  baseUrl: string;
  apiKey: string;
  workspaceId?: string;
  defaultProjectId?: string;
  defaultEnvironmentId?: string;
  timeoutMs?: number;
  allowInsecureHttp?: boolean;
  fetchImpl?: typeof fetch;
}

export interface WaitForOperationOptions {
  timeoutMs?: number;
  pollIntervalMs?: number;
  signal?: AbortSignal;
}

function validateBaseUrl(rawUrl: string, allowInsecureHttp = false): string {
  const parsed = new URL(rawUrl);
  const isLoopback =
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname === 'localhost' ||
    parsed.hostname === '::1' ||
    parsed.hostname === '[::1]';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && (isLoopback || allowInsecureHttp))) {
    throw new DeveloperCloudError({
      code: 'INSECURE_ENDPOINT',
      message: `Refusing insecure non-loopback HTTP endpoint: ${parsed.origin}. Use HTTPS.`,
    });
  }
  return rawUrl.replace(/\/+$/, '');
}

export class DeveloperCloudClient {
  readonly baseUrl: string;
  readonly workspaceId?: string;
  readonly defaultProjectId?: string;
  readonly defaultEnvironmentId?: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(config: DeveloperCloudClientConfig) {
    if (!config.apiKey || !config.apiKey.trim()) {
      throw new DeveloperCloudError({ code: 'MISSING_API_KEY', message: 'apiKey is required.' });
    }
    this.baseUrl = validateBaseUrl(config.baseUrl, config.allowInsecureHttp);
    this.apiKey = config.apiKey.trim();
    this.workspaceId = config.workspaceId;
    this.defaultProjectId = config.defaultProjectId;
    this.defaultEnvironmentId = config.defaultEnvironmentId;
    this.timeoutMs = config.timeoutMs ?? 20_000;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  private resolveWorkspaceId(override?: string): string {
    const ws = override ?? this.workspaceId;
    if (!ws) {
      throw new DeveloperCloudError({
        code: 'MISSING_WORKSPACE',
        message: 'workspaceId is required (pass in config or method call).',
      });
    }
    return ws;
  }

  async request<T>(
    method: string,
    path: string,
    options?: {
      body?: unknown;
      rawBody?: Uint8Array | Buffer;
      contentType?: string;
      idempotencyKey?: string;
      signal?: AbortSignal;
      rawResponse?: boolean;
    },
  ): Promise<T> {
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    const url = `${this.baseUrl}/api/v1${cleanPath}`;
    const isSafeGet = method.toUpperCase() === 'GET';
    const maxAttempts = isSafeGet ? 3 : 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), this.timeoutMs);
      if (options?.signal) {
        options.signal.addEventListener('abort', () => ac.abort(), { once: true });
      }

      try {
        const headers: Record<string, string> = {
          Authorization: `Bearer ${this.apiKey}`,
        };
        if (options?.idempotencyKey) {
          headers['Idempotency-Key'] = options.idempotencyKey;
        }
        let bodyToSend: BodyInit | undefined;
        if (options?.rawBody) {
          headers['Content-Type'] = options.contentType ?? 'application/octet-stream';
          bodyToSend = Buffer.from(options.rawBody);
        } else if (options?.body !== undefined) {
          headers['Content-Type'] = 'application/json';
          bodyToSend = JSON.stringify(options.body);
        }

        const res = await this.fetchImpl(url, {
          method,
          headers,
          body: bodyToSend,
          redirect: 'error',
          signal: ac.signal,
        });
        clearTimeout(timer);

        if (!res.ok) {
          if (isSafeGet && (res.status === 502 || res.status === 503 || res.status === 504) && attempt < maxAttempts) {
            await new Promise((r) => setTimeout(r, 250 * attempt));
            continue;
          }
          let msg = `Request failed (${res.status})`;
          let code = `HTTP_${res.status}`;
          try {
            const errJson = (await res.json()) as { message?: string | string[]; error?: string };
            if (Array.isArray(errJson.message)) msg = errJson.message.join(', ');
            else if (errJson.message) msg = errJson.message;
            if (errJson.error) code = errJson.error.toUpperCase().replace(/\s+/g, '_');
          } catch {
            // ignore
          }
          throw new DeveloperCloudError({
            message: msg,
            code,
            status: res.status,
            correlationId: res.headers.get('x-request-id'),
          });
        }

        if (options?.rawResponse) {
          return (await res.arrayBuffer()) as unknown as T;
        }
        const text = await res.text();
        return (text ? JSON.parse(text) : {}) as T;
      } catch (err) {
        clearTimeout(timer);
        if (err instanceof DeveloperCloudError) throw err;
        if (isSafeGet && attempt < maxAttempts) {
          await new Promise((r) => setTimeout(r, 250 * attempt));
          continue;
        }
        throw new DeveloperCloudError({
          code: 'NETWORK_ERROR',
          message: err instanceof Error ? err.message : 'Network request failed',
        });
      }
    }
    throw new DeveloperCloudError({ code: 'SDK_ERROR', message: 'Unexpected retry exhaustion' });
  }

  whoami() {
    return this.request<{
      principalType: 'SESSION' | 'API_KEY';
      user: { id: string; name: string; email: string; emailVerified: boolean };
      apiKey: {
        id: string;
        keyId: string;
        name: string;
        workspaceId: string;
        projectId: string | null;
        environmentId: string | null;
        scopes: string[];
      } | null;
    }>('GET', '/whoami');
  }

  readonly workspaces = {
    list: () => this.request<Array<Record<string, unknown>>>('GET', '/workspaces'),
    get: (wsId?: string) =>
      this.request<Record<string, unknown>>('GET', `/workspaces/${this.resolveWorkspaceId(wsId)}`),
    listProjects: (wsId?: string) =>
      this.request<Array<Record<string, unknown>>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/projects`,
      ),
    listEnvironments: (projectId: string, wsId?: string) =>
      this.request<Array<Record<string, unknown>>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/projects/${projectId}/environments`,
      ),
    getQuotas: (wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/quotas`,
      ),
    getUsage: (wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/usage`,
      ),
    getUsageDetails: (period?: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/usage/details${period ? `?period=${encodeURIComponent(period)}` : ''}`,
      ),
  };

  readonly billing = {
    getSummary: (period?: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/billing/summary${period ? `?period=${encodeURIComponent(period)}` : ''}`,
      ),
    listStatements: (period?: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/billing/statements${period ? `?period=${encodeURIComponent(period)}` : ''}`,
      ),
    listPlans: (wsId?: string) =>
      this.request<Record<string, unknown>>('GET', `/workspaces/${this.resolveWorkspaceId(wsId)}/billing/plans`),
    getProfile: (wsId?: string) =>
      this.request<Record<string, unknown>>('GET', `/workspaces/${this.resolveWorkspaceId(wsId)}/billing/profile`),
    upsertProfile: (body: Record<string, unknown>, wsId?: string) =>
      this.request<Record<string, unknown>>('PUT', `/workspaces/${this.resolveWorkspaceId(wsId)}/billing/profile`, { body }),
    previewPlanChange: (planCode: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/billing/subscription/preview?planCode=${encodeURIComponent(planCode)}`,
      ),
    requestPlanChange: (body: { targetPlanCode: string; idempotencyKey?: string; reason?: string }, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/billing/subscription/change`,
        { body, idempotencyKey: body.idempotencyKey },
      ),
    cancelSubscription: (reason?: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/billing/subscription/cancel`,
        { body: { reason } },
      ),
    listInvoices: (wsId?: string) =>
      this.request<Record<string, unknown>>('GET', `/workspaces/${this.resolveWorkspaceId(wsId)}/billing/invoices`),
    getInvoice: (invoiceId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/billing/invoices/${invoiceId}`,
      ),
    issueInvoice: (idempotencyKey?: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/billing/invoices/issue`,
        { body: { idempotencyKey }, idempotencyKey },
      ),
    listLedger: (wsId?: string) =>
      this.request<Record<string, unknown>>('GET', `/workspaces/${this.resolveWorkspaceId(wsId)}/billing/ledger`),
  };

  readonly resources = {
    list: (wsId?: string) =>
      this.request<Array<Record<string, unknown>>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/resources`,
      ),
    get: (resourceId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/resources/${resourceId}`,
      ),
    getOperation: (operationId: string, wsId?: string) =>
      this.request<{
        id: string;
        status: 'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
        errorMessage?: string | null;
        resourceId: string;
      }>('GET', `/workspaces/${this.resolveWorkspaceId(wsId)}/operations/${operationId}`),
    waitForOperation: async (
      operationId: string,
      opts?: WaitForOperationOptions,
      wsId?: string,
    ) => {
      const deadline = Date.now() + (opts?.timeoutMs ?? 60_000);
      const pollMs = opts?.pollIntervalMs ?? 1500;
      while (Date.now() < deadline) {
        if (opts?.signal?.aborted) {
          throw new DeveloperCloudError({ code: 'ABORTED', message: 'Operation polling aborted.' });
        }
        const op = await this.resources.getOperation(operationId, wsId);
        if (op.status === 'SUCCEEDED') return op;
        if (op.status === 'FAILED' || op.status === 'CANCELLED') {
          throw new DeveloperCloudError({
            code: 'OPERATION_FAILED',
            message: op.errorMessage || `Operation ${operationId} ended with ${op.status}`,
          });
        }
        await new Promise((r) => setTimeout(r, pollMs));
      }
      throw new DeveloperCloudError({
        code: 'OPERATION_TIMEOUT',
        message: `Timed out waiting for operation ${operationId}`,
      });
    },
    listOperations: (
      params?: { status?: string; type?: string; projectId?: string; environmentId?: string; limit?: number; cursor?: string },
      wsId?: string,
    ) => {
      const qs = new URLSearchParams();
      if (params?.status) qs.set('status', params.status);
      if (params?.type) qs.set('type', params.type);
      if (params?.projectId) qs.set('projectId', params.projectId);
      if (params?.environmentId) qs.set('environmentId', params.environmentId);
      if (params?.limit) qs.set('limit', String(params.limit));
      if (params?.cursor) qs.set('cursor', params.cursor);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return this.request<{ operations: Array<Record<string, unknown>>; nextCursor: string | null; counts?: Record<string, number> }>(
        'GET',
        `/workspaces/${encodeURIComponent(this.resolveWorkspaceId(wsId))}/operations${suffix}`,
      );
    },
    retryOperation: (operationId: string, wsId?: string, idempotencyKey?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${encodeURIComponent(this.resolveWorkspaceId(wsId))}/operations/${encodeURIComponent(operationId)}/retry`,
        { idempotencyKey: idempotencyKey ?? randomUUID() },
      ),
  };

  readonly storage = {
    listBuckets: (wsId?: string) =>
      this.request<Array<Record<string, unknown>>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/storage/buckets`,
      ),
    createBucket: (
      params: { projectId?: string; environmentId?: string; name: string },
      wsId?: string,
    ) =>
      this.request<{ resource: { id: string }; operation: { id: string } }>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/storage/buckets`,
        {
          idempotencyKey: randomUUID(),
          body: {
            projectId: params.projectId ?? this.defaultProjectId,
            environmentId: params.environmentId ?? this.defaultEnvironmentId,
            name: params.name,
          },
        },
      ),
    listObjects: (bucketId: string, prefix = '', wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/storage/buckets/${bucketId}/objects?prefix=${encodeURIComponent(prefix)}`,
      ),
    uploadObject: (
      bucketId: string,
      key: string,
      data: Uint8Array | Buffer,
      contentType = 'application/octet-stream',
      wsId?: string,
    ) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/storage/buckets/${bucketId}/objects/upload?key=${encodeURIComponent(key)}`,
        { rawBody: data, contentType },
      ),
    downloadObject: (bucketId: string, key: string, wsId?: string) =>
      this.request<ArrayBuffer>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/storage/buckets/${bucketId}/objects/download?key=${encodeURIComponent(key)}`,
        { rawResponse: true },
      ),
    deleteObject: (bucketId: string, key: string, wsId?: string) =>
      this.request<{ deleted: boolean }>(
        'DELETE',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/storage/buckets/${bucketId}/objects?key=${encodeURIComponent(key)}`,
      ),
    getBucketUsage: (bucketId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/storage/buckets/${bucketId}/usage`,
      ),
    getObjectMetadata: (bucketId: string, key: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/storage/buckets/${bucketId}/objects/metadata?key=${encodeURIComponent(key)}`,
      ),
    presignDownload: (bucketId: string, key: string, expiresInSeconds = 300, wsId?: string) =>
      this.request<{ url: string; expiresAt: string; expiresInSeconds: number; warning: string }>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/storage/buckets/${bucketId}/objects/presign-download`,
        { body: { key, expiresInSeconds } },
      ),
    listExplorerObjects: (
      bucketId: string,
      opts: {
        prefix?: string;
        search?: string;
        sortBy?: 'name' | 'size' | 'updatedAt';
        sortDir?: 'asc' | 'desc';
        cursor?: string;
        limit?: number;
      } = {},
      wsId?: string,
    ) => {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(opts)) {
        if (v !== undefined && v !== '') qs.set(k, String(v));
      }
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/storage/buckets/${bucketId}/explorer/objects${suffix}`,
      );
    },
    copyObject: (
      bucketId: string,
      payload: {
        sourceKey: string;
        destinationKey: string;
        destinationBucketId?: string;
        overwrite?: boolean;
      },
      wsId?: string,
    ) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/storage/buckets/${bucketId}/explorer/copy`,
        { body: payload },
      ),
    moveObject: (
      bucketId: string,
      payload: {
        sourceKey: string;
        destinationKey: string;
        destinationBucketId?: string;
        overwrite?: boolean;
      },
      wsId?: string,
    ) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/storage/buckets/${bucketId}/explorer/move`,
        { body: payload },
      ),
    updateObjectMetadata: (
      bucketId: string,
      key: string,
      customMetadata: Record<string, string>,
      wsId?: string,
    ) =>
      this.request<Record<string, unknown>>(
        'PATCH',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/storage/buckets/${bucketId}/explorer/metadata`,
        { body: { key, customMetadata } },
      ),
    getBucketAnalytics: (bucketId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/storage/buckets/${bucketId}/explorer/analytics`,
      ),
    listShareLinks: (bucketId: string, wsId?: string) =>
      this.request<Array<Record<string, unknown>>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/storage/buckets/${bucketId}/shares`,
      ),
    createShareLink: (
      bucketId: string,
      payload: { key: string; expiresInSeconds?: number; label?: string },
      wsId?: string,
    ) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/storage/buckets/${bucketId}/shares`,
        { body: payload },
      ),
    revokeShareLink: (bucketId: string, shareId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/storage/buckets/${bucketId}/shares/${encodeURIComponent(shareId)}/revoke`,
      ),
  };

  readonly databases = {
    list: (wsId?: string) =>
      this.request<Array<Record<string, unknown>>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/databases`,
      ),
    create: (
      params: { projectId?: string; environmentId?: string; name: string },
      wsId?: string,
    ) =>
      this.request<{ resource: { id: string }; operation: { id: string } }>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/databases`,
        {
          idempotencyKey: randomUUID(),
          body: {
            projectId: params.projectId ?? this.defaultProjectId,
            environmentId: params.environmentId ?? this.defaultEnvironmentId,
            name: params.name,
          },
        },
      ),
    get: (databaseId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/databases/${databaseId}`,
      ),
    getStats: (databaseId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/databases/${databaseId}/stats`,
      ),
    listBackups: (databaseId: string, wsId?: string) =>
      this.request<Array<Record<string, unknown>>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/databases/${databaseId}/backups`,
      ),
    createBackup: (databaseId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/databases/${databaseId}/backups`,
        { body: {} },
      ),
    restoreBackup: (databaseId: string, backupId: string, targetName: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/databases/backups/${backupId}/restore`,
        { body: { targetName } },
      ),
    verifyBackup: (backupId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/databases/backups/${backupId}/verify`,
        { body: {} },
      ),
    setBackupPolicy: (
      databaseId: string,
      policy: { enabled: boolean; retentionDays: number; maxRetainedBackups: number; cronExpression?: string },
      wsId?: string,
    ) =>
      this.request<Record<string, unknown>>(
        'PUT',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/databases/${databaseId}/backup-policy`,
        { body: policy },
      ),
    cleanupBackups: (databaseId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/databases/${databaseId}/backups/cleanup`,
        { body: {} },
      ),
    getSnippets: (databaseId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/databases/${databaseId}/snippets`,
      ),
  };

  readonly appAuth = {
    list: (wsId?: string) =>
      this.request<Array<Record<string, unknown>>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/app-auth`,
      ),
    create: (
      params: { projectId?: string; environmentId?: string; name: string; slug?: string },
      wsId?: string,
    ) =>
      this.request<{ resource: { id: string }; operation: { id: string } }>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/app-auth`,
        {
          idempotencyKey: randomUUID(),
          body: {
            projectId: params.projectId ?? this.defaultProjectId,
            environmentId: params.environmentId ?? this.defaultEnvironmentId,
            name: params.name,
            slug: params.slug,
          },
        },
      ),
    get: (instanceId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/app-auth/${instanceId}`,
      ),
    getEmailSettings: (instanceId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/app-auth/${instanceId}/email-settings`,
      ),
    setEmailSettings: (
      instanceId: string,
      params: { enabled: boolean; host?: string; port?: number; secure?: boolean; fromAddress?: string; username?: string; password?: string },
      wsId?: string,
    ) =>
      this.request<Record<string, unknown>>(
        'PUT',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/app-auth/${instanceId}/email-settings`,
        { body: params },
      ),
    requestEmailVerification: (instanceId: string, email: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/app-auth/${instanceId}/email/verification-request`,
        { body: { email } },
      ),
    confirmEmailVerification: (instanceId: string, token: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/app-auth/${instanceId}/email/verify`,
        { body: { token } },
      ),
    requestPasswordRecovery: (instanceId: string, email: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/app-auth/${instanceId}/email/forgot-password`,
        { body: { email } },
      ),
    completePasswordRecovery: (instanceId: string, token: string, newPassword: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/app-auth/${instanceId}/email/reset-password`,
        { body: { token, newPassword } },
      ),
  };

  readonly staticHosting = {
    list: (wsId?: string) =>
      this.request<Array<Record<string, unknown>>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/static-sites`,
      ),
    create: (
      params: { projectId?: string; environmentId?: string; name: string; subdomain?: string },
      wsId?: string,
    ) =>
      this.request<{ resource: { id: string }; operation: { id: string } }>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/static-sites`,
        {
          idempotencyKey: randomUUID(),
          body: {
            projectId: params.projectId ?? this.defaultProjectId,
            environmentId: params.environmentId ?? this.defaultEnvironmentId,
            name: params.name,
            subdomain: params.subdomain,
          },
        },
      ),
    deployZip: (siteId: string, zipBuffer: Uint8Array | Buffer, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/static-sites/${siteId}/deployments/upload`,
        { rawBody: zipBuffer, contentType: 'application/octet-stream' },
      ),
    listDeployments: (siteId: string, wsId?: string) =>
      this.request<Array<Record<string, unknown>>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/static-sites/${siteId}/deployments`,
      ),
    activateDeployment: (siteId: string, deploymentId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/static-sites/${siteId}/deployments/${deploymentId}/activate`,
      ),
    enablePreview: (siteId: string, deploymentId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/static-sites/${siteId}/deployments/${deploymentId}/preview`,
      ),
    disablePreview: (siteId: string, deploymentId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'DELETE',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/static-sites/${siteId}/deployments/${deploymentId}/preview`,
      ),
    getBackendRoutes: (siteId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/static-sites/${siteId}/backend-routes`,
      ),
    setBackendRoutes: (
      siteId: string,
      params: { targetContainerAppId: string; pathPrefixes: string[] },
      wsId?: string,
    ) =>
      this.request<Record<string, unknown>>(
        'PUT',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/static-sites/${siteId}/backend-routes`,
        { body: params },
      ),
    clearBackendRoutes: (siteId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'DELETE',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/static-sites/${siteId}/backend-routes`,
      ),
  };

  readonly deployments = {
    list: (
      params?: {
        page?: number;
        limit?: number;
        search?: string;
        status?: string;
        resourceType?: string;
        applicationId?: string;
      },
      wsId?: string,
    ) => {
      const q = new URLSearchParams();
      if (params?.page) q.set('page', String(params.page));
      if (params?.limit) q.set('limit', String(params.limit));
      if (params?.search) q.set('search', params.search);
      if (params?.status) q.set('status', params.status);
      if (params?.resourceType) q.set('resourceType', params.resourceType);
      if (params?.applicationId) q.set('applicationId', params.applicationId);
      const qs = q.toString();
      return this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/deployments${qs ? `?${qs}` : ''}`,
      );
    },
  };

  readonly containers = {
    listImages: (wsId?: string) =>
      this.request<Array<Record<string, unknown>>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/container-apps/images`,
      ),
    list: (wsId?: string) =>
      this.request<Array<Record<string, unknown>>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/container-apps`,
      ),
    create: (
      params: {
        projectId?: string;
        environmentId?: string;
        name: string;
        subdomain?: string;
        workloadType?: 'WEB_SERVICE' | 'BACKGROUND_WORKER';
        approvedImageKey: string;
        containerPort?: number;
        healthCheckPath?: string;
        entrypoint?: string[];
        command?: string[];
        healthHeartbeatPath?: string;
        healthHeartbeatMaxAgeSec?: number;
      },
      wsId?: string,
    ) =>
      this.request<{ resource: { id: string }; operation: { id: string } }>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/container-apps`,
        {
          idempotencyKey: randomUUID(),
          body: {
            projectId: params.projectId ?? this.defaultProjectId,
            environmentId: params.environmentId ?? this.defaultEnvironmentId,
            name: params.name,
            subdomain: params.subdomain,
            workloadType: params.workloadType,
            approvedImageKey: params.approvedImageKey,
            containerPort: params.containerPort,
            healthCheckPath: params.healthCheckPath,
            entrypoint: params.entrypoint,
            command: params.command,
            healthHeartbeatPath: params.healthHeartbeatPath,
            healthHeartbeatMaxAgeSec: params.healthHeartbeatMaxAgeSec,
          },
        },
      ),
    update: (
      appId: string,
      params: {
        workloadType?: 'WEB_SERVICE' | 'BACKGROUND_WORKER';
        containerPort?: number;
        healthCheckPath?: string;
        cpuMillicoresLimit?: number;
        memoryMbLimit?: number;
        startupTimeoutSeconds?: number;
        entrypoint?: string[] | null;
        command?: string[] | null;
        healthHeartbeatPath?: string | null;
        healthHeartbeatMaxAgeSec?: number;
      },
      wsId?: string,
    ) =>
      this.request<Record<string, unknown>>(
        'PATCH',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/container-apps/${appId}`,
        { body: params },
      ),
    setEnv: (
      appId: string,
      variables: Array<{ key: string; value?: string; isSecret?: boolean; secretId?: string }>,
      wsId?: string,
    ) =>
      this.request<Record<string, unknown>>(
        'PUT',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/container-apps/${appId}/env`,
        { body: { variables } },
      ),
    deleteEnv: (appId: string, key: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'DELETE',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/container-apps/${appId}/env/${encodeURIComponent(key)}`,
      ),
    listServiceBindings: (appId: string, wsId?: string) =>
      this.request<Array<Record<string, unknown>>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/container-apps/${appId}/service-bindings`,
      ),
    bindService: (
      appId: string,
      params: { resourceId: string; envVarPrefix?: string },
      wsId?: string,
    ) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/container-apps/${appId}/service-bindings`,
        { body: params },
      ),
    unbindService: (appId: string, bindingId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'DELETE',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/container-apps/${appId}/service-bindings/${bindingId}`,
      ),
    recoveryEvents: (appId: string, wsId?: string) =>
      this.request<Array<Record<string, unknown>>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/container-apps/${appId}/recovery-events`,
      ),
    get: (appId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/container-apps/${appId}`,
      ),
    listDeployments: (appId: string, wsId?: string) =>
      this.request<Array<Record<string, unknown>>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/container-apps/${appId}/deployments`,
      ),
    deploy: (
      appId: string,
      params: { approvedImageKey: string; containerPort?: number; healthCheckPath?: string },
      wsId?: string,
    ) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/container-apps/${appId}/deployments`,
        { body: params },
      ),
    start: (appId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/container-apps/${appId}/start`,
      ),
    stop: (appId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/container-apps/${appId}/stop`,
      ),
    restart: (appId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/container-apps/${appId}/restart`,
      ),
    rollback: (appId: string, deploymentId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/container-apps/${appId}/deployments/${deploymentId}/activate`,
      ),
    logs: (appId: string, tail = 100, wsId?: string) =>
      this.request<{ lines: string[] }>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/container-apps/${appId}/logs?tail=${tail}`,
      ),
    stats: (appId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/container-apps/${appId}/stats`,
      ),
    deployBuild: (appId: string, buildId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/container-apps/${appId}/deployments`,
        { body: { buildId } },
      ),
  };

  readonly builds = {
    overview: (wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/builds`,
      ),
    get: (buildId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/builds/${buildId}`,
      ),
    uploadZip: (
      params: {
        projectId?: string;
        environmentId?: string;
        repoName: string;
        fixtureKey?: string;
        tag?: string;
      },
      zipBuffer: Uint8Array | Buffer,
      wsId?: string,
    ) => {
      const q = new URLSearchParams({
        projectId: params.projectId ?? this.defaultProjectId ?? '',
        environmentId: params.environmentId ?? this.defaultEnvironmentId ?? '',
        repoName: params.repoName,
        fixtureKey: params.fixtureKey ?? 'static-nginx-alpine',
        ...(params.tag ? { tag: params.tag } : {}),
      });
      return this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/builds/upload?${q.toString()}`,
        { rawBody: zipBuffer, contentType: 'application/octet-stream' },
      );
    },
    cancel: (buildId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/builds/${buildId}/cancel`,
      ),
    listImages: (wsId?: string) =>
      this.request<Array<Record<string, unknown>>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/images`,
      ),
  };

  readonly cache = {
    list: (wsId?: string) =>
      this.request<Array<Record<string, unknown>>>('GET', `/workspaces/${this.resolveWorkspaceId(wsId)}/caches`),
    get: (cacheId: string, key: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/caches/${cacheId}/entries?key=${encodeURIComponent(key)}`,
      ),
    set: (cacheId: string, key: string, value: unknown, ttlSeconds?: number | null, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'PUT',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/caches/${cacheId}/entries`,
        { body: { key, value, ...(ttlSeconds !== undefined ? { ttlSeconds } : {}) } },
      ),
    delete: (cacheId: string, key: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'DELETE',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/caches/${cacheId}/entries?key=${encodeURIComponent(key)}`,
      ),
    exists: (cacheId: string, key: string, wsId?: string) =>
      this.request<{ key: string; exists: boolean }>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/caches/${cacheId}/entries/exists?key=${encodeURIComponent(key)}`,
      ),
    ttl: (cacheId: string, key: string, wsId?: string) =>
      this.request<{ key: string; exists: boolean; ttlSeconds: number | null }>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/caches/${cacheId}/entries/ttl?key=${encodeURIComponent(key)}`,
      ),
  };

  readonly queues = {
    list: (wsId?: string) =>
      this.request<Array<Record<string, unknown>>>('GET', `/workspaces/${this.resolveWorkspaceId(wsId)}/queues`),
    status: (queueId: string, wsId?: string) =>
      this.request<Record<string, unknown>>('GET', `/workspaces/${this.resolveWorkspaceId(wsId)}/queues/${queueId}`),
    enqueue: (queueId: string, job: { name: string; payload: unknown; delaySeconds?: number; priority?: number }, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/queues/${queueId}/jobs`,
        { body: job },
      ),
    claim: (queueId: string, opts?: { consumerId?: string; leaseSeconds?: number }, wsId?: string) =>
      this.request<{ claimed: boolean; paused: boolean; job: Record<string, unknown> | null }>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/queues/${queueId}/claim`,
        { body: opts ?? {} },
      ),
    ack: (queueId: string, jobId: string, leaseToken: string, result?: unknown, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/queues/${queueId}/jobs/${jobId}/ack`,
        { body: { leaseToken, result } },
      ),
    fail: (queueId: string, jobId: string, leaseToken: string, errorMessage: string, errorCode?: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/queues/${queueId}/jobs/${jobId}/fail`,
        { body: { leaseToken, errorMessage, errorCode } },
      ),
    listJobs: (
      queueId: string,
      opts?: { status?: string; name?: string; olderThanHours?: number; page?: number; limit?: number },
      wsId?: string,
    ) => {
      const q = new URLSearchParams();
      if (opts?.status) q.set('status', opts.status);
      if (opts?.name) q.set('name', opts.name);
      if (opts?.olderThanHours) q.set('olderThanHours', String(opts.olderThanHours));
      if (opts?.page) q.set('page', String(opts.page));
      if (opts?.limit) q.set('limit', String(opts.limit));
      const qs = q.toString() ? `?${q.toString()}` : '';
      return this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/queues/${queueId}/jobs${qs}`,
      );
    },
    retryJob: (queueId: string, jobId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/queues/${queueId}/jobs/${jobId}/retry`,
        { body: {} },
      ),
    cancelJob: (queueId: string, jobId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/queues/${queueId}/jobs/${jobId}/cancel`,
        { body: {} },
      ),
    cancelBacklog: (
      queueId: string,
      params: { name?: string; status?: 'WAITING' | 'DELAYED' | 'FAILED'; olderThanHours?: number; confirm: true; reason?: string },
      wsId?: string,
    ) =>
      this.request<{ queueId: string; cancelledCount: number }>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/queues/${queueId}/backlog/cancel`,
        { body: params },
      ),
  };

  readonly schedules = {
    list: (wsId?: string) =>
      this.request<Array<Record<string, unknown>>>('GET', `/workspaces/${this.resolveWorkspaceId(wsId)}/schedules`),
    create: (
      params: {
        projectId?: string;
        environmentId?: string;
        name: string;
        cronExpression: string;
        targetQueueId: string;
        jobName: string;
        payload?: unknown;
      },
      wsId?: string,
    ) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/schedules`,
        {
          idempotencyKey: randomUUID(),
          body: {
            projectId: params.projectId ?? this.defaultProjectId,
            environmentId: params.environmentId ?? this.defaultEnvironmentId,
            ...params,
          },
        },
      ),
    listRuns: (scheduleId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/schedules/${scheduleId}/runs`,
      ),
    runNow: (scheduleId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/schedules/${scheduleId}/run-now`,
        { body: {} },
      ),
    enable: (scheduleId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/schedules/${scheduleId}/enable`,
        { body: {} },
      ),
    disable: (scheduleId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/schedules/${scheduleId}/disable`,
        { body: {} },
      ),
  };

  readonly secrets = {
    list: (opts?: { projectId?: string; environmentId?: string }, wsId?: string) => {
      const q = new URLSearchParams();
      if (opts?.projectId) q.set('projectId', opts.projectId);
      if (opts?.environmentId) q.set('environmentId', opts.environmentId);
      const qs = q.toString();
      return this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/secrets${qs ? `?${qs}` : ''}`,
      );
    },
    get: (secretId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/secrets/${secretId}`,
      ),
    rotate: (secretId: string, value?: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/secrets/${secretId}/rotate`,
        { body: value !== undefined ? { value } : {} },
      ),
    retrieve: (secretId: string, version?: number, wsId?: string) =>
      this.request<{ secretId: string; name: string; version: number; value: string }>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/secrets/${secretId}/retrieve`,
        { body: version !== undefined ? { version } : {} },
      ),
    bind: (
      secretId: string,
      body: { targetType: 'CONTAINER_APP' | 'APPLICATION'; targetId: string; envVarName: string; pinnedVersion?: number },
      wsId?: string,
    ) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/secrets/${secretId}/bindings`,
        { body },
      ),
  };

  readonly repositories = {
    list: (wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/repositories`,
      ),
    create: (body: { name: string; defaultBranch?: string; templateKey?: string }, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/repositories`,
        { body },
      ),
    get: (repoId: string, branch?: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/repositories/${repoId}${branch ? `?branch=${encodeURIComponent(branch)}` : ''}`,
      ),
    bindApplication: (repoId: string, body: { applicationId: string; branch?: string }, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/repositories/${repoId}/bindings`,
        { body },
      ),
  };

  readonly pipelines = {
    list: (wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/pipelines`,
      ),
    get: (pipelineId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/pipelines/${pipelineId}`,
      ),
    trigger: (pipelineId: string, body?: { idempotencyKey?: string; commitSha?: string }, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/pipelines/${pipelineId}/runs`,
        { body: body ?? {} },
      ),
    getRun: (runId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/pipelines/runs/${runId}`,
      ),
  };

  readonly observability = {
    overview: (wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/observability/overview`,
      ),
    health: (wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/observability/health`,
      ),
    metrics: (resourceId: string, opts?: { metricKey?: string; rangeHours?: number }, wsId?: string) => {
      const q = new URLSearchParams();
      if (opts?.metricKey) q.set('metricKey', opts.metricKey);
      if (opts?.rangeHours) q.set('rangeHours', String(opts.rangeHours));
      const qs = q.toString();
      return this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/observability/resources/${resourceId}/metrics${qs ? `?${qs}` : ''}`,
      );
    },
    logs: (opts?: { serviceType?: string; severity?: string; limit?: number }, wsId?: string) => {
      const q = new URLSearchParams();
      if (opts?.serviceType) q.set('serviceType', opts.serviceType);
      if (opts?.severity) q.set('severity', opts.severity);
      if (opts?.limit) q.set('limit', String(opts.limit));
      const qs = q.toString();
      return this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/observability/logs${qs ? `?${qs}` : ''}`,
      );
    },
    listRules: (wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/observability/alerts/rules`,
      ),
    listIncidents: (status?: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'GET',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/observability/alerts/incidents${status ? `?status=${encodeURIComponent(status)}` : ''}`,
      ),
    acknowledgeIncident: (incidentId: string, wsId?: string) =>
      this.request<Record<string, unknown>>(
        'POST',
        `/workspaces/${this.resolveWorkspaceId(wsId)}/observability/alerts/incidents/${incidentId}/acknowledge`,
        { body: {} },
      ),
  };

  readonly status = {
    summary: () => this.request<Record<string, unknown>>('GET', '/status/summary'),
  };
}
