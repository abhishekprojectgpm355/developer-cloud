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

export type HealthState = 'HEALTHY' | 'DEGRADED' | 'UNHEALTHY' | 'STOPPED' | 'STALE' | 'UNAVAILABLE';

export interface ObservabilityOverview {
  engineStatus: {
    activeBackend: string;
    description: string;
    engines: Array<{ name: string; status: string; configured: boolean; reason: string }>;
  };
  retentionDefaults: {
    samplingIntervalSec: number;
    retentionHours: number;
    maxSamplesPerResource: number;
    maxLogBytesPerWorkspace: number;
    maxAlertRulesPerWorkspace: number;
  };
  config: {
    samplingIntervalSec: number;
    retentionHours: number;
    maxSamplesPerResource: number;
    maxLogBytes: number;
    appIngestionEnabled: boolean;
    lastCollectionAt: string | null;
    lastCollectionStatus: string | null;
  };
  healthCounts: Record<HealthState, number>;
  totalResources: number;
  openIncidents: number;
  telemetryConsumption: {
    metricSamples: number;
    logEntries: number;
    logBytes: number;
  };
  pipelineSummary: Record<string, number>;
}

export interface ResourceHealthItem {
  resourceId: string;
  name: string;
  type: string;
  status: string;
  project?: { id: string; name: string; slug: string } | null;
  environment?: { id: string; name: string; slug: string } | null;
  state: HealthState;
  reason: string | null;
  latencyMs: number | null;
  source: string | null;
  checkedAt: string | null;
}

export interface ResourceMetricsResponse {
  resource: { id: string; name: string; type: string; status: string };
  rangeHours: number;
  selectedMetric: string | null;
  unit: string | null;
  availableMetrics: Array<{ metricKey: string; unit: string }>;
  stats: {
    current: number | null;
    min: number | null;
    max: number | null;
    lastCollectedAt: string | null;
  };
  series: Array<{ collectedAt: string; value: number; isUnavailable: boolean }>;
}

export interface OperationalLogItem {
  id: string;
  resourceId: string | null;
  serviceType: string;
  severity: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR' | 'FATAL';
  source: string;
  message: string;
  redacted: boolean;
  sizeBytes: number;
  occurredAt: string;
}

export interface AlertRuleItem {
  id: string;
  resourceId: string | null;
  name: string;
  conditionType: string;
  threshold: number;
  evaluationIntervalSec: number;
  sustainedSeconds: number;
  cooldownSeconds: number;
  enabled: boolean;
  lastEvaluatedAt: string | null;
  lastTriggeredAt: string | null;
  _count?: { incidents: number };
}

export interface AlertIncidentItem {
  id: string;
  ruleId: string;
  resourceId: string | null;
  status: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';
  conditionType: string;
  summary: string;
  observedValue: number | null;
  thresholdValue: number | null;
  openedAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  rule?: { id: string; name: string; conditionType: string; threshold: number };
  deliveries?: Array<{ id: string; channel: string; status: string; detail: string | null }>;
}

