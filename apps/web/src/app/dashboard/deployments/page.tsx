'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Box,
  CheckCircle2,
  ExternalLink,
  Globe,
  RefreshCw,
  Rocket,
  RotateCcw,
  Search,
} from 'lucide-react';
import { useDashboardUser } from '@/components/dashboard/dashboard-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { activateContainerDeployment } from '@/lib/container-hosting-client';
import { listWorkspaceDeployments, type UnifiedDeploymentItem } from '@/lib/deployments-client';
import { activateSiteDeployment, enableSitePreview } from '@/lib/static-hosting-client';
import { statusBadgeVariant } from '@/lib/resource-client';

function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function badgeVariant(status: string): 'default' | 'secondary' | 'success' | 'warning' {
  if (status === 'READY' || status === 'ACTIVE' || status === 'RUNNING' || status === 'HEALTHY') return 'success';
  if (status === 'FAILED' || status === 'UNHEALTHY') return 'warning';
  return 'secondary';
}

export default function DeploymentsCenterPage() {
  const { activeWorkspace } = useDashboardUser();
  const [items, setItems] = React.useState<UnifiedDeploymentItem[]>([]);
  const [page, setPage] = React.useState(1);
  const [totalPages, setTotalPages] = React.useState(1);
  const [total, setTotal] = React.useState(0);
  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('ALL');
  const [typeFilter, setTypeFilter] = React.useState('ALL');
  const [loading, setLoading] = React.useState(true);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const canManage =
    activeWorkspace?.role === 'OWNER' ||
    activeWorkspace?.role === 'ADMIN' ||
    activeWorkspace?.role === 'DEVELOPER';

  const loadDeployments = React.useCallback(async () => {
    if (!activeWorkspace) return;
    setLoading(true);
    try {
      const res = await listWorkspaceDeployments(activeWorkspace.id, {
        page,
        limit: 12,
        search,
        status: statusFilter,
        resourceType: typeFilter,
      });
      setItems(res.items);
      setTotalPages(res.pagination.totalPages);
      setTotal(res.pagination.total);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load deployments');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace, page, search, statusFilter, typeFilter]);

  React.useEffect(() => {
    void loadDeployments();
  }, [loadDeployments]);

  async function handleActivate(item: UnifiedDeploymentItem) {
    if (!activeWorkspace) return;
    setBusyId(item.id);
    setError(null);
    setNotice(null);
    try {
      if (item.deploymentType === 'STATIC_SITE') {
        await activateSiteDeployment(activeWorkspace.id, item.targetId, item.id);
      } else {
        await activateContainerDeployment(activeWorkspace.id, item.targetId, item.id);
      }
      setNotice(`Activated ${item.resourceName} v${item.versionNumber}.`);
      await loadDeployments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Activation failed');
    } finally {
      setBusyId(null);
    }
  }

  async function handleEnablePreview(item: UnifiedDeploymentItem) {
    if (!activeWorkspace || item.deploymentType !== 'STATIC_SITE') return;
    setBusyId(item.id);
    setError(null);
    setNotice(null);
    try {
      const res = await enableSitePreview(activeWorkspace.id, item.targetId, item.id);
      setNotice(`Preview enabled at ${res.previewUrl} (production unaffected).`);
      await loadDeployments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to enable preview');
    } finally {
      setBusyId(null);
    }
  }

  const activeCount = items.filter((i) => i.isActive).length;
  const previewCount = items.filter((i) => i.previewEnabled).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Deployment Center</h1>
          <p className="text-sm text-muted-foreground">
            Unified deployment history, active versions, previews, and rollbacks across static sites and container apps.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void loadDeployments()} disabled={loading}>
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Matching Deployments</CardDescription>
            <CardTitle className="text-2xl">{total}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Across Static Hosting & Container Hosting
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Active Production Versions (Page)</CardDescription>
            <CardTitle className="text-2xl">{activeCount}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Currently serving primary hostnames
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Active Static Previews (Page)</CardDescription>
            <CardTitle className="text-2xl">{previewCount}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Isolated preview hostnames (no prod impact)
          </CardContent>
        </Card>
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

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search resource, environment, or version..."
                className="pl-8"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={typeFilter}
                onChange={(e) => {
                  setTypeFilter(e.target.value);
                  setPage(1);
                }}
                className="h-9 rounded-md border border-border bg-background px-2.5 text-xs"
              >
                <option value="ALL">All Types</option>
                <option value="STATIC_SITE">Static Sites</option>
                <option value="CONTAINER_APP">Containers</option>
              </select>
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                className="h-9 rounded-md border border-border bg-background px-2.5 text-xs"
              >
                <option value="ALL">All Statuses</option>
                <option value="READY">READY</option>
                <option value="SUPERSEDED">SUPERSEDED</option>
                <option value="STOPPED">STOPPED</option>
                <option value="FAILED">FAILED</option>
              </select>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {loading && items.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Loading deployments...</p>
          ) : items.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No deployments match your current filters.
            </p>
          ) : (
            items.map((item) => {
              const studioHref =
                item.deploymentType === 'STATIC_SITE'
                  ? `/dashboard/static-hosting/${item.targetId}`
                  : `/dashboard/containers/${item.targetId}`;
              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border p-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {item.deploymentType === 'STATIC_SITE' ? (
                        <Globe className="h-4 w-4 text-primary" />
                      ) : (
                        <Box className="h-4 w-4 text-primary" />
                      )}
                      <Link href={studioHref} className="font-medium hover:underline">
                        {item.resourceName}
                      </Link>
                      <Badge variant="secondary">v{item.versionNumber}</Badge>
                      <Badge variant={badgeVariant(item.status)}>{item.status}</Badge>
                      {item.isActive ? <Badge variant="success">Active</Badge> : null}
                      {item.previewEnabled ? <Badge variant="default">Preview Active</Badge> : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span>
                        {item.projectName} / {item.environmentName}
                      </span>
                      <span>Created: {new Date(item.createdAt).toLocaleString()}</span>
                      {item.activatedAt ? (
                        <span>Activated: {new Date(item.activatedAt).toLocaleString()}</span>
                      ) : null}
                      {item.deploymentType === 'STATIC_SITE' ? (
                        <span>Artifact: {formatBytes(item.artifactSizeBytes)}</span>
                      ) : (
                        <span className="font-mono">
                          Digest: {item.imageDigest ? item.imageDigest.slice(0, 19) : '—'} • Health:{' '}
                          {item.healthStatus}
                        </span>
                      )}
                    </div>
                    {item.previewUrl ? (
                      <div className="text-xs">
                        Preview URL:{' '}
                        <a
                          href={item.previewUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="font-mono text-primary hover:underline"
                        >
                          {item.previewUrl}
                        </a>
                      </div>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {item.deploymentUrl ? (
                      <a href={item.deploymentUrl} target="_blank" rel="noreferrer">
                        <Button variant="outline" size="sm" type="button">
                          <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                          Open
                        </Button>
                      </a>
                    ) : null}
                    {canManage &&
                    item.deploymentType === 'STATIC_SITE' &&
                    (item.status === 'READY' || item.status === 'SUPERSEDED') &&
                    !item.previewEnabled ? (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busyId === item.id}
                        onClick={() => void handleEnablePreview(item)}
                      >
                        <Rocket className="mr-1.5 h-3.5 w-3.5" />
                        Preview
                      </Button>
                    ) : null}
                    {canManage &&
                    !item.isActive &&
                    (item.status === 'READY' || item.status === 'SUPERSEDED' || item.status === 'STOPPED') ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busyId === item.id}
                        onClick={() => void handleActivate(item)}
                      >
                        <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                        {busyId === item.id ? 'Activating...' : 'Activate'}
                      </Button>
                    ) : null}
                  </div>
                </div>
              );
            })
          )}

          {totalPages > 1 ? (
            <div className="flex items-center justify-between pt-2 text-xs text-muted-foreground">
              <span>
                Page {page} of {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
