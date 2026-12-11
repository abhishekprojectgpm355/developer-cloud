'use client';

import * as React from 'react';
import {
  Activity,
  AlertCircle,
  Bell,
  CheckCircle2,
  Download,
  FileText,
  HeartPulse,
  RefreshCw,
  Settings,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { MetricChart } from '@/components/observability/metric-chart';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  observabilityClient,
  type AlertIncidentItem,
  type AlertRuleItem,
  type HealthState,
  type ObservabilityOverview,
  type OperationalLogItem,
  type ResourceHealthItem,
  type ResourceMetricsResponse,
} from '@/lib/observability-client';
import { getProject, listProjects, type EnvironmentItem, type ProjectSummary } from '@/lib/workspace-client';
import { formatMetricStat, formatResourceTypeLabel, formatStatusLabel } from '@/lib/format-labels';

type TabKey = 'overview' | 'health' | 'metrics' | 'logs' | 'alerts' | 'settings';

function healthBadgeVariant(state: HealthState): 'success' | 'warning' | 'default' | 'secondary' {
  if (state === 'HEALTHY') return 'success';
  if (state === 'DEGRADED' || state === 'UNHEALTHY' || state === 'STALE') return 'warning';
  return 'secondary';
}

function incidentVariant(status: string): 'success' | 'warning' | 'default' | 'secondary' {
  if (status === 'RESOLVED') return 'success';
  if (status === 'OPEN') return 'warning';
  return 'default';
}