export const observabilityClient = {
  getOverview(workspaceId: string, filters?: { projectId?: string; environmentId?: string }) {
    const q = new URLSearchParams();
    if (filters?.projectId) q.set('projectId', filters.projectId);
    if (filters?.environmentId) q.set('environmentId', filters.environmentId);
    const qs = q.toString();
    return requestJson<ObservabilityOverview>(
      `/api/v1/workspaces/${workspaceId}/observability/overview${qs ? `?${qs}` : ''}`,
    );
  },
  listHealth(workspaceId: string, filters?: { projectId?: string; environmentId?: string }) {
    const q = new URLSearchParams();
    if (filters?.projectId) q.set('projectId', filters.projectId);
    if (filters?.environmentId) q.set('environmentId', filters.environmentId);
    const qs = q.toString();
    return requestJson<{ resources: ResourceHealthItem[] }>(
      `/api/v1/workspaces/${workspaceId}/observability/health${qs ? `?${qs}` : ''}`,
    );
  },
  getResourceMetrics(workspaceId: string, resourceId: string, opts?: { metricKey?: string; rangeHours?: number }) {
    const q = new URLSearchParams();
    if (opts?.metricKey) q.set('metricKey', opts.metricKey);
    if (opts?.rangeHours) q.set('rangeHours', String(opts.rangeHours));
    const qs = q.toString();
    return requestJson<ResourceMetricsResponse>(
      `/api/v1/workspaces/${workspaceId}/observability/resources/${resourceId}/metrics${qs ? `?${qs}` : ''}`,
    );
  },
  listLogs(
    workspaceId: string,
    opts?: {
      projectId?: string;
      environmentId?: string;
      resourceId?: string;
      serviceType?: string;
      severity?: string;
      search?: string;
      rangeHours?: number;
      limit?: number;
    },
  ) {
    const q = new URLSearchParams();
    if (opts?.projectId) q.set('projectId', opts.projectId);
    if (opts?.environmentId) q.set('environmentId', opts.environmentId);
    if (opts?.resourceId) q.set('resourceId', opts.resourceId);
    if (opts?.serviceType) q.set('serviceType', opts.serviceType);
    if (opts?.severity) q.set('severity', opts.severity);
    if (opts?.search) q.set('search', opts.search);
    if (opts?.rangeHours) q.set('rangeHours', String(opts.rangeHours));
    if (opts?.limit) q.set('limit', String(opts.limit));
    const qs = q.toString();
    return requestJson<{ items: OperationalLogItem[]; total: number; limit: number; offset: number }>(
      `/api/v1/workspaces/${workspaceId}/observability/logs${qs ? `?${qs}` : ''}`,
    );
  },
  listAlertRules(workspaceId: string) {
    return requestJson<{ rules: AlertRuleItem[] }>(
      `/api/v1/workspaces/${workspaceId}/observability/alerts/rules`,
    );
  },
  createAlertRule(
    workspaceId: string,
    body: {
      name: string;
      conditionType: string;
      threshold: number;
      resourceId?: string;
      evaluationIntervalSec?: number;
      cooldownSeconds?: number;
    },
  ) {
    return requestJson<AlertRuleItem>(`/api/v1/workspaces/${workspaceId}/observability/alerts/rules`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  updateAlertRule(workspaceId: string, ruleId: string, body: { enabled?: boolean; threshold?: number }) {
    return requestJson<AlertRuleItem>(
      `/api/v1/workspaces/${workspaceId}/observability/alerts/rules/${ruleId}`,
      { method: 'PATCH', body: JSON.stringify(body) },
    );
  },
  deleteAlertRule(workspaceId: string, ruleId: string) {
    return requestJson<{ deleted: boolean }>(
      `/api/v1/workspaces/${workspaceId}/observability/alerts/rules/${ruleId}`,
      { method: 'DELETE' },
    );
  },
  listIncidents(workspaceId: string, status?: string) {
    const qs = status ? `?status=${encodeURIComponent(status)}` : '';
    return requestJson<{ incidents: AlertIncidentItem[] }>(
      `/api/v1/workspaces/${workspaceId}/observability/alerts/incidents${qs}`,
    );
  },
  acknowledgeIncident(workspaceId: string, incidentId: string) {
    return requestJson<AlertIncidentItem>(
      `/api/v1/workspaces/${workspaceId}/observability/alerts/incidents/${incidentId}/acknowledge`,
      { method: 'POST', body: JSON.stringify({}) },
    );
  },
  resolveIncident(workspaceId: string, incidentId: string) {
    return requestJson<AlertIncidentItem>(
      `/api/v1/workspaces/${workspaceId}/observability/alerts/incidents/${incidentId}/resolve`,
      { method: 'POST', body: JSON.stringify({}) },
    );
  },
  updateSettings(workspaceId: string, body: { samplingIntervalSec: number; retentionHours: number }) {
    return requestJson(`/api/v1/workspaces/${workspaceId}/observability/settings`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  },
};
