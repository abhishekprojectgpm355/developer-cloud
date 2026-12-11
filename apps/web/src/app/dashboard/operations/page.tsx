'use client';

import * as React from 'react';
import Link from 'next/link';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { Activity, RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatResourceTypeLabel, formatStatusLabel } from '@/lib/format-labels';

interface OperationItem {
  id: string;
  type: string;
  status: string;
  attemptCount: number;
  maxAttempts: number;
  errorMessage: string | null;
  createdAt: string;
  completedAt: string | null;
  resource?: { id: string; name: string; type: string; status: string; projectId?: string; environmentId?: string };
}

interface OperationCounts {
  total: number;
  active: number;
  succeeded: number;
  failed: number;
}

function opStatusVariant(status: string): 'success' | 'warning' | 'secondary' {
  if (status === 'SUCCEEDED') return 'success';
  if (status === 'FAILED') return 'warning';
  return 'secondary';
}

export default function WorkspaceOperationsPage() {
  const { activeWorkspace } = useDashboardUser();
  const wsId = activeWorkspace?.id ?? '';
  const [ops, setOps] = React.useState<OperationItem[]>([]);
  const [counts, setCounts] = React.useState<OperationCounts | null>(null);
  const [nextCursor, setNextCursor] = React.useState<string | null>(null);
  const [statusFilter, setStatusFilter] = React.useState('');
  const [typeFilter, setTypeFilter] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const loadOps = React.useCallback(async (cursor?: string) => {
    if (!wsId) return;
    if (!cursor) setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('limit', '25');
      if (statusFilter) params.set('status', statusFilter);
      if (typeFilter) params.set('type', typeFilter);
      if (cursor) params.set('cursor', cursor);

      const r = await fetch(
        `/api/v1/workspaces/${encodeURIComponent(wsId)}/operations?${params.toString()}`,
        { credentials: 'include' },
      );
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = await r.json();
      const list = Array.isArray(data) ? data : (data.operations ?? []);
      setOps((prev) => (cursor ? [...prev, ...list] : list));
      setNextCursor(Array.isArray(data) ? null : (data.nextCursor ?? null));
      if (!Array.isArray(data) && data.counts) {
        setCounts(data.counts);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load operations');
    } finally {
      setLoading(false);
    }
  }, [wsId, statusFilter, typeFilter]);

  React.useEffect(() => {
    void loadOps();
  }, [loadOps]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Activity className="h-4 w-4 text-[var(--primary)]" />
                Workspace Operation Center
              </CardTitle>
              <CardDescription className="text-xs">
                Durable provisioning, retry, and deprovisioning operations across {activeWorkspace?.name ?? 'this workspace'}.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-8 rounded-md border border-[var(--input)] bg-[var(--background)] px-2.5 text-xs"
              >
                <option value="">All statuses</option>
                <option value="PENDING">Pending</option>
                <option value="RUNNING">Running</option>
                <option value="SUCCEEDED">Succeeded</option>
                <option value="FAILED">Failed</option>
              </select>
              <select
                aria-label="Filter by type"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="h-8 rounded-md border border-[var(--input)] bg-[var(--background)] px-2.5 text-xs"
              >
                <option value="">All types</option>
                <option value="PROVISION">Provision</option>
                <option value="RETRY_PROVISION">Retry Provision</option>
                <option value="DEPROVISION">Deprovision</option>
                <option value="RETRY_DEPROVISION">Retry Deprovision</option>
              </select>
              <Button size="sm" variant="outline" disabled={loading} onClick={() => void loadOps()}>
                <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
            </div>
          </div>

          {counts && (
            <div className="flex flex-wrap gap-2 text-xs">
              <button
                type="button"
                onClick={() => setStatusFilter('')}
                className={`rounded-full border px-3 py-1 transition-colors ${!statusFilter ? 'border-[var(--primary)] bg-[var(--primary)]/10 font-medium' : 'border-[var(--border)] text-[var(--muted-foreground)] hover:bg-[var(--muted)]/40'}`}
              >
                All ({counts.total})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('RUNNING')}
                className={`rounded-full border px-3 py-1 transition-colors ${statusFilter === 'RUNNING' || statusFilter === 'PENDING' ? 'border-[var(--primary)] bg-[var(--primary)]/10 font-medium' : 'border-[var(--border)] text-[var(--muted-foreground)] hover:bg-[var(--muted)]/40'}`}
              >
                Active ({counts.active})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('SUCCEEDED')}
                className={`rounded-full border px-3 py-1 transition-colors ${statusFilter === 'SUCCEEDED' ? 'border-[var(--primary)] bg-[var(--primary)]/10 font-medium' : 'border-[var(--border)] text-[var(--muted-foreground)] hover:bg-[var(--muted)]/40'}`}
              >
                Succeeded ({counts.succeeded})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('FAILED')}
                className={`rounded-full border px-3 py-1 transition-colors ${statusFilter === 'FAILED' ? 'border-[var(--primary)] bg-[var(--primary)]/10 font-medium' : 'border-[var(--border)] text-[var(--muted-foreground)] hover:bg-[var(--muted)]/40'}`}
              >
                Failed ({counts.failed})
              </button>
            </div>
          )}
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          {error && <div className="rounded-md border border-red-500/40 bg-red-500/10 p-2.5 text-red-600 dark:text-red-400">{error}</div>}
          {loading && ops.length === 0 ? (
            <div className="rounded-md border border-[var(--border)] p-6 text-center text-[var(--muted-foreground)]">
              Loading durable operations...
            </div>
          ) : ops.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-md border border-dashed border-[var(--border)] p-6 text-center">
              <p className="text-[var(--muted-foreground)]">
                {statusFilter || typeFilter
                  ? 'No operations match the active filters.'
                  : 'No durable operations recorded yet.'}
              </p>
              {(statusFilter || typeFilter) && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setStatusFilter('');
                    setTypeFilter('');
                  }}
                >
                  Clear filters
                </Button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)] rounded-md border border-[var(--border)]">
              {ops.map((op) => (
                <div key={op.id} className="flex flex-wrap items-center justify-between gap-3 p-3 transition-colors hover:bg-[var(--muted)]/25">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 font-medium">
                      <span>{formatStatusLabel(op.type)}</span>
                      <Badge variant={opStatusVariant(op.status)} className="text-[10px]">
                        {formatStatusLabel(op.status)}
                      </Badge>
                      {op.resource && (
                        <span className="text-[var(--foreground)]">
                          {op.resource.name}{' '}
                          <span className="text-[var(--muted-foreground)]">
                            ({formatResourceTypeLabel(op.resource.type)})
                          </span>
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[var(--muted-foreground)]">
                      Attempts: {op.attemptCount}/{op.maxAttempts} · Created {new Date(op.createdAt).toLocaleString()}
                      {op.errorMessage ? ` · ${op.errorMessage}` : ''}
                    </div>
                  </div>
                  <Link href={`/dashboard/operations/${encodeURIComponent(op.id)}`}>
                    <Button size="sm" variant="outline">
                      Inspect
                    </Button>
                  </Link>
                </div>
              ))}
            </div>
          )}
          {nextCursor && (
            <div className="pt-2">
              <Button
                size="sm"
                variant="outline"
                disabled={loadingMore}
                onClick={async () => {
                  setLoadingMore(true);
                  await loadOps(nextCursor);
                  setLoadingMore(false);
                }}
              >
                {loadingMore ? 'Loading...' : 'Load More'}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
