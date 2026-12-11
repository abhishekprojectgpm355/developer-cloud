'use client';

import * as React from 'react';
import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { useSearchParams } from 'next/navigation';
import { RotateCcw } from 'lucide-react';
import { useAdminProfile } from '@/components/admin/admin-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { formatResourceTypeLabel, formatStatusLabel } from '@/lib/format-labels';
import {
  listAdminOperations,
  retryAdminOperation,
  type AdminOperationItem,
} from '@/lib/admin-client';

const operationStatuses = ['SUCCEEDED', 'FAILED', 'PENDING', 'RUNNING', 'CANCELLED'];
const resourceTypes = ['OBJECT_STORAGE', 'POSTGRESQL', 'APP_AUTH', 'STATIC_SITE', 'CONTAINER_APP', 'CACHE_INSTANCE', 'MESSAGE_QUEUE', 'SCHEDULED_JOB'];
const pageSize = 20;

export default function AdminOperationsPage() {
  return <React.Suspense fallback={<p role="status">Loading operations…</p>}><Operations /></React.Suspense>;
}

function Operations() {
  const { profile } = useAdminProfile();
  const [ops, setOps] = React.useState<AdminOperationItem[]>([]);
  const [health, setHealth] = React.useState<{
    overallStatus: string;
    hostResources: { freeMemoryMb: number; totalMemoryMb: number; memoryPressurePercent: number };
    probes: Array<{ service: string; status: string; detail: string }>;
  } | null>(null);
  const [backups, setBackups] = React.useState<{
    freshnessSeconds: number | null;
    executions: Array<{ id: string; targetType: string; status: string; integrityStatus: string; sizeBytes: string | null }>;
  } | null>(null);
  const [alerts, setAlerts] = React.useState<
    Array<{ id: string; severity: string; status: string; title: string; occurrenceCount: number }>
  >([]);
  const query = useSearchParams();
  const requestedStatus = query.get('status') ?? '';
  const requestedType = query.get('resourceType') ?? '';
  const statusFilter = operationStatuses.includes(requestedStatus) ? requestedStatus : '';
  const typeFilter = resourceTypes.includes(requestedType) ? requestedType : '';
  const requestedPage = Number(query.get('page') ?? 1);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const [total, setTotal] = React.useState(0);
  const requestVersion = React.useRef(0);
  const actionPending = React.useRef(false);
  const [actionBusy, setActionBusy] = React.useState(false);

  function updateFilters(status: string, resourceType: string, pageNumber = 1) {
    const params = new URLSearchParams(query.toString());
    if (status) params.set('status', status); else params.delete('status');
    if (resourceType) params.set('resourceType', resourceType); else params.delete('resourceType');
    if (pageNumber > 1) params.set('page', String(pageNumber)); else params.delete('page');
    const search = params.toString();
    window.history.replaceState(null, '', search ? `?${search}` : window.location.pathname);
  }
  const [reason, setReason] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const canOperate =
    profile?.role === 'PLATFORM_OWNER' ||
    profile?.role === 'PLATFORM_ADMIN' ||
    profile?.role === 'PLATFORM_OPERATOR';

  const load = React.useCallback(async () => {
    const version = ++requestVersion.current;
    setLoading(true);
    setError(null);
    try {
      const [res, hRes, bRes, aRes] = await Promise.all([
        listAdminOperations({
          status: statusFilter || undefined,
          resourceType: typeFilter || undefined,
          page,
        }),
        fetch('/api/v1/admin/operations/health', { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch('/api/v1/admin/operations/backups', { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch('/api/v1/admin/operations/alerts', { credentials: 'include' }).then((r) => (r.ok ? r.json() : [])).catch(() => []),
      ]);
      if (version !== requestVersion.current) return;
      setOps(res.items);
      setTotal(res.total);
      if (hRes) setHealth(hRes);
      if (bRes) setBackups(bRes);
      if (Array.isArray(aRes)) setAlerts(aRes);
    } catch (err) {
      if (version === requestVersion.current) setError(err instanceof Error ? err.message : 'Failed to load operations');
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }, [page, statusFilter, typeFilter]);

  React.useEffect(() => {
    void load();
    return () => { requestVersion.current += 1; };
  }, [load]);

  async function runAction(action: () => Promise<unknown>, success: string) {
    if (!canOperate || actionPending.current) return;
    actionPending.current = true;
    setActionBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(success);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Operation failed.');
    } finally {
      actionPending.current = false;
      setActionBusy(false);
    }
  }

  async function postAction(path: string, body?: unknown) {
    const response = await fetch(path, {
      method: 'POST',
      credentials: 'include',
      ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) throw new Error(`Action failed (HTTP ${response.status}).`);
  }

  function triggerPlatformBackup() {
    return runAction(
      () => postAction('/api/v1/admin/operations/backups/execute', {
        policyName: 'control-plane-pg',
        reason: reason.trim() || 'Manual admin platform backup verification',
      }),
      'Control-plane backup executed and verified.',
    );
  }

  function updateAlert(id: string, action: 'ack' | 'resolve') {
    return runAction(
      () => postAction(`/api/v1/admin/operations/alerts/${encodeURIComponent(id)}/${action}`),
      action === 'ack' ? 'Alert acknowledged.' : 'Alert resolved.',
    );
  }

  function handleRetry(op: AdminOperationItem) {
    return runAction(
      () => retryAdminOperation(op.id, reason.trim() || `Operator retried failed operation ${op.id}`),
      `Enqueued retry for ${op.resource.name}.`,
    );
  }

  return (
    <div className="mx-auto max-w-[90rem] space-y-6">
      <AdminPageHeader
        title="Operations Management"
        description="Review provisioning, retry failed jobs, and monitor platform health."
        onRefresh={() => void load()}
        loading={loading || actionBusy}
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Filters & Retry Reason</CardTitle>
          <CardDescription>Filter by status or service type.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-3">
          <label className="space-y-2 text-sm font-medium">
            <span>Status</span>
            <select value={statusFilter} disabled={actionBusy} onChange={(event) => updateFilters(event.target.value, typeFilter)}
              className="flex h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">
              <option value="">All statuses</option>
              {operationStatuses.map((status) => <option key={status} value={status}>{formatStatusLabel(status)}</option>)}
            </select>
          </label>
          <label className="space-y-2 text-sm font-medium">
            <span>Service</span>
            <select value={typeFilter} disabled={actionBusy} onChange={(event) => updateFilters(statusFilter, event.target.value)}
              className="flex h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">
              <option value="">All services</option>
              {resourceTypes.map((type) => <option key={type} value={type}>{formatResourceTypeLabel(type)}</option>)}
            </select>
          </label>
          {canOperate && <label className="space-y-2 text-sm font-medium">
            <span>Action reason (optional)</span>
            <Input value={reason} onChange={(event) => setReason(event.target.value)} />
          </label>}
        </CardContent>
      </Card>

      {error ? (
        <div role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200">
          {error}
        </div>
      ) : null}

      {notice ? (
        <div role="status" className="rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-200">
          {notice}
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Provisioning history</CardTitle>
          <CardDescription aria-live="polite">{loading ? 'Loading operations…' : `${total.toLocaleString()} matching operations`}</CardDescription>
        </CardHeader>
        <CardContent aria-busy={loading}>
          {loading || error && !ops.length ? null : ops.length === 0 ? (
            <p className="text-sm text-muted-foreground">No operations on this page.</p>
          ) : (
          <div className="admin-table-scroll" role="region" aria-label="Provisioning history" tabIndex={0}>
            <table className="w-full min-w-[38rem] text-left text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th className="py-2 pr-4">Resource</th>
                  <th className="py-2 pr-4">Workspace</th>
                  <th className="py-2 pr-4">Operation</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2 pr-4">Details</th>
                  <th className="py-2 pr-4">Actions</th>
                </tr>
              </thead>
              <tbody>
                {ops.map((op) => (
                  <tr key={op.id} className="border-b last:border-0">
                    <td className="py-2.5 pr-4">
                      <p className="font-medium">{op.resource.name}</p>
                      <p className="text-xs text-muted-foreground">{formatResourceTypeLabel(op.resource.type)}</p>
                    </td>
                    <td className="py-2.5 pr-4 text-xs">{op.workspace.name}</td>
                    <td className="py-2.5 pr-4 font-mono text-xs">
                      {formatStatusLabel(op.type)} · {op.attemptCount}/{op.maxAttempts} attempts
                    </td>
                    <td className="py-2.5 pr-4">
                      <Badge
                        variant={
                          op.status === 'SUCCEEDED'
                            ? 'success'
                            : op.status === 'FAILED'
                              ? 'warning'
                              : 'secondary'
                        }
                      >
                        {formatStatusLabel(op.status)}
                      </Badge>
                    </td>
                    <td className="py-2.5 pr-4 text-xs">
                      <details className="max-w-xs">
                        <summary className="cursor-pointer text-muted-foreground">{op.errorMessage ? 'View error and details' : 'View details'}</summary>
                        <div className="mt-2 space-y-1 break-words">
                          <p>Created <time dateTime={op.createdAt}>{new Date(op.createdAt).toLocaleString()}</time></p>
                          {op.finishedAt && <p>Finished <time dateTime={op.finishedAt}>{new Date(op.finishedAt).toLocaleString()}</time></p>}
                          <p className="break-all font-mono">{op.id}</p>
                          {op.errorMessage && <p className="whitespace-pre-wrap break-all text-red-600 dark:text-red-400">{op.errorMessage}</p>}
                        </div>
                      </details>
                    </td>
                    <td className="py-2.5 pr-4">
                      {canOperate && op.status === 'FAILED' && op.resource.status !== 'DELETED' ? (
                        <Button size="sm" variant="outline" disabled={actionBusy} onClick={() => void handleRetry(op)}>
                          <RotateCcw className="mr-1 h-3 w-3" />
                          Retry
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-sm">
            <span className="text-muted-foreground">Page {page} of {Math.max(1, Math.ceil(total / pageSize))}</span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={page <= 1 || loading || actionBusy} onClick={() => updateFilters(statusFilter, typeFilter, page - 1)}>Previous</Button>
              <Button size="sm" variant="outline" disabled={page * pageSize >= total || loading || actionBusy} onClick={() => updateFilters(statusFilter, typeFilter, page + 1)}>Next</Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {health && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle>Platform Health &amp; Backups</CardTitle>
                <CardDescription>
                  Status: {health.overallStatus} · Free RAM: {health.hostResources.freeMemoryMb} /{' '}
                  {health.hostResources.totalMemoryMb} MiB ({health.hostResources.memoryPressurePercent}% used) ·
                  Backup freshness: {backups?.freshnessSeconds !== null && backups?.freshnessSeconds !== undefined ? `${backups.freshnessSeconds}s` : 'None'}
                </CardDescription>
              </div>
              {canOperate && (
                <Button size="sm" disabled={actionBusy} onClick={() => void triggerPlatformBackup()}>
                  Run Control-Plane Backup
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {health.probes.map((p) => (
                <div key={p.service} className="rounded border p-2.5 text-xs flex items-center justify-between gap-2">
                  <div>
                    <div className="font-medium">{p.service}</div>
                    <div className="text-muted-foreground">{p.detail}</div>
                  </div>
                  <Badge variant={p.status === 'HEALTHY' ? 'success' : 'secondary'}>{p.status}</Badge>
                </div>
              ))}
            </div>
            {alerts.length > 0 && (
              <div className="space-y-2 border-t pt-3">
                <div className="text-xs font-medium">Operational Alerts ({alerts.length})</div>
                {alerts.map((a) => (
                  <div key={a.id} className="rounded border p-2.5 text-xs flex items-center justify-between gap-2">
                    <div>
                      <span className="font-medium">{a.title}</span>{' '}
                      <span className="text-muted-foreground">(x{a.occurrenceCount})</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary">{a.status}</Badge>
                      {canOperate && a.status === 'OPEN' && (
                        <Button size="sm" variant="outline" disabled={actionBusy} onClick={() => void updateAlert(a.id, 'ack')}>
                          Ack
                        </Button>
                      )}
                      {canOperate && a.status !== 'RESOLVED' && (
                        <Button size="sm" variant="outline" disabled={actionBusy} onClick={() => void updateAlert(a.id, 'resolve')}>
                          Resolve
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
