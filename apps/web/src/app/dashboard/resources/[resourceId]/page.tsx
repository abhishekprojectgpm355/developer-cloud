'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { formatResourceTypeLabel, formatStatusLabel } from '@/lib/format-labels';
import { getResourceServicePath } from '@/lib/platform-urls';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  deleteResource,
  getResourceDetail,
  retryResource,
  statusBadgeVariant,
  type ResourceItem,
} from '@/lib/resource-client';

export default function ResourceDetailPage() {
  const params = useParams<{ resourceId: string }>();
  const resourceId = params?.resourceId ?? '';
  const { activeWorkspace } = useDashboardUser();

  const [resource, setResource] = React.useState<ResourceItem | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const myRole = activeWorkspace?.role;
  const canRetry = myRole === 'OWNER' || myRole === 'ADMIN' || myRole === 'DEVELOPER';
  const canDelete = myRole === 'OWNER' || myRole === 'ADMIN';

  const loadDetail = React.useCallback(async () => {
    if (!activeWorkspace || !resourceId) return;
    try {
      const detail = await getResourceDetail(activeWorkspace.id, resourceId);
      setResource(detail);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load resource');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace, resourceId]);

  React.useEffect(() => {
    setLoading(true);
    void loadDetail();
  }, [loadDetail]);

  const serviceHref = resource?.status === 'READY' && !resource.isSimulation &&
    activeWorkspace && resource.workspaceId === activeWorkspace.id
    ? getResourceServicePath(resource.type)
    : null;

  const inFlight =
    resource?.status === 'PROVISIONING' || resource?.status === 'DELETING';

  React.useEffect(() => {
    if (!inFlight) return;
    const timer = setInterval(() => {
      void loadDetail();
    }, 1500);
    return () => clearInterval(timer);
  }, [inFlight, loadDetail]);

  async function handleRetry() {
    if (!activeWorkspace || !resource) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await retryResource(activeWorkspace.id, resource.id);
      setNotice('Retry operation queued.');
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Retry failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!activeWorkspace || !resource) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await deleteResource(activeWorkspace.id, resource.id);
      setConfirmDelete(false);
      setNotice('Deprovisioning operation queued. Quota releases once deletion is confirmed.');
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete request failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link href="/dashboard/resources" className="product-action">
            <ArrowLeft size={15} aria-hidden="true" /> Resources
          </Link>
          {resource ? (
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{resource.name}</h1>
              <Badge variant={statusBadgeVariant(resource.status)}>{formatStatusLabel(resource.status)}</Badge>
              {resource.isSimulation ? (
                <Badge variant="secondary">Simulation</Badge>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          {serviceHref && <Link href={serviceHref} className="product-action product-action-primary">Open service</Link>}
          <Button variant="outline" size="sm" onClick={() => void loadDetail()}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            Refresh
          </Button>
          {resource &&
          canRetry &&
          (resource.status === 'FAILED' || resource.status === 'DELETION_FAILED') ? (
            <Button size="sm" onClick={() => void handleRetry()} disabled={busy}>
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
              Retry
            </Button>
          ) : null}
          {resource &&
          canDelete &&
          resource.status !== 'DELETED' &&
          resource.status !== 'DELETING' ? (
            <Button
              variant="destructive"
              size="sm"
              onClick={() => setConfirmDelete(true)}
              disabled={busy}
            >
              <Trash2 className="mr-1.5 h-3.5 w-3.5" />
              Delete
            </Button>
          ) : null}
        </div>
      </div>

      {error ? (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {notice ? (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      ) : null}

      {confirmDelete && resource ? (
        <Card className="border-destructive/50">
          <CardHeader>
            <CardTitle className="text-destructive">Confirm Resource Deletion</CardTitle>
            <CardDescription>
              Deprovisioning <strong>{resource.name}</strong> ({resource.slug}) will asynchronously remove this resource and release its reserved quota once confirmed.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex items-center justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmDelete(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void handleDelete()} disabled={busy}>
              {busy ? 'Deleting...' : 'Confirm Delete'}
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading resource details...</p>
      ) : !resource ? (
        <p className="text-sm text-muted-foreground">Resource not found.</p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Resource ID</span>
                <span className="font-mono text-xs">{resource.id}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Type</span>
                <span>{formatResourceTypeLabel(resource.type)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Provider</span>
                <span>
                  {resource.provider} {resource.isSimulation ? '(Simulation)' : ''}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Project / Environment</span>
                <span>
                  {resource.environment?.project?.name} / {resource.environment?.name}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Provider Reference</span>
                <span className="font-mono text-xs">{resource.providerRef ?? 'Pending'}</span>
              </div>
              {resource.errorMessage ? (
                <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                  <strong>{resource.errorCode ?? 'ERROR'}:</strong> {resource.errorMessage}
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Allocation</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              {resource.allocation ? (
                <div className="grid grid-cols-2 gap-3 rounded-lg border p-3">
                  <div>
                    <div className="text-xs text-muted-foreground">Status</div>
                    <div className="font-medium">
                      {resource.allocation.active ? 'Active Reservation' : 'Released'}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Storage</div>
                    <div className="font-medium">{resource.allocation.storageMb} MiB</div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Memory</div>
                    <div className="font-medium">{resource.allocation.memoryMb} MiB</div>
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">CPU</div>
                    <div className="font-medium">{resource.allocation.cpuMillicores} mCPU</div>
                  </div>
                </div>
              ) : null}

              {resource.metadata && Object.keys(resource.metadata).length > 0 && (
                <details>
                  <summary className="cursor-pointer text-xs font-medium text-muted-foreground">Provider metadata</summary>
                  <pre className="mt-2 overflow-x-auto rounded-md bg-muted p-3 text-xs">{JSON.stringify(resource.metadata, null, 2)}</pre>
                </details>
              )}
              {!resource.allocation && <p className="text-sm text-muted-foreground">No allocation reserved.</p>}
            </CardContent>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Operations</CardTitle>
            </CardHeader>
            <CardContent>
              {!resource.operations || resource.operations.length === 0 ? (
                <p className="text-sm text-muted-foreground">No operations recorded.</p>
              ) : (
                <div className="divide-y divide-border text-sm">
                  {resource.operations.map((op) => (
                    <div
                      key={op.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-medium">{formatStatusLabel(op.type)}</span>
                          <Badge
                            variant={
                              op.status === 'SUCCEEDED'
                                ? 'success'
                                : op.status === 'FAILED'
                                  ? 'secondary'
                                  : 'warning'
                            }
                          >
                            {formatStatusLabel(op.status)}
                          </Badge>
                          <span className="text-xs text-muted-foreground">
                            Attempts: {op.attemptCount}/{op.maxAttempts}
                          </span>
                        </div>
                        {op.errorMessage ? (
                          <div className="text-xs text-destructive">
                            {op.errorCode}: {op.errorMessage}
                          </div>
                        ) : null}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {new Date(op.createdAt).toLocaleString()}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