export default function ObservabilityPage() {
  const { activeWorkspace } = useDashboardUser();
  const [tab, setTab] = React.useState<TabKey>('overview');
  const [projects, setProjects] = React.useState<ProjectSummary[]>([]);
  const [environments, setEnvironments] = React.useState<EnvironmentItem[]>([]);
  const [projectId, setProjectId] = React.useState('');
  const [environmentId, setEnvironmentId] = React.useState('');

  const [overview, setOverview] = React.useState<ObservabilityOverview | null>(null);
  const [healthItems, setHealthItems] = React.useState<ResourceHealthItem[]>([]);
  const [selectedResourceId, setSelectedResourceId] = React.useState('');
  const [selectedMetricKey, setSelectedMetricKey] = React.useState('');
  const [rangeHours, setRangeHours] = React.useState(1);
  const [metricsData, setMetricsData] = React.useState<ResourceMetricsResponse | null>(null);

  const [logs, setLogs] = React.useState<OperationalLogItem[]>([]);
  const [logTotal, setLogTotal] = React.useState(0);
  const [logService, setLogService] = React.useState('');
  const [logSeverity, setLogSeverity] = React.useState('');
  const [logSearch, setLogSearch] = React.useState('');

  const [rules, setRules] = React.useState<AlertRuleItem[]>([]);
  const [incidents, setIncidents] = React.useState<AlertIncidentItem[]>([]);
  const [ruleName, setRuleName] = React.useState('');
  const [ruleCondition, setRuleCondition] = React.useState('DATABASE_CONNECTIONS_HIGH');
  const [ruleThreshold, setRuleThreshold] = React.useState('80');
  const [ruleResourceId, setRuleResourceId] = React.useState('');

  const [samplingSec, setSamplingSec] = React.useState('60');
  const [retentionHours, setRetentionHours] = React.useState('24');

  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const canWrite =
    activeWorkspace?.role === 'OWNER' ||
    activeWorkspace?.role === 'ADMIN' ||
    activeWorkspace?.role === 'DEVELOPER';
  const isAdmin = activeWorkspace?.role === 'OWNER' || activeWorkspace?.role === 'ADMIN';

  React.useEffect(() => {
    if (!activeWorkspace) return;
    listProjects(activeWorkspace.id)
      .then((list) => setProjects(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, [activeWorkspace]);

  React.useEffect(() => {
    if (!activeWorkspace || !projectId) {
      setEnvironments([]);
      setEnvironmentId('');
      return;
    }
    getProject(activeWorkspace.id, projectId)
      .then((p) => setEnvironments(p.environments ?? []))
      .catch(() => setEnvironments([]));
  }, [activeWorkspace, projectId]);

  const loadAll = React.useCallback(async () => {
    if (!activeWorkspace) return;
    setLoading(true);
    setError(null);
    try {
      const filters = {
        ...(projectId ? { projectId } : {}),
        ...(environmentId ? { environmentId } : {}),
      };
      const [ov, hl, lg, rl, inc] = await Promise.all([
        observabilityClient.getOverview(activeWorkspace.id, filters),
        observabilityClient.listHealth(activeWorkspace.id, filters),
        observabilityClient.listLogs(activeWorkspace.id, {
          ...filters,
          serviceType: logService || undefined,
          severity: logSeverity || undefined,
          search: logSearch || undefined,
          rangeHours: 24,
          limit: 50,
        }),
        observabilityClient.listAlertRules(activeWorkspace.id),
        observabilityClient.listIncidents(activeWorkspace.id),
      ]);
      setOverview(ov);
      setHealthItems(hl.resources);
      setLogs(lg.items);
      setLogTotal(lg.total);
      setRules(rl.rules);
      setIncidents(inc.incidents);
      setSamplingSec(String(ov.config.samplingIntervalSec));
      setRetentionHours(String(ov.config.retentionHours));
      if (!selectedResourceId && hl.resources.length > 0) {
        setSelectedResourceId(hl.resources[0]!.resourceId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load observability telemetry');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace, projectId, environmentId, logService, logSeverity, logSearch, selectedResourceId]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const loadMetrics = React.useCallback(async () => {
    if (!activeWorkspace || !selectedResourceId) return;
    try {
      const m = await observabilityClient.getResourceMetrics(activeWorkspace.id, selectedResourceId, {
        metricKey: selectedMetricKey || undefined,
        rangeHours,
      });
      setMetricsData(m);
      if (m.selectedMetric && m.selectedMetric !== selectedMetricKey) {
        setSelectedMetricKey(m.selectedMetric);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load resource metrics');
    }
  }, [activeWorkspace, selectedResourceId, selectedMetricKey, rangeHours]);

  React.useEffect(() => {
    void loadMetrics();
  }, [loadMetrics]);

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace || !ruleName.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await observabilityClient.createAlertRule(activeWorkspace.id, {
        name: ruleName.trim(),
        conditionType: ruleCondition,
        threshold: Number(ruleThreshold) || 0,
        resourceId: ruleResourceId || undefined,
      });
      setRuleName('');
      setNotice('Created alert rule.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create alert rule');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleRule = async (rule: AlertRuleItem) => {
    if (!activeWorkspace) return;
    setBusy(true);
    try {
      await observabilityClient.updateAlertRule(activeWorkspace.id, rule.id, { enabled: !rule.enabled });
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteRule = async (ruleId: string) => {
    if (!activeWorkspace) return;
    setBusy(true);
    try {
      await observabilityClient.deleteAlertRule(activeWorkspace.id, ruleId);
      setNotice('Deleted alert rule.');
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const handleAck = async (incidentId: string) => {
    if (!activeWorkspace) return;
    setBusy(true);
    try {
      await observabilityClient.acknowledgeIncident(activeWorkspace.id, incidentId);
      setNotice('Incident acknowledged.');
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const handleResolve = async (incidentId: string) => {
    if (!activeWorkspace) return;
    setBusy(true);
    try {
      await observabilityClient.resolveIncident(activeWorkspace.id, incidentId);
      setNotice('Incident resolved.');
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await observabilityClient.updateSettings(activeWorkspace.id, {
        samplingIntervalSec: Number(samplingSec) || 60,
        retentionHours: Number(retentionHours) || 24,
      });
      setNotice('Saved monitoring retention & sampling settings.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update settings');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadLogs = () => {
    const content = logs
      .map((l) => `${l.occurredAt} [${l.severity}] [${l.serviceType}] ${l.message}`)
      .join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `devcloud-logs-${activeWorkspace?.slug ?? 'workspace'}.log`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Observability</h1>
          <p className="text-sm text-muted-foreground">
            Resource health, historical metrics, operational logs, and threshold alerts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by project"
            className="h-9 rounded-md border border-input bg-background px-2.5 text-xs"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
          >
            <option value="">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by environment"
            className="h-9 rounded-md border border-input bg-background px-2.5 text-xs"
            value={environmentId}
            onChange={(e) => setEnvironmentId(e.target.value)}
            disabled={!projectId}
          >
            <option value="">All Environments</option>
            {environments.map((env) => (
              <option key={env.id} value={env.id}>
                {env.name}
              </option>
            ))}
          </select>
          <Button variant="outline" size="sm" onClick={() => void loadAll()} disabled={loading}>
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-b pb-2">
        {(
          [
            ['overview', 'Overview', Activity],
            ['health', 'Resource Health', HeartPulse],
            ['metrics', 'Historical Metrics', Activity],
            ['logs', 'Logs Explorer', FileText],
            ['alerts', `Alerts (${overview?.openIncidents ?? 0})`, Bell],
            ['settings', 'Settings', Settings],
          ] as const
        ).map(([key, label, Icon]) => (
          <Button
            key={key}
            size="sm"
            variant={tab === key ? 'default' : 'ghost'}
            onClick={() => setTab(key)}
          >
            <Icon className="mr-1.5 h-3.5 w-3.5" />
            {label}
          </Button>
        ))}
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {tab === 'overview' && overview && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Healthy Resources</CardDescription>
                <CardTitle className="text-2xl">{overview.healthCounts.HEALTHY} / {overview.totalResources}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Degraded: {overview.healthCounts.DEGRADED} • Unhealthy: {overview.healthCounts.UNHEALTHY} • Stale: {overview.healthCounts.STALE}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Open Alert Incidents</CardDescription>
                <CardTitle className="text-2xl">{overview.openIncidents}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                In-dashboard delivery active; email/webhook disabled
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Retained Telemetry</CardDescription>
                <CardTitle className="text-2xl">{overview.telemetryConsumption.metricSamples}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                {overview.telemetryConsumption.logEntries} log entries ({Math.round(overview.telemetryConsumption.logBytes / 1024)} KiB)
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Last Worker Sweep</CardDescription>
                <CardTitle className="text-sm font-mono">
                  {overview.config.lastCollectionAt ? new Date(overview.config.lastCollectionAt).toLocaleTimeString() : 'Pending'}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                Interval: {overview.config.samplingIntervalSec}s • Retention: {overview.config.retentionHours}h
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Monitoring Status: {(overview.engineStatus as { displayName?: string }).displayName ?? 'Developer Cloud Monitoring'}</CardTitle>
              <CardDescription>{overview.engineStatus.description}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {overview.engineStatus.engines.map((eng) => (
                <div key={eng.name} className="rounded-md border p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{eng.name}</span>
                    <Badge variant={eng.status === 'ACTIVE' ? 'success' : 'secondary'}>{eng.status}</Badge>
                  </div>
                  <p className="text-muted-foreground">{eng.reason}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'health' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Workspace Resource Health ({healthItems.length})</CardTitle>
            <CardDescription>
              Distinguishes HEALTHY, DEGRADED, UNHEALTHY, STOPPED, STALE, and UNAVAILABLE states without fabricating missing data.
            </CardDescription>
          </CardHeader>
          <CardContent className="divide-y">
            {healthItems.map((item) => (
              <div key={item.resourceId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{item.name}</span>
                    <Badge variant="secondary">{formatResourceTypeLabel(item.type)}</Badge>
                    <Badge variant={healthBadgeVariant(item.state)}>{formatStatusLabel(item.state)}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {item.project?.name ?? 'project'} / {item.environment?.name ?? 'env'} • {item.reason ?? 'No details'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {item.checkedAt && (
                    <span className="text-xs font-mono text-muted-foreground">
                      {new Date(item.checkedAt).toLocaleTimeString()}
                    </span>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setSelectedResourceId(item.resourceId);
                      setSelectedMetricKey('');
                      setTab('metrics');
                    }}
                  >
                    View Metrics
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {tab === 'metrics' && (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Historical Metrics</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <Label className="text-xs">Resource</Label>
                  <select
                    className="h-9 rounded-md border border-input bg-background px-2.5 text-xs"
                    value={selectedResourceId}
                    onChange={(e) => {
                      setSelectedResourceId(e.target.value);
                      setSelectedMetricKey('');
                    }}
                  >
                    {healthItems.map((r) => (
                      <option key={r.resourceId} value={r.resourceId}>
                        {r.name} ({formatResourceTypeLabel(r.type)})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Metric</Label>
                  <select
                    className="h-9 rounded-md border border-input bg-background px-2.5 text-xs"
                    value={selectedMetricKey}
                    onChange={(e) => setSelectedMetricKey(e.target.value)}
                  >
                    {(metricsData?.availableMetrics ?? []).map((m) => (
                      <option key={m.metricKey} value={m.metricKey}>
                        {m.metricKey.replace(/\./g, ' ').replace(/_/g, ' ')} ({m.unit})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex gap-1">
                  {[1, 6, 24, 168].map((h) => (
                    <Button
                      key={h}
                      size="sm"
                      variant={rangeHours === h ? 'default' : 'outline'}
                      onClick={() => setRangeHours(h)}
                    >
                      {h === 168 ? '7d' : `${h}h`}
                    </Button>
                  ))}
                </div>
              </div>

              {metricsData && (
                <div className="grid gap-3 sm:grid-cols-4 text-xs">
                  <div className="rounded border p-2.5">
                    <span className="text-muted-foreground">Current</span>
                    <p className="font-mono text-sm font-semibold">
                      {formatMetricStat(metricsData.stats.current, metricsData.unit)}
                    </p>
                  </div>
                  <div className="rounded border p-2.5">
                    <span className="text-muted-foreground">Min</span>
                    <p className="font-mono text-sm font-semibold">
                      {formatMetricStat(metricsData.stats.min, metricsData.unit)}
                    </p>
                  </div>
                  <div className="rounded border p-2.5">
                    <span className="text-muted-foreground">Max</span>
                    <p className="font-mono text-sm font-semibold">
                      {formatMetricStat(metricsData.stats.max, metricsData.unit)}
                    </p>
                  </div>
                  <div className="rounded border p-2.5">
                    <span className="text-muted-foreground">Last Sample</span>
                    <p className="font-mono text-sm font-semibold">
                      {metricsData.stats.lastCollectedAt
                        ? new Date(metricsData.stats.lastCollectedAt).toLocaleTimeString()
                        : 'None'}
                    </p>
                  </div>
                </div>
              )}

              <MetricChart series={metricsData?.series ?? []} unit={metricsData?.unit ?? null} />
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'logs' && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base">Centralized Logs Explorer ({logTotal})</CardTitle>
                <CardDescription>
                  Plain-text operational logs with ANSI stripping and automatic secret redaction.
                </CardDescription>
              </div>
              <Button size="sm" variant="outline" onClick={handleDownloadLogs} disabled={logs.length === 0}>
                <Download className="mr-1.5 h-3.5 w-3.5" />
                Download (.log)
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <select
                className="h-9 rounded-md border border-input bg-background px-2.5 text-xs"
                value={logService}
                onChange={(e) => setLogService(e.target.value)}
              >
                <option value="">All Services</option>
                <option value="PIPELINE">Pipeline</option>
                <option value="SCHEDULED_JOB">Scheduled Jobs</option>
                <option value="RESOURCE_OPERATION">Resource Operations</option>
                <option value="CONTAINER_APP">Containers</option>
              </select>
              <select
                className="h-9 rounded-md border border-input bg-background px-2.5 text-xs"
                value={logSeverity}
                onChange={(e) => setLogSeverity(e.target.value)}
              >
                <option value="">All Severities</option>
                <option value="INFO">INFO</option>
                <option value="WARN">WARN</option>
                <option value="ERROR">ERROR</option>
              </select>
              <Input
                className="max-w-xs h-9 text-xs"
                placeholder="Search log messages..."
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
              />
            </div>

            {logs.length === 0 ? (
              <p className="text-sm text-muted-foreground">No operational log entries match the current filters.</p>
            ) : (
              <div className="max-h-[420px] overflow-auto rounded-md border bg-muted/30 p-3 font-mono text-xs space-y-1.5">
                {logs.map((l) => (
                  <div key={l.id} className="flex flex-wrap gap-2 border-b border-border/50 pb-1 last:border-b-0">
                    <span className="text-muted-foreground shrink-0">{new Date(l.occurredAt).toLocaleString()}</span>
                    <Badge variant={l.severity === 'ERROR' || l.severity === 'FATAL' ? 'warning' : 'secondary'}>
                      {l.severity}
                    </Badge>
                    <span className="text-primary shrink-0">[{l.serviceType}]</span>
                    <span className="break-all">{l.message}</span>
                    {l.redacted && <Badge variant="secondary">REDACTED</Badge>}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {tab === 'alerts' && (
        <div className="space-y-6">
          {canWrite && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Create Threshold Alert Rule</CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleCreateRule} className="grid gap-3 md:grid-cols-4 items-end">
                  <div className="space-y-1">
                    <Label className="text-xs">Rule Name</Label>
                    <Input value={ruleName} onChange={(e) => setRuleName(e.target.value)} placeholder="High DB Connections" required />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Condition</Label>
                    <select
                      className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs"
                      value={ruleCondition}
                      onChange={(e) => setRuleCondition(e.target.value)}
                    >
                      <option value="DATABASE_CONNECTIONS_HIGH">Database Connections High (%)</option>
                      <option value="CONTAINER_MEMORY_HIGH">Container Memory High (%)</option>
                      <option value="CONTAINER_UNHEALTHY">Container Unhealthy</option>
                      <option value="STORAGE_QUOTA_HIGH">Storage Quota High (%)</option>
                      <option value="QUEUE_FAILED_HIGH">Queue Failed Jobs</option>
                      <option value="SCHEDULE_FAILED">Scheduled Job Failed</option>
                      <option value="PIPELINE_FAILED">Pipeline Failed</option>
                      <option value="MONITORING_UNAVAILABLE">Monitoring Unavailable</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Threshold</Label>
                    <Input type="number" step="0.1" value={ruleThreshold} onChange={(e) => setRuleThreshold(e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Target Resource (Optional)</Label>
                    <select
                      className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs"
                      value={ruleResourceId}
                      onChange={(e) => setRuleResourceId(e.target.value)}
                    >
                      <option value="">Workspace-wide</option>
                      {healthItems.map((r) => (
                        <option key={r.resourceId} value={r.resourceId}>
                          {r.name} ({r.type})
                        </option>
                      ))}
                    </select>
                  </div>
                  <Button type="submit" size="sm" disabled={busy || !ruleName.trim()}>
                    Create Rule
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Alert Incidents ({incidents.length})</CardTitle>
            </CardHeader>
            <CardContent className="divide-y">
              {incidents.length === 0 ? (
                <p className="text-sm text-muted-foreground">No alert incidents recorded.</p>
              ) : (
                incidents.map((inc) => (
                  <div key={inc.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Badge variant={incidentVariant(inc.status)}>{formatStatusLabel(inc.status)}</Badge>
                        <span className="font-medium text-sm">{inc.rule?.name ?? inc.conditionType}</span>
                      </div>
                      <p className="text-xs text-muted-foreground">{inc.summary}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {(inc.deliveries ?? []).map((d) => (
                          <Badge key={d.id} variant="secondary">
                            {d.channel}: {d.status}
                          </Badge>
                        ))}
                      </div>
                    </div>
                    {canWrite && inc.status !== 'RESOLVED' && (
                      <div className="flex items-center gap-2">
                        {inc.status === 'OPEN' && (
                          <Button size="sm" variant="outline" onClick={() => void handleAck(inc.id)} disabled={busy}>
                            Acknowledge
                          </Button>
                        )}
                        <Button size="sm" onClick={() => void handleResolve(inc.id)} disabled={busy}>
                          Resolve
                        </Button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Alert Rules ({rules.length})</CardTitle>
            </CardHeader>
            <CardContent className="divide-y">
              {rules.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
                  <div>
                    <span className="font-medium mr-2">{r.name}</span>
                    <Badge variant="secondary">{r.conditionType}</Badge>
                    <span className="ml-2 text-xs text-muted-foreground font-mono">threshold={r.threshold}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    {canWrite && (
                      <Button size="sm" variant="outline" onClick={() => void handleToggleRule(r)} disabled={busy}>
                        {r.enabled ? 'Disable' : 'Enable'}
                      </Button>
                    )}
                    {isAdmin && (
                      <Button size="sm" variant="ghost" onClick={() => void handleDeleteRule(r.id)} disabled={busy}>
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'settings' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <ShieldAlert className="h-4 w-4" />
              Telemetry Sampling &amp; Retention Settings
            </CardTitle>
            <CardDescription>
              Bounded local PostgreSQL telemetry limits prevent disk exhaustion. Application OTLP ingestion remains disabled.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveSettings} className="max-w-md space-y-4">
              <div className="space-y-1.5">
                <Label>Sampling Interval (seconds, 15–3600)</Label>
                <Input type="number" min={15} max={3600} value={samplingSec} onChange={(e) => setSamplingSec(e.target.value)} disabled={!isAdmin} />
              </div>
              <div className="space-y-1.5">
                <Label>Retention Window (hours, 1–168)</Label>
                <Input type="number" min={1} max={168} value={retentionHours} onChange={(e) => setRetentionHours(e.target.value)} disabled={!isAdmin} />
              </div>
              {isAdmin && (
                <Button type="submit" disabled={busy}>
                  Save Monitoring Settings
                </Button>
              )}
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
